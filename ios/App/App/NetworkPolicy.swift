import Foundation

/// The destination checks of cherry/electron/policy.mjs, as bridge/policy.ts
/// repeats them for the web side. The JS bridge checks the first URL; this
/// checks it again and every redirect, which only URLSession sees.
enum NetworkPolicy {
    static let hosts = [
        "youtube.com", "youtu.be", "youtubei.googleapis.com", "googleapis.com", "google.com", "googlevideo.com",
        "ytimg.com", "ggpht.com", "googleusercontent.com", "gstatic.com", "lrclib.net", "ws.audioscrobbler.com",
    ]
    static let maxRedirects = 5
    /// Desktop Safari, matching API_USER_AGENT in bridge/headers.ts.
    static let userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"

    static func matches(_ host: String, _ suffix: String) -> Bool {
        host == suffix || host.hasSuffix("." + suffix)
    }

    static func allowed(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", url.user == nil, url.password == nil,
              let host = url.host?.lowercased() else { return false }
        if let port = url.port, port != 443 { return false }
        return hosts.contains { matches(host, $0) }
    }

    static func media(_ url: URL) -> Bool {
        guard allowed(url), let host = url.host?.lowercased() else { return false }
        return matches(host, "googlevideo.com")
    }

    static func origin(_ url: URL?) -> String {
        guard let url else { return "" }
        return "\(url.scheme ?? "")://\(url.host ?? ""):\(url.port ?? 443)"
    }

    /// No shared cookie jar or cache: the renderer sends the selected account's
    /// cookies itself (Electron's relay uses `credentials: 'omit'` the same way),
    /// and a jar must never swap in another account's cookies.
    static func sessionConfiguration() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        // Idle time between bytes, not the length of a whole stream.
        configuration.timeoutIntervalForRequest = 30
        return configuration
    }
}

/// Re-validates each redirect like `fetchAllowed` in electron/network.mjs: the
/// next host must pass the same policy, at most five hops, and cookies or
/// authorization never follow a request to another origin.
final class RedirectPolicy {
    private let media: Bool
    private var hops: [Int: Int] = [:]
    private var refused = Set<Int>()
    private let lock = NSLock()

    init(media: Bool) { self.media = media }

    func next(for task: URLSessionTask, response: HTTPURLResponse, request: URLRequest) -> URLRequest? {
        lock.lock(); defer { lock.unlock() }
        let id = task.taskIdentifier
        let count = (hops[id] ?? 0) + 1
        hops[id] = count
        guard count <= NetworkPolicy.maxRedirects, let target = request.url,
              media ? NetworkPolicy.media(target) : NetworkPolicy.allowed(target) else {
            refused.insert(id)
            return nil
        }
        var next = request
        if NetworkPolicy.origin(target) != NetworkPolicy.origin(response.url ?? task.currentRequest?.url) {
            next.setValue(nil, forHTTPHeaderField: "Cookie")
            next.setValue(nil, forHTTPHeaderField: "Authorization")
        }
        return next
    }

    /// Whether the task ended because a redirect was refused; forgets the task.
    func finish(_ task: URLSessionTask) -> Bool {
        lock.lock(); defer { lock.unlock() }
        hops[task.taskIdentifier] = nil
        return refused.remove(task.taskIdentifier) != nil
    }
}

/// The API session (http_proxy_fetch). Completion-handler tasks still ask the
/// session delegate about redirects.
final class ApiSession: NSObject, URLSessionTaskDelegate {
    static let shared = ApiSession()
    private let redirects = RedirectPolicy(media: false)
    private(set) lazy var session = URLSession(configuration: NetworkPolicy.sessionConfiguration(), delegate: self, delegateQueue: nil)

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        let next = redirects.next(for: task, response: response, request: request)
        if next == nil { task.cancel() }
        completionHandler(next)
    }

    func refusedRedirect(_ task: URLSessionTask) -> Bool { redirects.finish(task) }
}
