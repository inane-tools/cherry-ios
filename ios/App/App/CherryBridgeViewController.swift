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
