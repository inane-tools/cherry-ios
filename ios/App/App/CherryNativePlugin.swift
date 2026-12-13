import Foundation
import UIKit
import WebKit
import Capacitor

/// Native services behind the iOS `window.cherryDesktop` bridge
/// (bridge/commands.ts): the network relay, the Keychain, and the sign-in sheet.
@objc(CherryNativePlugin)
public class CherryNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CherryNativePlugin"
    public let jsName = "CherryNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "fetch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keychainGet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keychainSet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openLogin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "closeLogin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loginStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearLoginData", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openExternal", returnType: CAPPluginReturnPromise),
    ]

    private static let methods: Set<String> = ["GET", "POST", "PUT", "DELETE", "HEAD"]
    private static let maxResponse = 32 * 1024 * 1024
    private static let keychainNames: Set<String> = ["auth", "lastfm"]
    private var login: LoginViewController?

    // MARK: Network

    @objc func fetch(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), NetworkPolicy.allowed(url) else {
            call.reject("Refused network destination"); return
        }
        let method = call.getString("method", "GET").uppercased()
        guard Self.methods.contains(method) else { call.reject("Invalid HTTP request"); return }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.httpMethod = method
        for (name, value) in call.getObject("headers") ?? [:] {
            if let value = value as? String { request.setValue(value, forHTTPHeaderField: name) }
        }
        if let body = call.getString("body"), method != "GET", method != "HEAD" {
            request.httpBody = Data(body.utf8)
        }
        let base64 = call.getBool("base64", false)
        let api = ApiSession.shared
        var task: URLSessionDataTask?
        task = api.session.dataTask(with: request) { data, response, error in
            let refused = task.map { api.refusedRedirect($0) } ?? false
            if refused { call.reject("Refused network destination"); return }
            if let error {
                call.reject("Network request to \(url.host ?? "server") failed: \(error.localizedDescription)"); return
            }
            guard let http = response as? HTTPURLResponse else { call.reject("No HTTP response"); return }
            let data = data ?? Data()
            if data.count > Self.maxResponse { call.reject("Response too large"); return }
            var headers: [String: String] = [:]
            for (name, value) in http.allHeaderFields {
                headers[String(describing: name).lowercased()] = String(describing: value)
            }
            // URLSession has already decoded the body; don't advertise the encoded size.
            if headers["content-encoding"] != nil {
                headers["content-encoding"] = nil
                headers["content-length"] = nil
            }
            let body = base64 ? data.base64EncodedString() : String(decoding: data, as: UTF8.self)
            call.resolve(["status": http.statusCode, "headers": headers, "body": body])
        }
        task?.resume()
    }

    // MARK: Keychain

    @objc func keychainGet(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), Self.keychainNames.contains(name) else { call.reject("Unknown secret"); return }
        do {
            if let value = try Keychain.read(name) { call.resolve(["value": value]) } else { call.resolve(["value": NSNull()]) }
        } catch { call.reject(error.localizedDescription) }
    }

    @objc func keychainSet(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), Self.keychainNames.contains(name) else { call.reject("Unknown secret"); return }
        do {
            try Keychain.write(name, call.getString("value"))
            call.resolve()
        } catch { call.reject(error.localizedDescription) }
    }

    // MARK: Sign-in

    @objc func openLogin(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let login = self.login, login.isOpen { call.resolve(); return }
            guard let presenter = self.bridge?.viewController else { call.reject("No window to present sign-in"); return }
            let login = LoginViewController()
            self.login = login
            let navigation = UINavigationController(rootViewController: login)
            navigation.modalPresentationStyle = .pageSheet
            presenter.present(navigation, animated: true)
            call.resolve()
        }
    }

    @objc func closeLogin(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.login?.close()
            self.login = nil
            call.resolve()
        }
    }

    @objc func loginStatus(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let login = self.login
            let open = login?.isOpen ?? false
            let url = open ? (login?.webView.url?.absoluteString ?? "") : ""
            LoginViewController.cookies { cookies in
                let finish: ([String: Any]?) -> Void = { context in
                    var result: [String: Any] = ["open": open, "url": url, "cookies": cookies]
                    result["context"] = context ?? NSNull()
                    call.resolve(result)
                }
                if open, let login { login.sessionContext(finish) } else { finish(nil) }
            }
        }
    }

    @objc func clearLoginData(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.login?.close()
            self.login = nil
            LoginViewController.clearData { call.resolve() }
        }
    }

    // MARK: Links

    @objc func openExternal(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.scheme == "https",
              url.user == nil, url.password == nil else {
            call.reject("Only HTTPS external links are supported"); return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url)
            call.resolve()
        }
    }
}
