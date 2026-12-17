#include "sentriva.hpp"
#include <algorithm>
#include <cmath>

namespace sentriva {
PairRisk CollisionRiskEngine::predict(const Track& person, const Track& forklift, const CollisionSettings& s) const {
    PairRisk result{};
    result.person = person.id;
    result.forklift = forklift.id;
    result.risk = Risk::Unknown;
    result.metric = person.ground && forklift.ground;
    result.confidence = std::min(person.confidence * person.stability, forklift.confidence * forklift.stability);
    const Point a = result.metric ? *person.ground : person.image;
    const Point b = result.metric ? *forklift.ground : forklift.image;
    const Point r = b - a;
    result.distance = cv::norm(r);
    if (person.missed || forklift.missed || std::min(person.stability, forklift.stability) < s.trackingThreshold ||
        (result.metric && (!person.groundVelocity || !forklift.groundVelocity))) {
        result.reason = "TRACK_UNCERTAIN";
        return result;
    }
    const Point va = result.metric ? *person.groundVelocity : person.imageVelocity;
    const Point vb = result.metric ? *forklift.groundVelocity : forklift.imageVelocity;
    const Point v = vb - va;
    const double speed2 = v.dot(v), approach = r.dot(v);
    const double radius = result.metric ? s.safeDistance : s.relativeEnvelope;
    result.relativeVelocity = v;
    const double epsilon = result.metric ? 1e-4 : 1e-8;
    result.cpaTime = speed2 > epsilon ? std::clamp(-approach / speed2, 0., s.horizon) : 0.;
    result.cpaDistance = cv::norm(r + v * result.cpaTime);
    result.personFuture = a + va * s.horizon;
    result.forkliftFuture = b + vb * s.horizon;
    const double clearance = r.dot(r) - radius * radius;
    if (clearance <= 0.) {
        result.ttc = 0.;
    } else if (speed2 > epsilon && approach < 0.) {
        const double discriminant = approach * approach - speed2 * clearance;
        if (discriminant >= 0.) {
            const double time = (-approach - std::sqrt(discriminant)) / speed2;
            if (time >= 0. && time <= s.horizon) result.ttc = time;
        }
    }
    if (std::isfinite(result.ttc)) {
        const double t = result.ttc;
        result.risk = t <= s.criticalTime ? Risk::Critical : t <= s.warningTime ? Risk::Warning : Risk::Caution;
        result.reason = clearance <= 0 ? "ENVELOPE_OVERLAP" : "PREDICTED_ENVELOPE_ENTRY";
        result.collisionPoint = (a + b + (va + vb) * t) * .5;
    } else if (approach < 0. && result.cpaDistance <= radius * 1.35) {
        result.risk = Risk::Caution;
        result.reason = "NEAR_APPROACH";
    } else {
        result.risk = Risk::Normal;
        result.reason = speed2 <= epsilon ? "PARALLEL_OR_STATIONARY" : approach >= 0. ? "SEPARATING" : "CLEAR";
    }
    return result;
}
}
