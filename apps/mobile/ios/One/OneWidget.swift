import BackgroundTasks
import React
import React_RCTAppDelegate
import UIKit
import WidgetKit

private let taskID = "kr.ll3.one.refresh"

@MainActor
enum WidgetSchedule {
  static var task: BGTask?
  static var surface: UIView?

  static func register(factory: RCTReactNativeFactory) {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: taskID, using: .main) { request in
      MainActor.assumeIsolated {
        task = request
        request.expirationHandler = { DispatchQueue.main.async { finish(false) } }
        WidgetCenter.shared.getCurrentConfigurations { result in
          DispatchQueue.main.async {
            guard task === request else { return }
            guard let widgets = try? result.get() else {
              schedule()
              finish(false)
              return
            }
            guard widgets.contains(where: { $0.kind == "OneWidget" }) else {
              BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: taskID)
              finish(true)
              return
            }
            schedule()
            surface = factory.rootViewFactory.view(withModuleName: "OneRefresh")
          }
        }
      }
    }
  }

  static func resume() {
    guard !WidgetCards.all.isEmpty else { return }
    BGTaskScheduler.shared.getPendingTaskRequests { requests in
      if !requests.contains(where: { $0.identifier == taskID }) {
        DispatchQueue.main.async { schedule() }
      }
    }
  }

  static func schedule() {
    guard !WidgetCards.all.isEmpty else {
      BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: taskID)
      return
    }
    let request = BGAppRefreshTaskRequest(identifier: taskID)
    request.earliestBeginDate = Date().addingTimeInterval(7200)
    try? BGTaskScheduler.shared.submit(request)
  }

  static func finish(_ success: Bool) {
    task?.setTaskCompleted(success: success)
    task = nil
    surface = nil
  }
}

@objc(OneWidget)
final class OneWidget: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc func selected(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(Array(WidgetCards.all.keys))
  }

  private func save(_ id: String, card: String) {
    if card.isEmpty { WidgetCards.defaults?.removeObject(forKey: "stale.\(id)") }
    WidgetCards.save(id, card: card)
    WidgetCenter.shared.reloadTimelines(ofKind: "OneWidget")
  }

  @objc func select(_ id: String, card: String, resolver resolve: RCTPromiseResolveBlock,
                    rejecter reject: RCTPromiseRejectBlock) {
    guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: WidgetCards.group) != nil else {
      reject("NO_GROUP", "위젯 공유 저장소를 열 수 없습니다.", nil)
      return
    }
    save(id, card: card)
    DispatchQueue.main.async { WidgetSchedule.schedule() }
    resolve(card.isEmpty ? "이 카드의 표시를 중지했습니다." : "One 위젯을 추가한 뒤 길게 눌러 위젯 편집에서 카드를 선택하세요.")
  }

  @objc func publish(_ id: String, card: String, resolver resolve: RCTPromiseResolveBlock,
                     rejecter reject: RCTPromiseRejectBlock) {
    if let previous = WidgetCards.all[id], previous != card {
      save(id, card: card)
      if card.isEmpty { DispatchQueue.main.async { WidgetSchedule.schedule() } }
    }
    resolve(nil)
  }

  @objc func setStale(_ id: String, stale: Bool, resolver resolve: RCTPromiseResolveBlock,
                      rejecter reject: RCTPromiseRejectBlock) {
    let key = "stale.\(id)"
    if let store = WidgetCards.defaults, WidgetCards.all[id] != nil, store.bool(forKey: key) != stale {
      store.set(stale, forKey: key)
      WidgetCenter.shared.reloadTimelines(ofKind: "OneWidget")
    }
    resolve(nil)
  }

  @objc func finish(_ success: Bool) {
    DispatchQueue.main.async { WidgetSchedule.finish(success) }
  }
}
