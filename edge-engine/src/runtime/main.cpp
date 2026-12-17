#include "adapters.hpp"
#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <csignal>
#include <filesystem>
#include <iostream>
#include <thread>

namespace {
using namespace sentriva;
using Clock = std::chrono::steady_clock;
volatile std::sig_atomic_t running = 1;
void stop(int) { running = 0; }

std::string base64(const std::vector<unsigned char>& data) {
    static constexpr char chars[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string result;
    result.reserve((data.size() + 2) / 3 * 4);
    for (size_t i = 0; i < data.size(); i += 3) {
        const unsigned word = (static_cast<unsigned>(data[i]) << 16) |
            (i + 1 < data.size() ? static_cast<unsigned>(data[i + 1]) << 8 : 0u) |
            (i + 2 < data.size() ? static_cast<unsigned>(data[i + 2]) : 0u);
        result += chars[(word >> 18) & 63];
        result += chars[(word >> 12) & 63];
        result += i + 1 < data.size() ? chars[(word >> 6) & 63] : '=';
        result += i + 2 < data.size() ? chars[word & 63] : '=';
    }
    return result;
}
std::vector<Detection> synthetic(const std::string& scenario, double t, cv::Mat& frame) {
    frame = cv::Mat(540, 960, CV_8UC3, cv::Scalar(28, 34, 41));
    for (int y = 35; y < frame.rows; y += 48) cv::line(frame, {0, y}, {frame.cols, y}, {48, 56, 65}, 1);
    for (int x = 0; x < frame.cols; x += 48) cv::line(frame, {x, 0}, {x, frame.rows}, {48, 56, 65}, 1);
    cv::putText(frame, "DETERMINISTIC SCENARIO TEST", {24, 32}, cv::FONT_HERSHEY_SIMPLEX, .65, {155, 172, 192}, 1, cv::LINE_AA);
    Point person(.14 + t * .055, .23), vehicle(.13 + t * .11, .68);
    if (scenario == "collision" || scenario == "miniature") {
        person = {.14 + t * .083, .55};
        vehicle = {.85 - t * .096, .55};
    } else if (scenario == "pedestrian") {
        vehicle.y = .36; person.y = .14;
    } else if (scenario == "forklift") {
        person = {.16 + t * .12, .66}; vehicle.y = .33;
    } else if (scenario == "loading") {
        person = {.22 + t * .082, .54}; vehicle = {.83 - t * .09, .62};
    } else if (scenario == "overspeed") {
        person.y = .20; vehicle = {.11 + t * .14, .70};
    }
    const std::vector<Detection> result{
        {Label::Person, 1., {person.x - .021, person.y - .095, .042, .095}},
        {Label::Forklift, 1., {vehicle.x - .058, vehicle.y - .114, .116, .114}}};
    const auto px = [&](Point p) { return cv::Point(cvRound(p.x * frame.cols), cvRound(p.y * frame.rows)); };
    cv::circle(frame, px({person.x, person.y - .081}), 7, {202, 183, 122}, -1, cv::LINE_AA);
    cv::line(frame, px({person.x, person.y - .065}), px({person.x, person.y - .025}), {202, 183, 122}, 8, cv::LINE_AA);
    cv::line(frame, px({person.x, person.y - .027}), px({person.x - .012, person.y}), {202, 183, 122}, 4, cv::LINE_AA);
    cv::line(frame, px({person.x, person.y - .027}), px({person.x + .012, person.y}), {202, 183, 122}, 4, cv::LINE_AA);
    cv::rectangle(frame, px({vehicle.x - .05, vehicle.y - .064}), px({vehicle.x + .036, vehicle.y - .015}),
                  {61, 162, 224}, cv::FILLED);
    cv::rectangle(frame, px({vehicle.x - .019, vehicle.y - .108}), px({vehicle.x + .030, vehicle.y - .06}),
                  {61, 162, 224}, 3);
    for (double offset : {-.035, .021}) cv::circle(frame, px({vehicle.x + offset, vehicle.y - .017}), 9, {14, 17, 22}, cv::FILLED);
    return result;
}

void show(const Json& value) { std::cout << value.dump() << '\n' << std::flush; }
}

int main(int argc, char** argv) {
    using namespace sentriva;
    try {
        const std::set<std::string> flags{"--camera", "--no-jpeg", "--no-pace", "--validate-config", "--help"};
        std::map<std::string, std::string> arguments;
        for (int i = 1; i < argc; ++i) {
            std::string key = argv[i];
            if (flags.count(key)) arguments[key] = "1";
            else if (i + 1 < argc) arguments[key] = argv[++i];
            else throw std::runtime_error("Missing CLI argument value");
        }
        if (arguments.count("--help")) {
            std::cout << "sentriva-engine --config FILE (--input FILE --model ONNX | --scenario ID) "
                         "[--session ID] [--seek SECONDS] [--sample-fps 10] [--camera] [--no-pace] [--no-jpeg]\n";
            return 0;
        }
        cv::setNumThreads(1);
        std::signal(SIGTERM, stop);
        std::signal(SIGINT, stop);
        const std::string configPath = arguments.at("--config");
        FileConfigurationStore store(configPath);
        GroundPlaneCalibration calibration;
        // Capture the marker before reading so an atomic replacement during startup is seen by the first poll.
        auto changed = std::filesystem::last_write_time(configPath);
        auto config = store.load();
        if (arguments.count("--validate-config")) {
            const auto fit = calibration.fit(config.imagePoints, config.groundPoints);
            Json matrix = Json::array();
            for (int row = 0; row < 3; ++row)
                matrix.push_back({fit.matrix(row, 0), fit.matrix(row, 1), fit.matrix(row, 2)});
            show({{"valid", fit.valid}, {"reason", fit.reason}, {"rms", fit.rms},
                  {"matrix", fit.valid ? matrix : Json(nullptr)}});
            return 0;
        }
        const bool isTest = arguments.count("--scenario") != 0;
        const bool jpeg = !arguments.count("--no-jpeg"), pace = !arguments.count("--no-pace");
        const double seek = arguments.count("--seek") ? std::stod(arguments.at("--seek")) : 0.;
        const double sample = arguments.count("--sample-fps") ?
            std::clamp(std::stod(arguments.at("--sample-fps")), 1., 30.) : 10.;
        const int threads = arguments.count("--threads") ? std::clamp(std::stoi(arguments.at("--threads")), 1, 8) : 2;
        const long maxFrames = arguments.count("--max-frames") ? std::stol(arguments.at("--max-frames")) : 0;
        std::unique_ptr<OpenCVVideoSource> source;
        std::unique_ptr<IInferenceEngine> detector;
        if (!isTest) {
            source = std::make_unique<OpenCVVideoSource>(arguments.at("--input"), seek, arguments.count("--camera") > 0);
            detector = std::make_unique<ONNXInferenceEngine>(arguments.at("--model"), threads);
        }
        LocalEventSink sink;
        LightweightObjectTracker tracking;
        CollisionRiskEngine collision;
        PolygonZoneEngine zones;
        LineCrossingSpeedEngine speed;
        EventMachine events(sink, arguments.count("--session") ? arguments.at("--session") : "cli");
        Pipeline pipeline(tracking, calibration, collision, zones, speed, events);
        pipeline.configure(config);
        auto start = Clock::now(), nextConfig = start, first = start;
        double mediaStart = missing, last = missing;
        long captured = 0, skipped = 0, processed = 0;
        Frame frame;
        while (running && (!maxFrames || processed < maxFrames)) {
            if (isTest) {
                frame.index = captured;
                frame.fps = sample;
                frame.timestamp = seek + captured / sample;
                frame.trustedTimestamp = true;
                if (frame.timestamp > 6. + 1e-8) break;
            } else if (!source->next(frame)) {
                break;
            }
            ++captured;
            if (std::isfinite(last) && frame.timestamp < last + 1. / sample - .004) { ++skipped; continue; }
            if (!std::isfinite(mediaStart)) { mediaStart = frame.timestamp; first = Clock::now(); }
            if (pace && (isTest || !source->live())) {
                const auto due = first + std::chrono::duration_cast<Clock::duration>(std::chrono::duration<double>(frame.timestamp - mediaStart));
                while (running && Clock::now() < due)
                    std::this_thread::sleep_for(std::min(std::chrono::milliseconds(20),
                                              std::chrono::duration_cast<std::chrono::milliseconds>(due - Clock::now()) + std::chrono::milliseconds(1)));
            }
            if (!running) break;
            if (Clock::now() >= nextConfig) {
                nextConfig = Clock::now() + std::chrono::milliseconds(150);
                const auto modification = std::filesystem::last_write_time(configPath);
                if (modification != changed) {
                    config = store.load();
                    pipeline.configure(config);
                    changed = modification;
                }
            }
            last = frame.timestamp;
            const auto begin = Clock::now();
            auto detections = isTest ? synthetic(arguments.at("--scenario"), last, frame.image)
                                     : detector->infer(frame.image, config.detectorThreshold);
            const auto inferDone = Clock::now();
            Json result = pipeline.process(detections, last, frame.trustedTimestamp);
            result["kind"] = "frame";
            result["frame_index"] = frame.index;
            result["timestamp"] = last;
            result["timestamp_source"] = isTest ? "SYNTHETIC" : frame.trustedTimestamp ? "VIDEO_PTS" : "ESTIMATED";
            result["video_fps"] = frame.fps;
            result["queue_depth"] = 0;
            result["drop_policy"] = "TIMESTAMP_SAMPLE_NO_QUEUE";
            result["dropped_frames"] = skipped;
            result["backend"] = isTest ? "SYNTHETIC" : detector->backend();
            result["inference_ms"] = isTest ? missing : std::chrono::duration<double, std::milli>(inferDone - begin).count();
            ++processed;
            result["processing_fps"] = processed / std::max(.001, std::chrono::duration<double>(Clock::now() - start).count());
            result["width"] = frame.image.cols;
            result["height"] = frame.image.rows;
            result["detections"] = Json::array();
            for (const auto& det : detections)
                result["detections"].push_back({{"class_id", static_cast<int>(det.label)}, {"class_name", labelName(det.label)},
                    {"confidence", det.confidence}, {"bbox", boxJson(det.box)}});
            result["events"] = sink.take();
            if (jpeg) {
                cv::Mat image = frame.image;
                const double previewScale = std::min(1., 960. / std::max(image.cols, image.rows));
                if (previewScale < 1.) cv::resize(frame.image, image, {}, previewScale, previewScale, cv::INTER_AREA);
                std::vector<unsigned char> bytes;
                if (cv::imencode(".jpg", image, bytes, {cv::IMWRITE_JPEG_QUALITY, 72})) result["jpeg"] = base64(bytes);
            }
            show(result);
        }
        events.finish(std::isfinite(last) ? last : seek, running ? "END_OF_SOURCE" : "STOPPED");
        show({{"kind", "end"}, {"events", sink.take()}, {"processed_frames", processed},
              {"dropped_frames", skipped}, {"timestamp", last}});
        return 0;
    } catch (const std::exception& error) {
        show({{"kind", "error"}, {"message", error.what()}});
        return 1;
    }
}
