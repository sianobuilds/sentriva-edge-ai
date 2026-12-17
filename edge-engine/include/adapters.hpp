#pragma once
#include "sentriva.hpp"
#include <opencv2/videoio.hpp>
#include <chrono>
#include <memory>

namespace sentriva {
class OpenCVVideoSource final : public IVideoSource {
    struct Decoder;
    std::unique_ptr<Decoder> decoder_;
    cv::VideoCapture capture_;
    cv::Mat still_;
    long index_ = 0;
    double fps_ = missing, lastTs_ = -1;
    bool live_ = false;
    std::chrono::steady_clock::time_point started_;
public:
    OpenCVVideoSource(const std::string& input, double seek, bool camera = false);
    ~OpenCVVideoSource() override;
    bool next(Frame& frame) override;
    bool live() const { return live_; }
};

class ONNXInferenceEngine final : public IInferenceEngine {
    struct Impl;
    std::unique_ptr<Impl> impl_;
public:
    ONNXInferenceEngine(const std::string& model, int threads);
    ~ONNXInferenceEngine() override;
    std::vector<Detection> infer(const cv::Mat& frame, double threshold) override;
    const char* backend() const override { return "ONNX Runtime CPU"; }
};
}
