import AppKit
import WebKit

/// Local development-only host. It cannot navigate to hosted/private workspaces.
@available(macOS 11.0, *)
@MainActor
final class LocalPilot: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    private let trustedPage = URL(string: "http://127.0.0.1:4177/lum/")!
    private var window: NSWindow?
    private var webView: WKWebView?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(
            LumHapticBridge(trustedPage: trustedPage), contentWorld: .page,
            name: LumHapticBridge.handlerName
        )
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        webView = view
        let hostWindow = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 800),
                                  styleMask: [.titled, .closable, .miniaturizable, .resizable],
                                  backing: .buffered, defer: false)
        hostWindow.title = "Lūm — local haptics pilot"
        hostWindow.contentView = view
        hostWindow.center()
        hostWindow.makeKeyAndOrderFront(nil)
        window = hostWindow
        NSApp.activate()
        view.load(URLRequest(url: trustedPage))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.targetFrame?.isMainFrame == true, let page = action.request.url,
              page.scheme == trustedPage.scheme, page.host == trustedPage.host,
              page.port == trustedPage.port, page.path == trustedPage.path,
              page.user == nil, page.password == nil else {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        webView?.configuration.userContentController.removeScriptMessageHandler(
            forName: LumHapticBridge.handlerName, contentWorld: .page
        )
    }

    static func main() {
        let app = NSApplication.shared
        let delegate = LocalPilot()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
        withExtendedLifetime(delegate) {}
    }
}

@main
struct LumPilot {
    @MainActor static func main() {
        if #available(macOS 11.0, *) { LocalPilot.main() }
    }
}
