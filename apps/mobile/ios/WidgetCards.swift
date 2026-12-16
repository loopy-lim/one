import Foundation

enum WidgetCards {
  static let group = "group.kr.ll3.one.widget"
  static let defaults = UserDefaults(suiteName: group)

  static var all: [String: String] {
    if let cards = defaults?.dictionary(forKey: "cards") as? [String: String] { return cards }
    guard let id = defaults?.string(forKey: "id"), let card = defaults?.string(forKey: "card") else { return [:] }
    return [id: card]
  }

  static var initialID: String? {
    let cards = all
    if let id = defaults?.string(forKey: "id"), cards[id] != nil { return id }
    return cards.keys.sorted().first
  }

  static func save(_ id: String, card: String) {
    var cards = all
    if card.isEmpty { cards.removeValue(forKey: id) } else { cards[id] = card }
    defaults?.set(cards, forKey: "cards")
    defaults?.set(initialID, forKey: "id")
    defaults?.removeObject(forKey: "card")
  }
}
