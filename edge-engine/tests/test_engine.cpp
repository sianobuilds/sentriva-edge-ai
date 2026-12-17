#include "sentriva.hpp"
#include "../adapters/vendor-sdk/mock.hpp"
#include <cmath>
#include <iostream>
#include <stdexcept>

using namespace sentriva;
void check(bool v, const char* message) { if (!v) throw std::runtime_error(message); }
bool close(double a, double b, double epsilon = 1e-6) { return std::abs(a - b) < epsilon; }

int main() {
    try {
        check(close(iou({0, 0, .4, .4}, {.2, .2, .4, .4}), 1. / 7.), "IoU");
        check(contactPoint({.1, .2, .2, .4}, Label::Person, {}) == Point(.2, .2 + .4), "Person contact point");
        const std::vector<Point> square{{0, 0}, {1, 0}, {1, 1}, {0, 1}};
        check(validPolygon(square) && pointInPolygon({.4, .5}, square) && pointInPolygon({0, .4}, square), "Polygon containment");
        check(!validPolygon({{0, 0}, {1, 1}, {1, 0}, {0, 1}}), "Self-intersecting polygon");
        GroundPlaneCalibration calibration;
        check(calibration.fit(square, {{0, 0}, {10, 0}, {10, 6}, {0, 6}}).valid, "Homography fit");
        auto world = calibration.project({.50, .50});
        check(world && close(world->x, 5.) && close(world->y, 3.), "Ground projection");
        check(!calibration.project({1.1, .5}), "Reject extrapolation");
        check(!calibration.fit({{.1, .1}, {.2, .2}, {.3, .3}, {.4, .4}}, square).valid, "Reject degenerate calibration");

        LightweightObjectTracker tracker;
        auto tracks = tracker.update({{Label::Forklift, .9, {.15, .45, .12, .15}}}, 0., {.5, 1});
        const int id = tracks.front().id;
        tracks = tracker.update({{Label::Forklift, .9, {.17, .45, .12, .15}}}, .1, {.5, 1});
        check(tracks.size() == 1 && tracks.front().id == id, "Persistent track");
        tracks = tracker.update({}, .2, {.5, 1});
        check(tracks.size() == 1 && tracks.front().missed == 1, "Short occlusion");
        check(tracker.update({}, 1., {.5, 1}).empty(), "Expired track");

        Track a{1, Label::Person, .95, {}, {.1, .5}, {}, Point(0, 0), Point(1, 0), {}, 6, 0, 0, 1};
        Track b{2, Label::Forklift, .95, {}, {.2, .5}, {}, Point(6, 0), Point(-1, 0), {}, 6, 0, 0, 1};
        CollisionRiskEngine collision;
        CollisionSettings settings;
        settings.safeDistance = 2.;
        auto risk = collision.predict(a, b, settings);
        check(close(risk.cpaTime, 3.) && close(risk.cpaDistance, 0.) && close(risk.ttc, 2.) &&
              risk.risk == Risk::Warning, "Distinct TTC and CPA");
        b.groundVelocity = Point(2, 0);
        check(collision.predict(a, b, settings).risk == Risk::Normal, "Separating tracks");
        b.groundVelocity = a.groundVelocity;
        check(collision.predict(a, b, settings).risk == Risk::Normal, "Parallel tracks");
        a.groundVelocity = b.groundVelocity = Point();
        check(collision.predict(a, b, settings).risk == Risk::Normal, "Stationary and separated");
        b.missed = 1;
        check(collision.predict(a, b, settings).risk == Risk::Unknown, "Occluded track");
        b.missed = 0;
        b.groundVelocity.reset();
        check(collision.predict(a, b, settings).risk == Risk::Unknown, "Ground velocity unavailable");
        a.ground.reset();
        check(!collision.predict(a, b, settings).metric, "Relative mode");
        PolygonZoneEngine zones;
        const auto zoneResults = zones.evaluate({a, b}, {{"z1","Ped","PEDESTRIAN_ZONE","#fff",true,square},
             {"z2","Fkl","FORKLIFT_ZONE","#fff",true,square}, {"z3","Load","LOADING_ZONE","#fff",true,square}});
        check(zoneResults.size() == 3 && zoneResults.at(2).tracks.size() == 2, "Independent overlapping zones");

        LineCrossingSpeedEngine speed;
        const std::vector<SpeedLine> lines{{"s","Meter",{.3, 0},{.3, 1},{.6, 0},{.6, 1},3.,9.,.1,5.,
                                           "A_TO_B",true,true}};
        b.image = {.2,.5};
        check(speed.evaluate({b}, lines, 0., true).empty(), "No speed without crossing");
        b.image.x = .4;
        check(speed.evaluate({b}, lines, .4, true).empty(), "No speed after one line");
        b.image.x = .7;
        const auto samples = speed.evaluate({b}, lines, .9, true);
        check(samples.size() == 1 && close(samples[0].kmh, 3.6 * 3 / (.4 + .5 * 2 / 3 - .2)) &&
              samples[0].kmh > samples[0].limit, "Speed interpolation from media timestamps");
        check(speed.evaluate({b}, lines, 1., false).empty(), "Missing source timestamps");

        LineCrossingSpeedEngine reversed;
        b.image = {.7, .5};
        reversed.evaluate({b}, lines, 0., true);
        b.image.x = .5;
        reversed.evaluate({b}, lines, .3, true);
        b.image.x = .2;
        check(reversed.evaluate({b}, lines, .6, true).empty(), "Reverse-direction crossing rejected");

        LineCrossingSpeedEngine changedTrack;
        b.image = {.2, .5};
        changedTrack.evaluate({b}, lines, 0., true);
        b.image.x = .4;
        changedTrack.evaluate({b}, lines, .3, true);
        b.id = 10;
        b.image.x = .7;
        check(changedTrack.evaluate({b}, lines, .6, true).empty(), "Track ID change rejects speed");
        LineCrossingSpeedEngine repeated;
        b.image.x = .2;
        repeated.evaluate({b}, lines, 0., true);
        b.image.x = .4;
        repeated.evaluate({b}, lines, .3, true);
        b.image.x = .2;
        repeated.evaluate({b}, lines, .6, true);
        b.image.x = .4;
        repeated.evaluate({b}, lines, .9, true);
        b.image.x = .7;
        const auto repeatSample = repeated.evaluate({b}, lines, 1.2, true);
        check(repeatSample.size() == 1 && close(repeatSample.at(0).start, .75), "Latest line crossing starts the measurement");

        LocalEventSink sink;
        EventMachine events(sink, "test");
        const auto intrusion = zoneResults.front();
        EventRule rule;
        rule.enter = .3;
        rule.release = .2;
        rule.cooldown = 1.;
        const std::map<std::string, EventRule> rules{{intrusion.type, rule}};
        events.update({intrusion}, rules, 0, 1);
        events.update({intrusion}, rules, .2, 1);
        check(sink.take().empty(), "Pending confirmation");
        check(events.update({intrusion}, rules, .3, 1) == 1 && sink.take().size() == 1, "Active confirmation");
        events.update({intrusion}, rules, .4, 1);
        check(sink.take().empty(), "No duplicate activation");
        events.update({}, rules, .5, 1);
        events.update({}, rules, .6, 1);
        check(sink.take().empty(), "Pending release");
        events.update({}, rules, .7, 1);
        const auto end = sink.take();
        check(end.size() == 1 && end[0]["state"] == "CLEARED", "Released after confirmation");
        events.update({intrusion}, rules, .8, 1);
        events.update({intrusion}, rules, 1.5, 1);
        check(sink.take().empty(), "Cooldown suppresses retrigger");
        MockVendorSDKAdapter mock;
        mock.emit(end.at(0));
        check(mock.status()["sdk"] == "PENDING_VENDOR_SDK" && mock.takeEvents().size() == 1,
              "Mock SDK event delivery");
        std::cout << "Geometry, tracking, homography, CPA/TTC, zones, speed and event lifecycle passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
