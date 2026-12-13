import Foundation
import Security

/// The YouTube session and Last.fm secrets, kept where desktop Cherry keeps
/// them: the OS keychain, never the settings file.
enum Keychain {
    private static let service = "tools.inane.cherry.ios"

    struct Failure: LocalizedError {
        let status: OSStatus
        var errorDescription: String? { "Keychain error \(status)" }
    }

    private static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: name]
    }

    static func read(_ name: String) throws -> String? {
        var request = query(name)
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw Failure(status: status) }
        return String(data: data, encoding: .utf8)
    }

    /// `nil` or an empty value deletes the entry.
    static func write(_ name: String, _ value: String?) throws {
        let deleted = SecItemDelete(query(name) as CFDictionary)
        guard deleted == errSecSuccess || deleted == errSecItemNotFound else { throw Failure(status: deleted) }
        guard let value, !value.isEmpty else { return }
        var item = query(name)
        item[kSecValueData as String] = Data(value.utf8)
        // Readable while locked once unlocked after boot: playback that runs on
        // into the lock screen may still need to sign the next request.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw Failure(status: status) }
    }
}
