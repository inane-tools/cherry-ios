import Foundation
import WebKit

/// `cherry-media://stream/?url=<googlevideo URL>`: the iOS form of the
/// `cherry-media` protocol in cherry/electron/main.mjs. Cherry's renderer
/// points <audio>, DASH and its range probes at this scheme on every desktop
/// build, so serving it here lets the renderer run unchanged.
///
/// As on desktop it forwards only Range, sends a browser agent and
/// `Accept-Encoding: identity` (byte ranges must match the file), allows only
/// googlevideo.com (and its redirects), and answers with CORS headers so the
/// page can read the bytes (DASH, the visualizer). googlevideo URLs carry
/// their own signatures; no cookies are sent.
///
/// The session's delegate queue is the main queue, so every WKURLSchemeTask
/// call and both dictionaries stay on the main thread, as WebKit requires.
final class MediaSchemeHandler: NSObject, WKURLSchemeHandler, URLSessionDataDelegate {
    private let redirects = RedirectPolicy(media: true)
    private lazy var session = URLSession(configuration: NetworkPolicy.sessionConfiguration(), delegate: self, delegateQueue: .main)
    private var schemeTasks: [Int: WKURLSchemeTask] = [:]
    private var dataTasks: [ObjectIdentifier: URLSessionDataTask] = [:]
    private var responded = Set<Int>()

    private static let cors: [String: String] = [
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Range",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
    ]
    private static let forwarded = ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]

    func webView(_ webView: WKWebView, start schemeTask: WKURLSchemeTask) {
        let request = schemeTask.request
        let method = request.httpMethod ?? "GET"
        if method == "OPTIONS" { respond(schemeTask, status: 204); return }
        guard method == "GET" else { respond(schemeTask, status: 405); return }
        guard let url = request.url,
              let raw = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value,
              let source = URL(string: raw), NetworkPolicy.media(source) else {
            respond(schemeTask, status: 502); return
        }
        var upstream = URLRequest(url: source, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        if let range = request.value(forHTTPHeaderField: "Range") { upstream.setValue(range, forHTTPHeaderField: "Range") }
        upstream.setValue(NetworkPolicy.userAgent, forHTTPHeaderField: "User-Agent")
        upstream.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let task = session.dataTask(with: upstream)
        schemeTasks[task.taskIdentifier] = schemeTask
        dataTasks[ObjectIdentifier(schemeTask)] = task
        task.resume()
    }

    /// WebKit stopped the load (seek, new track, cancelled probe). The task
    /// must not be touched after this, so forget it before cancelling.
    func webView(_ webView: WKWebView, stop schemeTask: WKURLSchemeTask) {
        guard let task = dataTasks.removeValue(forKey: ObjectIdentifier(schemeTask)) else { return }
        schemeTasks[task.taskIdentifier] = nil
        responded.remove(task.taskIdentifier)
        task.cancel()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        let next = redirects.next(for: task, response: response, request: request)
        if next == nil { task.cancel() }
        completionHandler(next)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let schemeTask = schemeTasks[dataTask.taskIdentifier], let http = response as? HTTPURLResponse else {
            completionHandler(.cancel); return
        }
        if !(200..<300).contains(http.statusCode) { NSLog("[media] CDN returned HTTP %ld", http.statusCode) }
        var headers = Self.cors
        for name in Self.forwarded {
            if let value = http.value(forHTTPHeaderField: name) { headers[name] = value }
        }
        responded.insert(dataTask.taskIdentifier)
        schemeTask.didReceive(HTTPURLResponse(url: schemeTask.request.url!, statusCode: http.statusCode,
                                              httpVersion: "HTTP/1.1", headerFields: headers)!)
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        schemeTasks[dataTask.taskIdentifier]?.didReceive(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        _ = redirects.finish(task)
        let id = task.taskIdentifier
        guard let schemeTask = schemeTasks.removeValue(forKey: id) else { return }
        dataTasks[ObjectIdentifier(schemeTask)] = nil
        let started = responded.remove(id) != nil
        if error == nil {
            schemeTask.didFinish()
        } else if !started {
            // Like the desktop relay: a failed upstream request is a 502.
            respond(schemeTask, status: 502)
        } else {
            schemeTask.didFailWithError(error!)
        }
    }

    private func respond(_ schemeTask: WKURLSchemeTask, status: Int) {
        guard let url = schemeTask.request.url,
              let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: Self.cors) else {
            schemeTask.didFailWithError(URLError(.badURL)); return
        }
        schemeTask.didReceive(response)
        schemeTask.didFinish()
    }
}
