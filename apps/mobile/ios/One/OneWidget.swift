import BackgroundTasks
import React
import React_RCTAppDelegate
import UIKit
import WidgetKit

private let group = "group.kr.ll3.one.widget"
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
    guard UserDefaults(suiteName: group)?.string(forKey: "id") != nil else { return }
    BGTaskScheduler.shared.getPendingTaskRequests { requests in
      if !requests.contains(where: { $0.identifier == taskID }) {
        DispatchQueue.main.async { schedule() }
      }
    }
  }

  static func schedule() {
    guard UserDefaults(suiteName: group)?.string(forKey: "id") != nil else {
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
  private let defaults = UserDefaults(suiteName: group)

  @objc func selected(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(defaults?.string(forKey: "id") ?? "")
  }

  private func save(_ id: String, card: String) {
    if card.isEmpty {
      defaults?.removeObject(forKey: "id")
      defaults?.removeObject(forKey: "card")
    } else {
      defaults?.set(id, forKey: "id")
      defaults?.set(card, forKey: "card")
    }
    WidgetCenter.shared.reloadTimelines(ofKind: "OneWidget")
  }

  @objc func select(_ id: String, card: String, resolver resolve: RCTPromiseResolveBlock,
                    rejecter reject: RCTPromiseRejectBlock) {
    guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil else {
      reject("NO_GROUP", "위젯 공유 저장소를 열 수 없습니다.", nil)
      return
    }
    save(id, card: card)
    DispatchQueue.main.async { WidgetSchedule.schedule() }
    resolve(id.isEmpty ? "홈 화면 표시를 중지했습니다." : "홈 화면을 길게 눌러 편집 → 위젯 추가에서 One을 선택하세요.")
  }

  @objc func publish(_ id: String, card: String, resolver resolve: RCTPromiseResolveBlock,
                     rejecter reject: RCTPromiseRejectBlock) {
    if defaults?.string(forKey: "id") == id && defaults?.string(forKey: "card") != card {
      save(id, card: card)
      if card.isEmpty { DispatchQueue.main.async { WidgetSchedule.schedule() } }
    }
    resolve(nil)
  }

  @objc func finish(_ success: Bool) {
    DispatchQueue.main.async { WidgetSchedule.finish(success) }
  }
}
