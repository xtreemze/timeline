import AppKit

@main
struct TrackpadHapticsTests {
    static func main() {
        let origin = URL(string: "http://127.0.0.1:4173/lum/")!
        var gate = TrackpadHapticGate(trustedPage: origin)
        let payload = ["version": 1, "kind": "long-press"] as [String: Any]
        func valid(_ now: TimeInterval, _ body: Any = payload, _ page: URL = origin,
                   main: Bool = true, active: Bool = true, pressed: Bool = true) -> NSHapticFeedbackManager.FeedbackPattern? {
            gate.accept(body: body, page: page, isMainFrame: main, isActive: active,
                        isPrimaryPressed: pressed, now: now)
        }
        precondition(valid(1) == .generic)
        precondition(valid(1.02) == nil, "throttled")
        precondition(valid(2, main: false) == nil, "subframe")
        precondition(valid(2, active: false) == nil, "inactive")
        precondition(valid(2, pressed: false) == nil, "released before hold")
        precondition(valid(2, payload, URL(string: "http://127.0.0.1:4174/lum/")!) == nil, "wrong port")
        precondition(valid(2, payload, URL(string: "http://127.0.0.1:4173/other/")!) == nil, "wrong path")
        precondition(valid(2, ["version": 1, "kind": "cluster"]) == nil, "programmatic kind")
        precondition(valid(2, ["version": true, "kind": "long-press"]) == nil, "boolean version")
        precondition(valid(2, ["version": 1, "kind": "drag", "duration": 300]) == nil, "extra arbitrary input")
        precondition(valid(2, ["version": 2, "kind": "long-press"]) == nil, "unknown version")
        precondition(valid(2, ["version": 1, "kind": "selection"], pressed: false) == .alignment)
        precondition(valid(3, ["version": 1, "kind": "tick"]) == .levelChange)
        precondition(valid(4, ["version": 1, "kind": "release"], pressed: false) == .generic)
        precondition(valid(5, ["version": 1, "kind": "drag"]) == .alignment)
        print("PASS: native semantic admission, scope, primary hold, and throttle (no hardware pulse)")
    }
}
