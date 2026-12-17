#include "sentriva.hpp"
#include <algorithm>

namespace sentriva {
std::vector<Candidate> PolygonZoneEngine::evaluate(const std::vector<Track>& tracks, const std::vector<Zone>& zones) const {
    std::vector<Candidate> result;
    for (const auto& zone : zones) {
        if (!zone.enabled) continue;
        std::vector<const Track*> people, vehicles;
        for (const auto& track : tracks) {
            if (!track.missed && pointInPolygon(track.image, zone.vertices))
                (track.label == Label::Person ? people : vehicles).push_back(&track);
        }
        const auto emit = [&](std::string type, const Track& track, const Track* other) {
            std::vector<int> ids{track.id};
            if (other) ids.push_back(other->id);
            const std::string key = type + ":" + zone.id + ":" + std::to_string(track.id) +
                                    (other ? ":" + std::to_string(other->id) : "");
            const double confidence = other ? std::min(track.confidence, other->confidence) : track.confidence;
            result.push_back({key, type, "WARNING", ids, zone.id, confidence,
                             {{"zone_name", zone.name}, {"zone_type", zone.type}, {"point", pointJson(track.image)}}});
        };
        if (zone.type == "PEDESTRIAN_ZONE") {
            for (const auto* track : vehicles) emit("PEDESTRIAN_ZONE_INTRUSION", *track, nullptr);
        } else if (zone.type == "FORKLIFT_ZONE") {
            for (const auto* track : people) emit("FORKLIFT_ZONE_INTRUSION", *track, nullptr);
        } else if (zone.type == "LOADING_ZONE") {
            for (const auto* person : people)
                for (const auto* vehicle : vehicles) emit("LOADING_ZONE_CONFLICT", *person, vehicle);
        }
    }
    return result;
}
}
