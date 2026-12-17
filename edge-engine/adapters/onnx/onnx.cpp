#include "adapters.hpp"
#include <onnxruntime_cxx_api.h>
#include <opencv2/imgproc.hpp>
#include <algorithm>
#include <cmath>

namespace sentriva {
struct ONNXInferenceEngine::Impl {
    Ort::Env env{ORT_LOGGING_LEVEL_WARNING, "sentriva"};
    Ort::Session session{nullptr};
    std::string input, output;
    int side;
    std::vector<float> inputData;

    Impl(const std::string& model, int threads) {
        Ort::SessionOptions options;
        options.SetIntraOpNumThreads(threads);
        options.SetInterOpNumThreads(1);
        options.SetGraphOptimizationLevel(GraphOptimizationLevel::ORT_ENABLE_ALL);
        session = Ort::Session(env, model.c_str(), options);
        Ort::AllocatorWithDefaultOptions allocator;
        input = session.GetInputNameAllocated(0, allocator).get();
        output = session.GetOutputNameAllocated(0, allocator).get();
        const auto inputInfo = session.GetInputTypeInfo(0);
        auto shape = inputInfo.GetTensorTypeAndShapeInfo().GetShape();
        if (shape.size() != 4 || shape[0] != 1 || shape[1] != 3 || shape[2] != shape[3] ||
            shape[2] < 64 || shape[2] > 1024)
            throw std::runtime_error("Model requires static NCHW RGB input");
        side = static_cast<int>(shape[2]);
        inputData.resize(static_cast<size_t>(3) * side * side);
    }
};
ONNXInferenceEngine::ONNXInferenceEngine(const std::string& model, int threads)
    : impl_(std::make_unique<Impl>(model, threads)) {}
ONNXInferenceEngine::~ONNXInferenceEngine() = default;

std::vector<Detection> ONNXInferenceEngine::infer(const cv::Mat& frame, double threshold) {
    auto& model = *impl_;
    const auto s = model.side;
    const double ratio = std::min(static_cast<double>(s) / frame.cols, static_cast<double>(s) / frame.rows);
    const int w = std::max(1, static_cast<int>(std::nearbyint(frame.cols * ratio))),
              h = std::max(1, static_cast<int>(std::nearbyint(frame.rows * ratio)));
    const int x = (s - w) / 2, y = (s - h) / 2;
    cv::Mat resized;
    cv::resize(frame, resized, {w, h}, 0, 0, cv::INTER_LINEAR);
    std::fill(model.inputData.begin(), model.inputData.end(), 114.f / 255.f);
    for (int row = 0; row < h; ++row) {
        const auto* pixels = resized.ptr<cv::Vec3b>(row);
        for (int col = 0; col < w; ++col) {
            const size_t offset = (row + y) * s + col + x;
            for (int channel = 0; channel < 3; ++channel)
                model.inputData[channel * s * s + offset] = pixels[col][2 - channel] / 255.f;
        }
    }
    const std::array<int64_t, 4> shape{1, 3, s, s};
    auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    auto input = Ort::Value::CreateTensor<float>(memory, model.inputData.data(), model.inputData.size(),
                                                  shape.data(), shape.size());
    const char* inputs[] = {model.input.c_str()};
    const char* outputs[] = {model.output.c_str()};
    auto result = model.session.Run(Ort::RunOptions{nullptr}, inputs, &input, 1, outputs, 1);
    const auto dimensions = result[0].GetTensorTypeAndShapeInfo().GetShape();
    if (dimensions.size() != 2 || dimensions[1] != 6) throw std::runtime_error("Expected [N,6] detector output");
    const float* rows = result[0].GetTensorData<float>();
    std::vector<Detection> proposals;
    for (int64_t i = 0; i < dimensions[0]; ++i) {
        const float* values = rows + i * 6;
        const auto normalize = [](double coordinate, int offset, int dimension) {
            return std::clamp((coordinate - offset) / dimension, 0., 1.);
        };
        const double x1 = normalize(values[0], x, w), y1 = normalize(values[1], y, h),
                     x2 = normalize(values[2], x, w), y2 = normalize(values[3], y, h);
        if (!(x2 > x1 && y2 > y1)) continue;
        for (int label = 0; label < 2; ++label) {
            const double score = values[4 + label];
            if (std::isfinite(score) && score >= threshold)
                proposals.push_back({static_cast<Label>(label), score, {x1, y1, x2 - x1, y2 - y1}});
        }
    }
    std::stable_sort(proposals.begin(), proposals.end(), [](const Detection& a, const Detection& b) {
        return a.confidence > b.confidence;
    });
    std::vector<Detection> kept;
    for (const auto& candidate : proposals) {
        if (std::none_of(kept.begin(), kept.end(), [&](const Detection& existing) {
            return candidate.label == existing.label && iou(candidate.box, existing.box) > .45;
        })) kept.push_back(candidate);
        if (kept.size() == 40) break;
    }
    return kept;
}
}
