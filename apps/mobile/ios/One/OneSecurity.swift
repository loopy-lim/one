import AuthenticationServices
import UIKit
import CryptoKit
import Foundation
import React
import Security

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

@objc(OneSecurity)
final class OneSecurity: NSObject, ASWebAuthenticationPresentationContextProviding {
  private var login: ASWebAuthenticationSession?
  private var anchor: UIWindow?
  private var attempt: UUID?

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    anchor ?? ASPresentationAnchor()
  }

  @objc func copyRegistration(_ value: String, resolver: @escaping RCTPromiseResolveBlock, rejecter: RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      UIPasteboard.general.setItems([["public.utf8-plain-text": value]], options: [
        .localOnly: true, .expirationDate: Date().addingTimeInterval(300)
      ])
      resolver(nil)
    }
  }

  @objc func pkce(_ resolve: RCTPromiseResolveBlock, rejecter: RCTPromiseRejectBlock) {
    func encode(_ data: Data) -> String {
      data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    func random() -> String { SymmetricKey(size: .bits256).withUnsafeBytes { encode(Data($0)) } }
    let verifier = random()
    resolve(["state": random(), "verifier": verifier, "challenge": encode(Data(SHA256.hash(data: Data(verifier.utf8))))])
  }

  @objc func browserLogin(_ address: String, resolver: @escaping RCTPromiseResolveBlock, rejecter: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard self.login == nil, let url = URL(string: address), url.scheme == "https",
            let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap({ $0.windows }).first(where: { $0.isKeyWindow }) else {
        rejecter("oauth", "로그인 창을 열 수 없습니다.", nil); return
      }
      self.anchor = window
      let attempt = UUID()
      self.attempt = attempt
      let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "kr.ll3.one") { callback, _ in
        guard self.attempt == attempt else { return }
        self.attempt = nil
        self.login = nil
        self.anchor = nil
        if let callback = callback { resolver(callback.absoluteString) }
        else { rejecter("oauth", "로그인을 취소했습니다.", nil) }
      }
      self.login = session
      session.presentationContextProvider = self
      if !session.start() {
        self.attempt = nil
        self.login = nil
        self.anchor = nil
        rejecter("oauth", "로그인 창을 열 수 없습니다.", nil)
      }
    }
  }

  @objc func cancelLogin() {
    DispatchQueue.main.async {
      self.attempt = nil
      self.login?.cancel()
      self.login = nil
      self.anchor = nil
    }
  }
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc func getClientId(_ key: String, resolver: RCTPromiseResolveBlock, rejecter: RCTPromiseRejectBlock) {
    resolver(UserDefaults.standard.string(forKey: "one.oauth." + key))
  }

  @objc func putClientId(_ key: String, value: String, resolver: RCTPromiseResolveBlock, rejecter: RCTPromiseRejectBlock) {
    UserDefaults.standard.set(value, forKey: "one.oauth." + key)
    resolver(nil)
  }

  @objc func getJson(_ address: String, headers: [String: String], form: String, resolver: @escaping RCTPromiseResolveBlock, rejecter: @escaping RCTPromiseRejectBlock) {
    Task {
      do {
        guard let url = URL(string: address), url.scheme == "https" else { throw URLError(.badURL) }
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForResource = 15
        let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        request.allHTTPHeaderFields = headers
        if !form.isEmpty {
          request.httpMethod = "POST"
          request.httpBody = Data(form.utf8)
        }
        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) || (headers["content-type"] == "application/x-www-form-urlencoded" && http.statusCode == 400) else { throw URLError(.badServerResponse) }
        var data = Data()
        for try await byte in bytes {
          guard data.count < 1_048_576 else { throw URLError(.dataLengthExceedsMaximum) }
          data.append(byte)
        }
        resolver(String(data: data, encoding: .utf8))
      } catch { rejecter("api", "API 조회에 실패했습니다.", nil) }
    }
  }

  private func key(create: Bool) throws -> SymmetricKey {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "kr.ll3.one.credentials",
      kSecAttrAccount as String: "v1"
    ]
    var lookup = query
    lookup[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(lookup as CFDictionary, &result)
    if status == errSecSuccess, let data = result as? Data, data.count == 32 {
      return SymmetricKey(data: data)
    }
    guard status == errSecItemNotFound, create else { throw CocoaError(.fileReadNoPermission) }
    let key = SymmetricKey(size: .bits256)
    var item = query
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    item[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
    let added = SecItemAdd(item as CFDictionary, nil)
    if added == errSecDuplicateItem { return try self.key(create: false) }
    guard added == errSecSuccess else { throw CocoaError(.fileWriteNoPermission) }
    return key
  }

  @objc func seal(_ scope: String, value: String, resolver: RCTPromiseResolveBlock, rejecter: RCTPromiseRejectBlock) {
    do {
      let box = try AES.GCM.seal(Data(value.utf8), using: key(create: true), authenticating: Data(scope.utf8))
      resolver(box.combined?.base64EncodedString())
    } catch { rejecter("vault", "이 기기에 인증을 저장할 수 없습니다.", nil) }
  }

  @objc func open(_ scope: String, value: String, resolver: RCTPromiseResolveBlock, rejecter: RCTPromiseRejectBlock) {
    do {
      guard let data = Data(base64Encoded: value) else { throw CocoaError(.fileReadCorruptFile) }
      let box = try AES.GCM.SealedBox(combined: data)
      let plain = try AES.GCM.open(box, using: key(create: false), authenticating: Data(scope.utf8))
      resolver(String(data: plain, encoding: .utf8))
    } catch { rejecter("vault", "저장된 인증을 열 수 없습니다.", nil) }
  }
}
