import AppKit
import CoreFoundation
import WebKit

/// Gate for a single dedicated Lūm webview. No arbitrary patterns, device APIs,
/// file access, external commands, or cross-origin messages are admitted.
struct TrackpadHapticGate {
    let trustedPage: URL
    private var lastAccepted: TimeInterval?

    init(trustedPage: URL) {
        self.trustedPage = trustedPage
    }

    mutating func accept(body: Any, page: URL, isMainFrame: Bool, isActive: Bool,
                         isPrimaryPressed: Bool, now: TimeInterval) -> NSHapticFeedbackManager.FeedbackPattern? {
        guard isMainFrame, isActive, now.isFinite,
              page.scheme == trustedPage.scheme, page.host == trustedPage.host,
              page.port == trustedPage.port, page.path == trustedPage.path,
              page.user == nil, page.password == nil,
              let request = body as? [String: Any], Set(request.keys) == ["version", "kind"],
              let version = request["version"] as? NSNumber,
              CFGetTypeID(version) != CFBooleanGetTypeID(), version.doubleValue == 1,
              let kind = request["kind"] as? String else { return nil }
        if let prior = lastAccepted, now - prior < 0.08 { return nil }

        let pattern: NSHapticFeedbackManager.FeedbackPattern
        switch kind {
        case "long-press":
            // A delayed long-press must still be physically held in this native window.
            guard isPrimaryPressed else { return nil }
            pattern = .generic
        case "drag":
            guard isPrimaryPressed else { return nil }
            pattern = .alignment
        case "selection": pattern = .alignment
        case "tick": pattern = .levelChange
        case "release": pattern = .generic
        default: return nil
        }
        lastAccepted = now
        return pattern
    }
}

/// Register only on the chosen Lūm-owned content controller and remove on teardown.
/// The result acknowledges submission to AppKit, not evidence of physical vibration.
@available(macOS 11.0, *)
@MainActor
final class LumHapticBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "lumHaptic"
    private var gate: TrackpadHapticGate

    init(trustedPage: URL) {
        gate = TrackpadHapticGate(trustedPage: trustedPage)
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.name == Self.handlerName,
              let page = message.frameInfo.request.url,
              let window = message.webView?.window,
              let pattern = gate.accept(
                body: message.body, page: page, isMainFrame: message.frameInfo.isMainFrame,
                isActive: NSApp.isActive && window.isKeyWindow && window.isVisible,
                isPrimaryPressed: NSEvent.pressedMouseButtons & 1 == 1,
                now: ProcessInfo.processInfo.systemUptime
              ) else {
            replyHandler(false, nil)
            return
        }
        // Fetch the OS-selected performer for every accepted gesture so the
        // device, accessibility settings and preferences remain AppKit-owned.
        NSHapticFeedbackManager.defaultPerformer.perform(pattern, performanceTime: .now)
        replyHandler(true, nil)
    }
}
