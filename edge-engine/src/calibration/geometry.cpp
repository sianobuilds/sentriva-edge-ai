#include "sentriva.hpp"
#include <opencv2/calib3d.hpp>
#include <opencv2/imgproc.hpp>
#include <algorithm>
#include <cmath>

namespace sentriva {
const char* labelName(Label label) { return label == Label::Person ? "Person" : "Forklift"; }
const char* riskName(Risk risk) {
    switch (risk) {
        case Risk::Normal: return "NORMAL";
        case Risk::Caution: return "CAUTION";
        case Risk::Warning: return "WARNING";
        case Risk::Critical: return "CRITICAL";
        case Risk::Unknown: return "UNKNOWN";
    }
    return "UNKNOWN";
}
Json pointJson(Point p) { return Json::array({p.x, p.y}); }
Point readPoint(const Json& p) { return {p.at(0).get<double>(), p.at(1).get<double>()}; }
Json boxJson(const Box& box) { return Json::array({box.x, box.y, box.width, box.height}); }
double iou(const Box& a, const Box& b) {
    const double area = (a & b).area(), total = a.area() + b.area() - area;
    return total > 0 ? area / total : 0;
}
Point contactPoint(const Box& box, Label label, Point forkliftAnchor) {
    const Point anchor = label == Label::Person ? Point(.5, 1.) : forkliftAnchor;
    return {box.x + box.width * anchor.x, box.y + box.height * anchor.y};
}
namespace {
double cross(Point a, Point b) { return a.x * b.y - a.y * b.x; }
int orientation(Point a, Point b, Point c) {
    const double value = cross(b - a, c - a);
    return value > 1e-10 ? 1 : value < -1e-10 ? -1 : 0;
}
bool onSegment(Point p, Point a, Point b) {
    return orientation(a, b, p) == 0 && (p - a).dot(p - b) <= 1e-10;
}
bool intersects(Point a, Point b, Point c, Point d) {
    const int x = orientation(a, b, c), y = orientation(a, b, d),
              u = orientation(c, d, a), v = orientation(c, d, b);
    return (x * y < 0 && u * v < 0) || onSegment(a, c, d) || onSegment(b, c, d) ||
           onSegment(c, a, b) || onSegment(d, a, b);
}
bool finite(Point p) { return std::isfinite(p.x) && std::isfinite(p.y); }
std::optional<Point> transform(const cv::Matx33d& h, Point p) {
    cv::Vec3d vector = h * cv::Vec3d(p.x, p.y, 1.);
    if (std::abs(vector[2]) < 1e-10) return std::nullopt;
    Point result(vector[0] / vector[2], vector[1] / vector[2]);
    return finite(result) ? std::optional<Point>(result) : std::nullopt;
}
}
bool validPolygon(const std::vector<Point>& v) {
    if (v.size() < 3 || v.size() > 64) return false;
    double area = 0;
    for (size_t i = 0; i < v.size(); ++i) {
        const Point a = v[i], b = v[(i + 1) % v.size()];
        if (!finite(a) || a.x < 0 || a.x > 1 || a.y < 0 || a.y > 1 || cv::norm(a - b) < 1e-6) return false;
        area += cross(a, b);
        for (size_t j = i + 2; j < v.size(); ++j) {
            if (i == 0 && j + 1 == v.size()) continue;
            if (intersects(a, b, v[j], v[(j + 1) % v.size()])) return false;
        }
    }
    return std::abs(area) > 1e-6;
}
bool pointInPolygon(Point p, const std::vector<Point>& v) {
    bool inside = false;
    for (size_t i = 0; i < v.size(); ++i) {
        const Point a = v[i], b = v[(i + 1) % v.size()];
        if (onSegment(p, a, b)) return true;
        if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)
            inside = !inside;
    }
    return inside;
}
std::optional<double> crossing(Point p, Point q, Point a, Point b) {
    const Point direction = q - p, line = b - a;
    const double denom = cross(direction, line);
    if (std::abs(denom) <= 1e-10) return std::nullopt;
    const double t = cross(a - p, line) / denom, u = cross(a - p, direction) / denom;
    if (t <= 1e-8 || t > 1. || u < 0. || u > 1.) return std::nullopt;
    return t;
}
CalibrationFit GroundPlaneCalibration::fit(const std::vector<Point>& image, const std::vector<Point>& world) {
    fit_ = {};
    domain_.clear();
    if (image.size() != world.size() || image.size() < 4 || image.size() > 64) {
        fit_.reason = "AT_LEAST_FOUR_POINTS";
        return fit_;
    }
    std::vector<cv::Point2f> imageFloat;
    for (size_t i = 0; i < image.size(); ++i) {
        if (!finite(image[i]) || !finite(world[i]) || image[i].x < 0 || image[i].x > 1 ||
            image[i].y < 0 || image[i].y > 1) {
            fit_.reason = "INVALID_POINT";
            return fit_;
        }
        imageFloat.emplace_back(image[i]);
    }
    std::vector<cv::Point2f> hull;
    cv::convexHull(imageFloat, hull);
    const cv::Mat h = cv::findHomography(image, world, 0);
    if (h.empty() || std::abs(cv::contourArea(hull)) < 1e-4 || !cv::checkRange(h) ||
        std::abs(cv::determinant(h)) < 1e-10) {
        fit_.reason = "DEGENERATE_POINTS";
        return fit_;
    }
    fit_.matrix = cv::Matx33d(h);
    double residual = 0;
    for (size_t i = 0; i < image.size(); ++i) {
        auto result = transform(fit_.matrix, image[i]);
        if (!result) {
            fit_.reason = "PROJECTION_SINGULAR";
            return fit_;
        }
        residual += (*result - world[i]).dot(*result - world[i]);
    }
    const auto& m = fit_.matrix;
    auto w = [&](Point p) { return m(2, 0) * p.x + m(2, 1) * p.y + m(2, 2); };
    for (const auto point : hull) {
        if (w(point) * w(hull.front()) <= 1e-8) {
            fit_.reason = "PROJECTION_HORIZON_IN_REGION";
            return fit_;
        }
        domain_.emplace_back(point);
    }
    fit_.rms = std::sqrt(residual / image.size());
    fit_.valid = fit_.rms <= .35;
    fit_.reason = fit_.valid ? "VALID" : "REPROJECTION_ERROR";
    inverse_ = fit_.matrix.inv();
    return fit_;
}
std::optional<Point> GroundPlaneCalibration::project(Point image) const {
    if (!fit_.valid || !pointInPolygon(image, domain_)) return std::nullopt;
    return transform(fit_.matrix, image);
}
std::optional<Point> GroundPlaneCalibration::unproject(Point world) const {
    if (!fit_.valid) return std::nullopt;
    return transform(inverse_, world);
}
}
