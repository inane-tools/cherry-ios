import UIKit
import WebKit

/// The iOS counterpart of Electron's login window (openLogin in
/// cherry/electron/main.mjs): music.youtube.com in a web view, navigation
/// limited to YouTube and Google, and the cookies read back for the bridge,
/// which captures the session with cherry/electron/login.mjs.
///
/// It uses the default website data store, which the app's own web view also
/// uses; clearData therefore removes only YouTube and Google records, never
/// the app's localStorage.
final class LoginViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private(set) var webView: WKWebView!
    private static let domains = ["youtube.com", "google.com"]
    /// Same expression as captureLoginContext in main.mjs.
    private static let contextScript = "globalThis.ytcfg?.get ? ({ accountIndex: Number(globalThis.ytcfg.get('SESSION_INDEX') ?? 0), selectedChannelId: String(globalThis.ytcfg.get('DELEGATED_SESSION_ID') ?? '') }) : null"

    var isOpen: Bool { viewIfLoaded?.window != nil || navigationController?.presentingViewController != nil }

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        // The phone's own Safari agent: Google refuses sign-in in web views it
        // recognises as embedded, and WKWebView's default agent has no Safari token.
        let major = UIDevice.current.systemVersion.split(separator: ".").first.map(String.init) ?? "18"
        configuration.applicationNameForUserAgent = "Version/\(major).0 Mobile/15E148 Safari/604.1"
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Sign in to YouTube Music"
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .close, target: self, action: #selector(closeTapped))
        webView.load(URLRequest(url: URL(string: "https://music.youtube.com")!))
    }

    @objc private func closeTapped() { close() }

    func close() {
        guard let navigation = navigationController, navigation.presentingViewController != nil else { return }
        navigation.dismiss(animated: true)
    }

    static func valid(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", let host = url.host?.lowercased() else { return false }
        return Self.domains.contains { NetworkPolicy.matches(host, $0) }
    }

    // Main-frame navigation stays on YouTube/Google, as will-navigate does on
    // desktop. Sub-frames (Google's sign-in iframes) load freely, as there.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let mainFrame = action.targetFrame?.isMainFrame ?? true
        if !mainFrame || action.request.url?.scheme == "about" { decisionHandler(.allow); return }
        decisionHandler(Self.valid(action.request.url) ? Self.allowWithoutAppLink : .cancel)
    }

    /// WebKit's `_WKNavigationActionPolicyAllowWithoutTryingAppLink`
    /// (`allow + 2`): load the page here instead of handing a music.youtube.com
    /// universal link to the YouTube Music app, which took over sign-in once.
    /// The value is private to WebKit (not App Store safe), which a sideloaded
    /// build can live with.
    private static let allowWithoutAppLink =
        WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow

    // Pop-ups open in place when allowed, like setWindowOpenHandler on desktop.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if Self.valid(action.request.url) { webView.load(action.request) }
        return nil
    }

    /// ytcfg's account index and brand channel, once music.youtube.com loaded.
    func sessionContext(_ done: @escaping ([String: Any]?) -> Void) {
        guard webView.url?.host == "music.youtube.com" else { done(nil); return }
        var finished = false
        let finish: ([String: Any]?) -> Void = { value in
            if finished { return }
            finished = true
            done(value)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { finish(nil) }
        webView.evaluateJavaScript(Self.contextScript) { value, _ in finish(value as? [String: Any]) }
    }

    static func cookies(_ done: @escaping ([[String: Any]]) -> Void) {
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
            done(cookies.map { (cookie: HTTPCookie) -> [String: Any] in
                var item: [String: Any] = ["name": cookie.name, "value": cookie.value, "domain": cookie.domain]
                if let expires = cookie.expiresDate { item["expirationDate"] = expires.timeIntervalSince1970 }
                return item
            })
        }
    }

    static func clearData(_ done: @escaping () -> Void) {
        let store = WKWebsiteDataStore.default()
        let types = WKWebsiteDataStore.allWebsiteDataTypes()
        store.fetchDataRecords(ofTypes: types) { records in
            let google = records.filter { record in
                Self.domains.contains { NetworkPolicy.matches(record.displayName.lowercased(), $0) }
            }
            store.removeData(ofTypes: types, for: google) {
                // Records group by site; drop any cookie left under a subdomain too.
                store.httpCookieStore.getAllCookies { cookies in
                    let stale = cookies.filter { cookie in
                        let domain = cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased()
                        return Self.domains.contains { NetworkPolicy.matches(domain, $0) }
                    }
                    guard !stale.isEmpty else { done(); return }
                    let group = DispatchGroup()
                    for cookie in stale {
                        group.enter()
                        store.httpCookieStore.delete(cookie) { group.leave() }
                    }
                    group.notify(queue: .main) { done() }
                }
            }
        }
    }
}
