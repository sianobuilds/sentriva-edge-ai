#include "sentriva.hpp"
#include <algorithm>
#include <cmath>
#include <fstream>

namespace sentriva {
namespace {
Json maybePoint(const std::optional<Point>& point) { return point ? pointJson(*point) : Json(nullptr); }
Json riskJson(const PairRisk& r) {
    return {{"person", r.person}, {"forklift", r.forklift}, {"risk", riskName(r.risk)},
            {"unit", r.metric ? "m" : "relative"}, {"distance", r.distance}, {"cpa_distance", r.cpaDistance},
            {"cpa_time", r.cpaTime}, {"ttc", r.ttc}, {"relative_velocity", pointJson(r.relativeVelocity)},
            {"confidence", r.confidence}, {"reason", r.reason}, {"collision_point", maybePoint(r.collisionPoint)},
            {"person_future", maybePoint(r.personFuture)}, {"forklift_future", maybePoint(r.forkliftFuture)}};
}
Json readingJson(const SpeedReading& r) {
    return {{"track_id", r.track}, {"line_id", r.line}, {"direction", r.direction}, {"start_time", r.start},
            {"end_time", r.end}, {"kmh", r.kmh}, {"limit", r.limit}, {"verified", r.verified}, {"confidence", r.confidence}};
}
}
Configuration Configuration::fromJson(const Json& value) {
    Configuration config;
    config.revision = value.value("revision", 0L);
    config.detectorThreshold = value.value("detector_threshold", .35);
    if (value.contains("forklift_anchor")) config.forkliftAnchor = readPoint(value.at("forklift_anchor"));
    const auto collision = value.value("collision", Json::object());
    config.collision = {collision.value("horizon", 4.), collision.value("safe_distance", 1.5),
                        collision.value("relative_envelope", .09), collision.value("warning_time", 3.),
                        collision.value("critical_time", 1.), collision.value("tracking_threshold", .45)};
    for (const auto& item : value.value("calibration", Json::array())) {
        config.imagePoints.push_back(readPoint(item.at("image")));
        config.groundPoints.push_back(readPoint(item.at("world")));
    }
    for (const auto& item : value.value("zones", Json::array())) {
        Zone zone{item.at("id"), item.at("name"), item.at("type"), item.value("color", "#24B8D3"),
                  item.value("enabled", true), {}};
        for (const auto& point : item.at("vertices")) zone.vertices.push_back(readPoint(point));
        if (!validPolygon(zone.vertices)) throw std::runtime_error("Invalid zone polygon");
        config.zones.push_back(std::move(zone));
    }
    for (const auto& item : value.value("lines", Json::array())) {
        const auto& a = item.at("a");
        const auto& b = item.at("b");
        config.lines.push_back({item.at("id"), item.at("name"), readPoint(a.at(0)), readPoint(a.at(1)),
            readPoint(b.at(0)), readPoint(b.at(1)), item.at("distance"), item.at("limit"),
            item.value("min_time", .15), item.value("max_time", 10.), item.value("direction", "A_TO_B"),
            item.value("verified", false), item.value("enabled", true)});
    }
    const Json rules = value.value("rules", Json::object());
    for (const auto& [key, item] : rules.items()) {
        config.rules[key] = {item.value("enabled", true), item.value("sensitivity", .65), item.value("confidence", .3),
            item.value("enter", .35), item.value("release", .45), item.value("cooldown", 2.),
            item.value("risk_threshold", "WARNING"), item.value("snapshot", true), item.value("retention_days", 14)};
    }
    return config;
}

Configuration FileConfigurationStore::load() const {
    std::ifstream file(path_);
    if (!file) throw std::runtime_error("Cannot read configuration");
    return Configuration::fromJson(Json::parse(file));
}

Pipeline::Pipeline(IObjectTracker& tracker, ICalibrationEngine& calibration, ICollisionPredictor& collision,
                   IZoneEvaluator& zones, ISpeedEstimator& speed, EventMachine& events)
    : tracker_(tracker), calibration_(calibration), collision_(collision), zones_(zones), speed_(speed), events_(events) {}

void Pipeline::configure(Configuration config) {
    if (configuration_.imagePoints != config.imagePoints || configuration_.groundPoints != config.groundPoints ||
        calibrationFit_.reason.empty()) {
        history_.clear();
        calibrationFit_ = calibration_.fit(config.imagePoints, config.groundPoints);
    }
    speed_.evaluate({}, {}, missing, false);
    configuration_ = std::move(config);
}

Json Pipeline::process(const std::vector<Detection>& detections, double ts, bool trustedTimestamp) {
    auto tracks = tracker_.update(detections, ts, configuration_.forkliftAnchor);
    Json trackResults = Json::array(), pairs = Json::array(), speedResults = Json::array();
    for (auto& track : tracks) {
        if (!track.missed) track.ground = calibration_.project(track.image);
        if (track.ground) {
            auto it = history_.find(track.id);
            Point velocity;
            bool ready = false;
            if (trustedTimestamp && it != history_.end()) {
                const auto& previous = it->second;
                const double dt = ts - previous.ts;
                if (dt >= .015 && dt <= .6) {
                    const Point raw = (*track.ground - previous.point) / dt;
                    velocity = previous.ready ? previous.velocity * .68 + raw * .32 : raw;
                    track.groundVelocity = velocity;
                    ready = true;
                }
            }
            history_[track.id] = {*track.ground, velocity, ts, ready};
        } else {
            history_.erase(track.id);
        }
        Json trail = Json::array();
        for (const auto& p : track.trail) trail.push_back(pointJson(p));
        trackResults.push_back({{"track_id", track.id}, {"class_id", static_cast<int>(track.label)},
            {"class_name", labelName(track.label)}, {"confidence", track.confidence}, {"bbox", boxJson(track.box)},
            {"image_position", pointJson(track.image)}, {"ground_position", maybePoint(track.ground)},
            {"image_velocity", pointJson(track.imageVelocity)}, {"velocity_x", track.groundVelocity ? track.groundVelocity->x : missing},
            {"velocity_y", track.groundVelocity ? track.groundVelocity->y : missing},
            {"speed", track.groundVelocity ? cv::norm(*track.groundVelocity) : missing},
            {"direction", track.age > 2 ? std::atan2(track.imageVelocity.y, track.imageVelocity.x) : missing},
            {"age", track.age}, {"last_seen", track.lastSeen}, {"tracking_status", track.missed ? "OCCLUDED" :
              track.age < 3 ? "TENTATIVE" : "TRACKED"}, {"stability", track.stability}, {"trail", trail}});
    }
    for (auto it = history_.begin(); it != history_.end();) {
        if (ts - it->second.ts > 1.) it = history_.erase(it);
        else ++it;
    }
    auto candidates = zones_.evaluate(tracks, configuration_.zones);
    for (const auto& person : tracks) {
        if (person.label != Label::Person) continue;
        for (const auto& vehicle : tracks) {
            if (vehicle.label != Label::Forklift) continue;
            auto risk = collision_.predict(person, vehicle, configuration_.collision);
            auto details = riskJson(risk);
            if (risk.metric) {
                auto toImage = [&](const std::optional<Point>& point) {
                    return point ? calibration_.unproject(*point) : std::nullopt;
                };
                details["collision_image"] = maybePoint(toImage(risk.collisionPoint));
                details["person_future_image"] = maybePoint(toImage(risk.personFuture));
                details["forklift_future_image"] = maybePoint(toImage(risk.forkliftFuture));
            } else {
                details["collision_image"] = details.at("collision_point");
                details["person_future_image"] = details.at("person_future");
                details["forklift_future_image"] = details.at("forklift_future");
            }
            pairs.push_back(details);
            if (risk.risk == Risk::Caution || risk.risk == Risk::Warning || risk.risk == Risk::Critical) {
                const auto key = "COLLISION_RISK:" + std::to_string(person.id) + ":" + std::to_string(vehicle.id);
                candidates.push_back({key, "COLLISION_RISK", riskName(risk.risk), {person.id, vehicle.id}, {},
                                      risk.confidence, std::move(details)});
            }
        }
    }
    for (const auto& reading : speed_.evaluate(tracks, configuration_.lines, ts, trustedTimestamp)) {
        auto details = readingJson(reading);
        speedResults.push_back(details);
        if (reading.kmh > reading.limit) {
            const auto key = "FORKLIFT_OVERSPEED:" + reading.line + ":" + std::to_string(reading.track);
            candidates.push_back({key, "FORKLIFT_OVERSPEED", "WARNING", {reading.track}, reading.line,
                                  reading.confidence, std::move(details)});
        }
    }
    for (auto& candidate : candidates) {
        auto rule = configuration_.rules.find(candidate.type);
        if (rule != configuration_.rules.end()) {
            candidate.details["rule"] = {{"enter", rule->second.enter}, {"release", rule->second.release},
                {"cooldown", rule->second.cooldown}, {"confidence", rule->second.confidence},
                {"sensitivity", rule->second.sensitivity}, {"risk_threshold", rule->second.riskThreshold}};
        }
    }
    const int active = events_.update(candidates, configuration_.rules, ts, configuration_.revision);
    return {{"tracks", trackResults}, {"pairs", pairs}, {"speed", speedResults}, {"active_events", active},
            {"revision", configuration_.revision}, {"calibration", {{"valid", calibrationFit_.valid},
              {"rms", calibrationFit_.rms}, {"reason", calibrationFit_.reason}}}};
}
}
