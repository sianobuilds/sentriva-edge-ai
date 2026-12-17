#include "sentriva.hpp"
#include <algorithm>
#include <cmath>
#include <tuple>

namespace sentriva {
namespace {
cv::KalmanFilter makeFilter(Point point) {
    cv::KalmanFilter filter(4, 2, 0, CV_64F);
    filter.measurementMatrix.at<double>(0, 0) = 1.;
    filter.measurementMatrix.at<double>(1, 1) = 1.;
    cv::setIdentity(filter.processNoiseCov, cv::Scalar(1e-4));
    cv::setIdentity(filter.measurementNoiseCov, cv::Scalar(5e-5));
    cv::setIdentity(filter.errorCovPost, cv::Scalar(.05));
    filter.statePost.at<double>(0) = point.x;
    filter.statePost.at<double>(1) = point.y;
    return filter;
}
}
std::vector<Track> LightweightObjectTracker::update(const std::vector<Detection>& detections, double ts, Point anchor) {
    std::vector<std::tuple<double, size_t, size_t>> choices;
    for (size_t i = 0; i < states_.size(); ++i) {
        auto& [track, filter, updated] = states_[i];
        const double dt = std::clamp(ts - updated, .001, .5);
        updated = ts;
        filter.transitionMatrix = (cv::Mat_<double>(4, 4) << 1, 0, dt, 0, 0, 1, 0, dt, 0, 0, 1, 0, 0, 0, 0, 1);
        const cv::Mat predicted = filter.predict();
        const Point point(predicted.at<double>(0), predicted.at<double>(1));
        const Point shift = point - track.image;
        track.box.x += shift.x;
        track.box.y += shift.y;
        track.image = point;
        ++track.age;
        ++track.missed;
        for (size_t j = 0; j < detections.size(); ++j) {
            const auto& det = detections[j];
            if (det.label != track.label) continue;
            const double distance = cv::norm(point - contactPoint(det.box, det.label, anchor));
            const double overlap = iou(track.box, det.box);
            const double gate = std::clamp(std::max(track.box.width, track.box.height) * .6, .038, .13);
            if (distance <= gate && (overlap > .03 || distance < gate * .55))
                choices.emplace_back((1. - overlap) * .60 + distance / gate * .40, i, j);
        }
    }
    std::sort(choices.begin(), choices.end());
    std::vector<bool> used(detections.size()), matched(states_.size());
    for (const auto& [cost, i, j] : choices) {
        (void)cost;
        if (matched[i] || used[j]) continue;
        matched[i] = used[j] = true;
        auto& [track, filter, updated] = states_[i];
        const auto& det = detections[j];
        const Point p = contactPoint(det.box, det.label, anchor);
        cv::Mat corrected = filter.correct((cv::Mat_<double>(2, 1) << p.x, p.y));
        track.box = det.box;
        track.confidence = det.confidence;
        track.image = p;
        track.imageVelocity = {corrected.at<double>(2), corrected.at<double>(3)};
        track.lastSeen = ts;
        track.missed = 0;
        track.stability = std::min(1., track.stability + .22);
        track.trail.push_back(p);
        if (track.trail.size() > 30) track.trail.pop_front();
    }
    for (auto& state : states_) {
        if (state.track.missed) state.track.stability *= .72;
    }
    states_.erase(std::remove_if(states_.begin(), states_.end(), [ts](const State& state) {
        return ts - state.track.lastSeen > .65 || state.track.missed > 7;
    }), states_.end());
    for (size_t j = 0; j < detections.size(); ++j) {
        if (used[j]) continue;
        const auto& det = detections[j];
        const Point p = contactPoint(det.box, det.label, anchor);
        Track track{nextId_++, det.label, det.confidence, det.box, p, {}, {}, {}, {p}, 1, 0, ts, .22};
        states_.push_back({std::move(track), makeFilter(p), ts});
    }
    std::vector<Track> result;
    result.reserve(states_.size());
    for (const auto& state : states_) result.push_back(state.track);
    return result;
}
}
