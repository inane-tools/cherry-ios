import UIKit
import WebKit
import Capacitor

/// Capacitor's view controller plus what Cherry's renderer expects from its
/// desktop shell: the `cherry-media` scheme and the CherryNative plugin.
class CherryBridgeViewController: CAPBridgeViewController {
    private let mediaHandler = MediaSchemeHandler()

    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        configuration.setURLSchemeHandler(mediaHandler, forURLScheme: "cherry-media")
        // Capacitor turns on the element Fullscreen API, which iPhone Safari
        // does not offer. With it on, Cherry's player fullscreen button crashed
        // the app on an iPhone (most likely inside WebKit's fullscreen code).
        // Off, `requestFullscreen` is missing, and the button's own error
        // handling shows "Could not change fullscreen" instead. iPad keeps it.
        if UIDevice.current.userInterfaceIdiom == .phone {
            configuration.preferences.isElementFullscreenEnabled = false
        }
        return configuration
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(CherryNativePlugin())
        // Cherry's own background, so no white flash before the first paint.
        let background = UIColor(red: 10 / 255, green: 10 / 255, blue: 15 / 255, alpha: 1)
        view.backgroundColor = background
        webView?.isOpaque = false
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
    }
}
