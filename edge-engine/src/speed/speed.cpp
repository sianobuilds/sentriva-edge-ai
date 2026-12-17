#include "sentriva.hpp"
#include <algorithm>
#include <cmath>

namespace sentriva {
std::vector<SpeedReading> LineCrossingSpeedEngine::evaluate(const std::vector<Track>& tracks,
    const std::vector<SpeedLine>& lines, double ts, bool trustworthy) {
    std::vector<SpeedReading> result;
    if (!trustworthy || !std::isfinite(ts)) {
        previous_.clear();
        return result;
    }
    std::set<std::pair<std::string, int>> seen;
    for (const auto& line : lines) {
        if (!line.enabled) continue;
        for (const auto& track : tracks) {
            if (track.label != Label::Forklift || track.missed || track.stability < .40) continue;
            const auto key = std::make_pair(line.id, track.id);
            seen.insert(key);
            auto& state = previous_[key];
            if (std::isfinite(state.time) && ts > state.time && ts - state.time <= .6) {
                std::vector<std::pair<double, int>> hits;
                if (auto a = crossing(state.position, track.image, line.a1, line.a2)) hits.emplace_back(*a, 0);
                if (auto b = crossing(state.position, track.image, line.b1, line.b2)) hits.emplace_back(*b, 1);
                std::sort(hits.begin(), hits.end());
                for (const auto& [fraction, index] : hits) {
                    const double at = state.time + (ts - state.time) * fraction;
                    const bool starts = index == 0 ? line.direction != "B_TO_A" : line.direction != "A_TO_B";
                    if (state.first != index && state.first != -1 && at - state.pending <= line.maxTime) {
                        const double elapsed = at - state.pending;
                        if (elapsed >= line.minTime) {
                            state.reading = SpeedReading{track.id, line.id, state.first == 0 ? "A_TO_B" : "B_TO_A",
                                state.pending, at, 3.6 * line.distance / elapsed, line.limit, track.confidence, line.verified};
                        }
                        state.first = -1;
                    } else if (starts) {
                        state.first = index;
                        state.pending = at;
                    }
                }
            } else if (std::isfinite(state.time) && ts != state.time) {
                state.first = -1;
                state.reading.reset();
            }
            state.position = track.image;
            state.time = ts;
            if (state.reading && ts - state.reading->end <= 2.0) result.push_back(*state.reading);
        }
    }
    for (auto it = previous_.begin(); it != previous_.end();) {
        if (!seen.count(it->first) && ts - it->second.time > .65) it = previous_.erase(it);
        else ++it;
    }
    return result;
}
}
