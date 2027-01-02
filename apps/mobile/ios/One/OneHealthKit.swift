import Foundation
import HealthKit
import React

@objc(OneHealthKit)
final class OneHealthKit: NSObject {
  private let store = HKHealthStore()
  private let calendar = Calendar.current
  private let dayFormatter: DateFormatter = {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone.current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter
  }()

  private var stepType: HKQuantityType? {
    HKObjectType.quantityType(forIdentifier: .stepCount)
  }

  private var sleepType: HKCategoryType? {
    HKObjectType.categoryType(forIdentifier: .sleepAnalysis)
  }

  private var readTypes: Set<HKObjectType> {
    var types = Set<HKObjectType>()
    if let stepType { types.insert(stepType) }
    if let sleepType { types.insert(sleepType) }
    return types
  }

  @objc func getStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(HKHealthStore.isHealthDataAvailable() ? "available" : "unavailable")
  }

  @objc func hasAccess(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard HKHealthStore.isHealthDataAvailable() else {
      resolve(false)
      return
    }
    store.getRequestStatusForAuthorization(toShare: [], read: readTypes) { status, _ in
      resolve(status == .unnecessary)
    }
  }

  @objc func requestAccess(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard HKHealthStore.isHealthDataAvailable() else {
      resolve(false)
      return
    }
    store.requestAuthorization(toShare: [], read: readTypes) { success, error in
      if let error {
        reject("healthkit", "HealthKit 권한을 요청할 수 없습니다.", error)
      } else {
        resolve(success)
      }
    }
  }

  @objc func readDaily(
    _ today: String,
    days: NSNumber,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard HKHealthStore.isHealthDataAvailable(), let stepType, let sleepType else {
      reject("healthkit", "이 기기에서는 HealthKit을 쓸 수 없습니다.", nil)
      return
    }
    let count = max(1, min(90, days.intValue))
    let endDay = calendar.startOfDay(for: Date())
    guard let startDay = calendar.date(byAdding: .day, value: -(count - 1), to: endDay),
          let endDate = calendar.date(byAdding: .day, value: 1, to: endDay) else {
      reject("healthkit", "조회 기간을 계산할 수 없습니다.", nil)
      return
    }
    let group = DispatchGroup()
    let lock = NSLock()
    var stepsByDay: [String: Double] = [:]
    var sleepByDay: [String: Double] = [:]
    var failure: Error?

    group.enter()
    let stepPredicate = HKQuery.predicateForSamples(
      withStart: startDay,
      end: endDate,
      options: .strictStartDate
    )
    let stepQuery = HKStatisticsCollectionQuery(
      quantityType: stepType,
      quantitySamplePredicate: stepPredicate,
      options: .cumulativeSum,
      anchorDate: startDay,
      intervalComponents: DateComponents(day: 1)
    )
    stepQuery.initialResultsHandler = { _, collection, error in
      defer { group.leave() }
      lock.lock()
      defer { lock.unlock() }
      if let error {
        failure = error
        return
      }
      collection?.enumerateStatistics(from: startDay, to: endDate) { statistics, _ in
        let day = self.dayFormatter.string(from: statistics.startDate)
        let value = statistics.sumQuantity()?.doubleValue(for: .count()) ?? 0
        if value > 0 { stepsByDay[day] = value }
      }
    }
    store.execute(stepQuery)

    group.enter()
    let sleepPredicate = HKQuery.predicateForSamples(
      withStart: startDay,
      end: endDate,
      options: []
    )
    let sleepQuery = HKSampleQuery(
      sampleType: sleepType,
      predicate: sleepPredicate,
      limit: HKObjectQueryNoLimit,
      sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: true)]
    ) { _, samples, error in
      defer { group.leave() }
      lock.lock()
      defer { lock.unlock() }
      if let error {
        failure = error
        return
      }
      for case let sample as HKCategorySample in samples ?? [] {
        if sample.value == HKCategoryValueSleepAnalysis.inBed.rawValue { continue }
        let day = self.dayFormatter.string(from: sample.endDate)
        let hours = max(0, sample.endDate.timeIntervalSince(sample.startDate)) / 3600
        sleepByDay[day, default: 0] += hours
      }
    }
    store.execute(sleepQuery)

    group.notify(queue: .global(qos: .userInitiated)) {
      lock.lock()
      let failureSnapshot = failure
      let stepsSnapshot = stepsByDay
      let sleepSnapshot = sleepByDay
      lock.unlock()
      if let failureSnapshot {
        reject("healthkit", "HealthKit 기록을 읽을 수 없습니다.", failureSnapshot)
        return
      }
      var records: [[String: Any]] = []
      for offset in 0..<count {
        guard let day = self.calendar.date(byAdding: .day, value: offset, to: startDay) else { continue }
        let key = self.dayFormatter.string(from: day)
        var row: [String: Any] = ["day": key, "steps": stepsSnapshot[key] ?? 0]
        if let hours = sleepSnapshot[key] {
          row["sleepHours"] = hours
        } else {
          row["sleepHours"] = NSNull()
        }
        records.append(row)
      }
      resolve(records)
    }
    _ = today
  }
}
