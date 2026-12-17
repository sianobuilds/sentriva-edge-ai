#pragma once
#include <opencv2/core.hpp>
#include <opencv2/video/tracking.hpp>
#include <nlohmann/json.hpp>

#include <deque>
#include <limits>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace sentriva {
using Json = nlohmann::json;
using Point = cv::Point2d;
using Box = cv::Rect2d;

enum class Label { Person, Forklift };
enum class Risk { Normal, Caution, Warning, Critical, Unknown };
constexpr double missing = std::numeric_limits<double>::quiet_NaN();

const char* labelName(Label label);
const char* riskName(Risk risk);
Json pointJson(Point point);
Point readPoint(const Json& point);
Json boxJson(const Box& box);
double iou(const Box& a, const Box& b);
bool validPolygon(const std::vector<Point>& vertices);
bool pointInPolygon(Point point, const std::vector<Point>& vertices);
std::optional<double> crossing(Point from, Point to, Point a, Point b);
Point contactPoint(const Box& box, Label label, Point forkliftAnchor);

struct Frame {
    cv::Mat image;
    long index = 0;
    double timestamp = missing;
    double fps = missing;
    bool trustedTimestamp = false;
};
struct Detection {
    Label label;
    double confidence;
    Box box;
};
struct Track {
    int id;
    Label label;
    double confidence;
    Box box;
    Point image;
    Point imageVelocity;
    std::optional<Point> ground;
    std::optional<Point> groundVelocity;
    std::deque<Point> trail;
    int age;
    int missed;
    double lastSeen;
    double stability;
};

struct CalibrationFit {
    bool valid = false;
    double rms = missing;
    std::string reason;
    cv::Matx33d matrix = cv::Matx33d::eye();
};
struct Candidate {
    std::string key;
    std::string type;
    std::string severity;
    std::vector<int> tracks;
    std::string zone;
    double confidence;
    Json details;
};
struct EventRule {
    bool enabled = true;
    double sensitivity = 0.65;
    double confidence = .30;
    double enter = .35;
    double release = .45;
    double cooldown = 2;
    std::string riskThreshold = "WARNING";
    bool snapshot = true;
    int retentionDays = 14;
};
struct CollisionSettings {
    double horizon = 4;
    double safeDistance = 1.5;
    double relativeEnvelope = .09;
    double warningTime = 3;
    double criticalTime = 1;
    double trackingThreshold = .45;
};
struct PairRisk {
    int person;
    int forklift;
    Risk risk;
    bool metric;
    double distance = missing;
    double cpaDistance = missing;
    double cpaTime = missing;
    double ttc = missing;
    Point relativeVelocity{};
    std::string reason;
    std::optional<Point> collisionPoint;
    std::optional<Point> personFuture;
    std::optional<Point> forkliftFuture;
    double confidence = 0;
};
struct Zone {
    std::string id, name, type, color;
    bool enabled;
    std::vector<Point> vertices;
};
struct SpeedLine {
    std::string id, name;
    Point a1, a2, b1, b2;
    double distance, limit, minTime, maxTime;
    std::string direction;
    bool verified, enabled;
};
struct SpeedReading {
    int track;
    std::string line, direction;
    double start, end, kmh, limit, confidence;
    bool verified;
};
struct Configuration {
    long revision = 0;
    double detectorThreshold = .35;
    Point forkliftAnchor{.5, 1.};
    CollisionSettings collision;
    std::vector<Zone> zones;
    std::vector<SpeedLine> lines;
    std::map<std::string, EventRule> rules;
    std::vector<Point> imagePoints, groundPoints;
    static Configuration fromJson(const Json& value);
};

class IVideoSource {
public:
    virtual ~IVideoSource() = default;
    virtual bool next(Frame& frame) = 0;
};
class IInferenceEngine {
public:
    virtual ~IInferenceEngine() = default;
    virtual std::vector<Detection> infer(const cv::Mat& frame, double threshold) = 0;
    virtual const char* backend() const = 0;
};
class IObjectTracker {
public:
    virtual ~IObjectTracker() = default;
    virtual std::vector<Track> update(const std::vector<Detection>& detections, double ts, Point forkliftAnchor) = 0;
};
class ICalibrationEngine {
public:
    virtual ~ICalibrationEngine() = default;
    virtual CalibrationFit fit(const std::vector<Point>& image, const std::vector<Point>& world) = 0;
    virtual std::optional<Point> project(Point image) const = 0;
    virtual std::optional<Point> unproject(Point world) const = 0;
};
class ICollisionPredictor {
public:
    virtual ~ICollisionPredictor() = default;
    virtual PairRisk predict(const Track& a, const Track& b, const CollisionSettings& settings) const = 0;
};
class IZoneEvaluator {
public:
    virtual ~IZoneEvaluator() = default;
    virtual std::vector<Candidate> evaluate(const std::vector<Track>& tracks, const std::vector<Zone>& zones) const = 0;
};
class ISpeedEstimator {
public:
    virtual ~ISpeedEstimator() = default;
    virtual std::vector<SpeedReading> evaluate(const std::vector<Track>& tracks, const std::vector<SpeedLine>& lines,
                                               double ts, bool trustworthy) = 0;
};
class IEventSink {
public:
    virtual ~IEventSink() = default;
    virtual void emit(const Json& event) = 0;
};
class IConfigurationStore {
public:
    virtual ~IConfigurationStore() = default;
    virtual Configuration load() const = 0;
};
class IDeviceMonitor {
public:
    virtual ~IDeviceMonitor() = default;
    virtual Json status() const = 0;
};

class LightweightObjectTracker final : public IObjectTracker {
    struct State { Track track; cv::KalmanFilter filter; double updated; };
    int nextId_ = 1;
    std::vector<State> states_;
public:
    std::vector<Track> update(const std::vector<Detection>& detections, double ts, Point forkliftAnchor) override;
};
class GroundPlaneCalibration final : public ICalibrationEngine {
    CalibrationFit fit_;
    cv::Matx33d inverse_ = cv::Matx33d::eye();
    std::vector<Point> domain_;
public:
    CalibrationFit fit(const std::vector<Point>& image, const std::vector<Point>& world) override;
    std::optional<Point> project(Point image) const override;
    std::optional<Point> unproject(Point world) const override;
};
class CollisionRiskEngine final : public ICollisionPredictor {
public:
    PairRisk predict(const Track& a, const Track& b, const CollisionSettings& settings) const override;
};
class PolygonZoneEngine final : public IZoneEvaluator {
public:
    std::vector<Candidate> evaluate(const std::vector<Track>& tracks, const std::vector<Zone>& zones) const override;
};
class LineCrossingSpeedEngine final : public ISpeedEstimator {
    struct State {
        Point position;
        double time = missing, pending = missing;
        int first = -1;
        std::optional<SpeedReading> reading;
    };
    std::map<std::pair<std::string, int>, State> previous_;
public:
    std::vector<SpeedReading> evaluate(const std::vector<Track>& tracks, const std::vector<SpeedLine>& lines,
                                       double ts, bool trustworthy) override;
};
class LocalEventSink final : public IEventSink {
    Json outgoing_ = Json::array();
public:
    void emit(const Json& event) override;
    Json take();
};
class EventMachine {
    enum class State { Idle, Pending, Active, Clearing, Cooldown };
    struct Entry {
        State state = State::Idle;
        double changed = 0, started = 0, cooldown = 0;
        std::string id;
        Candidate trigger;
        EventRule rule;
        long revision = 0;
    };
    std::map<std::string, Entry> entries_;
    IEventSink& sink_;
    std::string session_;
    unsigned sequence_ = 0;
    void publish(const Entry& entry, double ts, bool active, const std::string& reason);
public:
    EventMachine(IEventSink& sink, std::string session) : sink_(sink), session_(std::move(session)) {}
    int update(const std::vector<Candidate>& candidates, const std::map<std::string, EventRule>& rules, double ts,
               long revision);
    void finish(double ts, const std::string& reason);
};
class FileConfigurationStore final : public IConfigurationStore {
    std::string path_;
public:
    explicit FileConfigurationStore(std::string path) : path_(std::move(path)) {}
    Configuration load() const override;
};

class Pipeline {
    IObjectTracker& tracker_;
    ICalibrationEngine& calibration_;
    ICollisionPredictor& collision_;
    IZoneEvaluator& zones_;
    ISpeedEstimator& speed_;
    EventMachine& events_;
    Configuration configuration_;
    CalibrationFit calibrationFit_;
    struct History { Point point; Point velocity; double ts; bool ready; };
    std::map<int, History> history_;
public:
    Pipeline(IObjectTracker& tracker, ICalibrationEngine& calibration, ICollisionPredictor& collision,
             IZoneEvaluator& zones, ISpeedEstimator& speed, EventMachine& events);
    void configure(Configuration config);
    Json process(const std::vector<Detection>& detections, double ts, bool trustedTimestamp);
};
}
