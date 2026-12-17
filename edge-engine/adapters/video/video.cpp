#include "adapters.hpp"
#include <opencv2/imgcodecs.hpp>
extern "C" {
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/error.h>
#include <libavutil/imgutils.h>
#include <libswscale/swscale.h>
}
#include <algorithm>
#include <cmath>
#include <filesystem>

namespace sentriva {
struct OpenCVVideoSource::Decoder {
    using Clock = std::chrono::steady_clock;
    AVFormatContext* format = nullptr;
    AVCodecContext* codec = nullptr;
    AVPacket* packet = nullptr;
    AVFrame* decoded = nullptr;
    SwsContext* conversion = nullptr;
    AVStream* stream = nullptr;
    Clock::time_point deadline;
    int index = -1;
    bool eof = false;
    double offset = 0;
    double seek = 0;

    ~Decoder() {
        sws_freeContext(conversion);
        av_frame_free(&decoded);
        av_packet_free(&packet);
        avcodec_free_context(&codec);
        avformat_close_input(&format);
    }

    static int interrupt(void* opaque) {
        return Clock::now() > static_cast<Decoder*>(opaque)->deadline;
    }

    void open(const std::string& uri, bool streamInput, double position) {
        av_log_set_level(AV_LOG_ERROR);
        format = avformat_alloc_context();
        if (!format) throw std::bad_alloc();
        format->interrupt_callback = {interrupt, this};
        deadline = Clock::now() + std::chrono::seconds(8);
        AVDictionary* options = nullptr;
        av_dict_set(&options, "protocol_whitelist", streamInput ? "file,tcp,tls,udp,rtp" : "file", 0);
        if (streamInput) {
            av_dict_set(&options, "rtsp_transport", "tcp", 0);
            av_dict_set(&options, "timeout", "5000000", 0);
        }
        const int opened = avformat_open_input(&format, uri.c_str(), nullptr, &options);
        av_dict_free(&options);
        if (opened < 0 || avformat_find_stream_info(format, nullptr) < 0) throw std::runtime_error("Cannot decode video input");
        const AVCodec* decoder = nullptr;
        index = av_find_best_stream(format, AVMEDIA_TYPE_VIDEO, -1, -1, &decoder, 0);
        if (index < 0 || !decoder) throw std::runtime_error("No supported video stream");
        stream = format->streams[index];
        codec = avcodec_alloc_context3(decoder);
        packet = av_packet_alloc();
        decoded = av_frame_alloc();
        if (!codec || !packet || !decoded) throw std::bad_alloc();
        if (avcodec_parameters_to_context(codec, stream->codecpar) < 0) throw std::runtime_error("Invalid codec parameters");
        if (codec->width <= 0 || codec->height <= 0 || static_cast<int64_t>(codec->width) * codec->height > 8294400)
            throw std::runtime_error("Input resolution exceeds decoder budget");
        codec->thread_count = 2;
        codec->max_pixels = 8294400;
        if (avcodec_open2(codec, decoder, nullptr) < 0) throw std::runtime_error("Cannot open video decoder");
        if (stream->start_time != AV_NOPTS_VALUE) offset = stream->start_time * av_q2d(stream->time_base);
        seek = position;
        if (seek > 0) {
            const auto target = static_cast<int64_t>((offset + seek) / av_q2d(stream->time_base));
            if (av_seek_frame(format, index, target, AVSEEK_FLAG_BACKWARD) < 0)
                throw std::runtime_error("Source does not support time seeking");
            avcodec_flush_buffers(codec);
        }
    }

    bool receive(Frame& frame) {
        deadline = Clock::now() + std::chrono::seconds(6);
        while (true) {
            const int received = avcodec_receive_frame(codec, decoded);
            if (received == 0) {
                if (decoded->best_effort_timestamp != AV_NOPTS_VALUE) {
                    frame.timestamp = decoded->best_effort_timestamp * av_q2d(stream->time_base) - offset;
                    if (frame.timestamp + 1e-5 < seek) {
                        av_frame_unref(decoded);
                        continue;
                    }
                    frame.trustedTimestamp = std::isfinite(frame.timestamp) && frame.timestamp >= 0;
                }
                conversion = sws_getCachedContext(conversion, decoded->width, decoded->height,
                    static_cast<AVPixelFormat>(decoded->format), decoded->width, decoded->height, AV_PIX_FMT_BGR24,
                    SWS_BILINEAR, nullptr, nullptr, nullptr);
                if (!conversion) throw std::runtime_error("Unsupported pixel format");
                frame.image.create(decoded->height, decoded->width, CV_8UC3);
                unsigned char* output[] = {frame.image.data};
                int stride[] = {static_cast<int>(frame.image.step[0])};
                sws_scale(conversion, decoded->data, decoded->linesize, 0, decoded->height, output, stride);
                av_frame_unref(decoded);
                return true;
            }
            if (received == AVERROR_EOF || eof) return false;
            if (received != AVERROR(EAGAIN)) throw std::runtime_error("Video decode failed");
            int read;
            do {
                av_packet_unref(packet);
                read = av_read_frame(format, packet);
            } while (read >= 0 && packet->stream_index != index);
            if (read == AVERROR_EOF) {
                avcodec_send_packet(codec, nullptr);
                eof = true;
            } else if (read < 0) {
                throw std::runtime_error("Video input stopped delivering frames");
            } else {
                const int sent = avcodec_send_packet(codec, packet);
                if (sent < 0) throw std::runtime_error("Video packet could not be decoded");
            }
        }
    }
};
OpenCVVideoSource::OpenCVVideoSource(const std::string& input, double seek, bool camera)
    : live_(camera || input.rfind("rtsp://", 0) == 0 || input.rfind("rtsps://", 0) == 0),
      started_(std::chrono::steady_clock::now()) {
    auto suffix = std::filesystem::path(input).extension().string();
    std::transform(suffix.begin(), suffix.end(), suffix.begin(), [](unsigned char c) { return std::tolower(c); });
    const bool image = !live_ && (suffix == ".jpg" || suffix == ".jpeg" || suffix == ".png" ||
                                  suffix == ".bmp" || suffix == ".webp");
    if (image) {
        still_ = cv::imread(input);
        if (still_.empty()) throw std::runtime_error("Cannot decode input image");
        return;
    }
    if (camera) {
        if (!capture_.open(std::stoi(input))) throw std::runtime_error("Cannot open camera");
        capture_.set(cv::CAP_PROP_BUFFERSIZE, 1);
        fps_ = capture_.get(cv::CAP_PROP_FPS);
    } else {
        decoder_ = std::make_unique<Decoder>();
        decoder_->open(input, live_, seek);
        const auto rate = av_guess_frame_rate(decoder_->format, decoder_->stream, nullptr);
        if (rate.den > 0) fps_ = av_q2d(rate);
    }
    if (!std::isfinite(fps_) || fps_ <= 0) fps_ = missing;
    if (std::isfinite(fps_)) index_ = static_cast<long>(seek * fps_);
}
OpenCVVideoSource::~OpenCVVideoSource() = default;

bool OpenCVVideoSource::next(Frame& frame) {
    frame = {};
    if (!still_.empty()) {
        if (index_++) return false;
        frame.image = still_;
        frame.timestamp = 0;
        return true;
    }
    const bool ok = decoder_ ? decoder_->receive(frame) : capture_.read(frame.image);
    if (!ok || frame.image.empty()) return false;
    frame.index = index_++;
    frame.fps = fps_;
    if (!frame.trustedTimestamp) {
        if (live_) frame.timestamp = std::chrono::duration<double>(std::chrono::steady_clock::now() - started_).count();
        else frame.timestamp = std::isfinite(fps_) ? frame.index / fps_ : std::max(0., lastTs_ + .001);
    }
    if (frame.timestamp <= lastTs_) {
        frame.timestamp = lastTs_ + (std::isfinite(fps_) ? 1. / fps_ : .001);
        frame.trustedTimestamp = false;
    }
    lastTs_ = frame.timestamp;
    return true;
}
}
