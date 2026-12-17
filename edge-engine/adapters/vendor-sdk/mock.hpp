#pragma once
#include "sentriva.hpp"

namespace sentriva {
// Test double. No manufacturer interfaces, NPU or signaling hardware are involved.
class MockVendorSDKAdapter final : public IEventSink, public IDeviceMonitor {
    LocalEventSink events_;
public:
    void emit(const Json& event) override { events_.emit(event); }
    Json takeEvents() { return events_.take(); }
    Json status() const override {
        return {{"backend", "MOCK"}, {"sdk", "PENDING_VENDOR_SDK"}, {"device", "DEVICE_NOT_CONNECTED"}};
    }
};
}
