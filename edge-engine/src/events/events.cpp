#include "sentriva.hpp"
#include <algorithm>

namespace sentriva {
void LocalEventSink::emit(const Json& event) { outgoing_.push_back(event); }
Json LocalEventSink::take() { auto output = std::move(outgoing_); outgoing_ = Json::array(); return output; }
void EventMachine::publish(const Entry& entry, double ts, bool active, const std::string& reason) {
    const auto& candidate = entry.trigger;
    sink_.emit({{"id", entry.id}, {"type", candidate.type}, {"severity", candidate.severity},
                {"start_time", entry.started}, {"timestamp", ts}, {"end_time", active ? Json(nullptr) : Json(ts)},
                {"duration", active ? Json(nullptr) : Json(ts - entry.started)}, {"track_ids", candidate.tracks},
                {"zone_id", candidate.zone}, {"confidence", candidate.confidence}, {"rule_version", entry.revision},
                {"snapshot_enabled", entry.rule.snapshot}, {"retention_days", entry.rule.retentionDays},
                {"signal_status", "LOCAL"}, {"details", candidate.details}, {"state", active ? "ACTIVE" : "CLEARED"},
                {"reason", reason}});
}

int EventMachine::update(const std::vector<Candidate>& candidates, const std::map<std::string, EventRule>& rules,
                         double ts, long revision) {
    std::map<std::string, const Candidate*> present;
    for (const auto& candidate : candidates) {
        auto rule = rules.find(candidate.type);
        if (rule != rules.end() && rule->second.enabled && candidate.confidence >= std::clamp(rule->second.confidence + (.65 - rule->second.sensitivity) * .35, 0., 1.) &&
            (candidate.type != "COLLISION_RISK" || rule->second.riskThreshold == "CAUTION" ||
             (candidate.severity == "WARNING" && rule->second.riskThreshold == "WARNING") ||
             candidate.severity == "CRITICAL")) {
            present[candidate.key] = &candidate;
            entries_.try_emplace(candidate.key);
        }
    }
    int active = 0;
    for (auto it = entries_.begin(); it != entries_.end();) {
        const auto& key = it->first;
        auto& entry = it->second;
        const Candidate* candidate = present.count(key) ? present.at(key) : nullptr;
        if (entry.state == State::Cooldown && ts >= entry.cooldown) entry.state = State::Idle;
        if (entry.state == State::Idle && candidate) {
            entry.state = State::Pending;
            entry.changed = ts;
        }
        if (entry.state == State::Pending) {
            if (!candidate) {
                entry.state = State::Idle;
            } else {
                entry.rule = rules.at(candidate->type);
                if (ts - entry.changed + 1e-8 >= entry.rule.enter) {
                    entry.state = State::Active;
                    entry.started = entry.changed;
                    entry.id = session_ + "-" + std::to_string(++sequence_);
                    entry.trigger = *candidate;
                    entry.revision = revision;
                    publish(entry, ts, true, "CONFIRMED");
                }
            }
        }
        if (entry.state == State::Active && !candidate) {
            entry.state = State::Clearing;
            entry.changed = ts;
        }
        if (entry.state == State::Clearing) {
            if (candidate) {
                entry.state = State::Active;
            } else if (ts - entry.changed + 1e-8 >= entry.rule.release) {
                publish(entry, ts, false, "RELEASED");
                entry.state = State::Cooldown;
                entry.cooldown = ts + entry.rule.cooldown;
            }
        }
        if (entry.state == State::Active || entry.state == State::Clearing) ++active;
        if (entry.state == State::Idle) it = entries_.erase(it);
        else ++it;
    }
    return active;
}
void EventMachine::finish(double ts, const std::string& reason) {
    for (const auto& [key, entry] : entries_) {
        (void)key;
        if (entry.state == State::Active || entry.state == State::Clearing) publish(entry, ts, false, reason);
    }
    entries_.clear();
}
}
