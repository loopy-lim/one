import AppIntents
import SwiftUI
import WidgetKit

struct Card: Decodable {
  let title: String
  let kind: String
  let value: Double
  let unit: String
  let goal: Double
  let points: [Double]
  let period: String?
}

struct Entry: TimelineEntry {
  let date = Date()
  let card: Card?
}

struct WidgetChoice: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "카드"
  static let defaultQuery = ChoiceQuery()
  let id: String
  let title: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)") }
}

struct ChoiceQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [WidgetChoice] {
    let cards = WidgetCards.all
    return identifiers.compactMap { id in
      guard let json = cards[id], let card = try? JSONDecoder().decode(Card.self, from: Data(json.utf8)) else { return nil }
      return WidgetChoice(id: id, title: card.title)
    }
  }

  func suggestedEntities() async throws -> [WidgetChoice] {
    try await entities(for: WidgetCards.all.keys.sorted())
  }
}

struct ChooseCard: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "One 위젯 설정"
  @Parameter(title: "표시할 카드") var card: WidgetChoice?
}

struct Provider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entry {
    Entry(card: Card(title: "최근 7일 커밋", kind: "MetricStatCard", value: 24,
                     unit: "commits", goal: 0, points: [1, 3, 2, 6, 5, 3, 4], period: nil))
  }

  func current(_ configuration: ChooseCard) -> Entry {
    guard let id = configuration.card?.id ?? WidgetCards.initialID,
          let json = WidgetCards.all[id] else { return Entry(card: nil) }
    return Entry(card: try? JSONDecoder().decode(Card.self, from: Data(json.utf8)))
  }

  func snapshot(for configuration: ChooseCard, in context: Context) async -> Entry {
    context.isPreview ? placeholder(in: context) : current(configuration)
  }

  func timeline(for configuration: ChooseCard, in context: Context) async -> Timeline<Entry> {
    Timeline(entries: [current(configuration)], policy: .after(Date().addingTimeInterval(7200)))
  }
}

struct CardView: View {
  let entry: Entry
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let card = entry.card {
        Text(card.title).font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
        HStack(spacing: 4) {
          Text(card.value, format: .number.precision(.fractionLength(0...2))).font(.title.bold())
          if card.kind == "ProgressRing" {
            Text("/ \(card.goal.formatted())").font(.headline)
          }
          Text(card.unit).font(.caption)
        }.minimumScaleFactor(0.5)
        Canvas { context, size in
          let ink = Color.blue
          if card.kind == "ProgressRing" {
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            let radius = max(0, min(size.width, size.height) / 2 - 4)
            let ratio = card.goal > 0 ? min(1, max(0, card.value / card.goal)) : 0
            for progress in [1.0, ratio] {
              var path = Path()
              path.addArc(center: center, radius: radius, startAngle: .degrees(-90),
                          endAngle: .degrees(-90 + progress * 360), clockwise: false)
              context.stroke(path, with: .color(ink.opacity(progress == ratio ? 1 : 0.15)), lineWidth: 6)
            }
          } else if card.kind == "ActivityHeatmap" {
            let side = min(size.width / 14, size.height / 2)
            for (i, level) in card.points.enumerated() {
              let rect = CGRect(x: CGFloat(i % 14) * side, y: CGFloat(i / 14) * side, width: side, height: side)
              context.fill(Path(roundedRect: rect.insetBy(dx: 1, dy: 1), cornerRadius: 2),
                           with: .color(ink.opacity(0.15 + min(4, level) * 0.21)))
            }
          } else {
            let width = size.width / CGFloat(max(card.points.count, 1))
            let peak = max(1, card.points.max() ?? 1)
            for (i, point) in card.points.enumerated() {
              let height = max(2, size.height * point / peak)
              let rect = CGRect(x: CGFloat(i) * width, y: size.height - height, width: width * 0.8, height: height)
              context.fill(Path(roundedRect: rect, cornerRadius: 2), with: .color(ink))
            }
          }
        }
        if let period = card.period { Text(period).font(.caption2).foregroundStyle(.secondary) }
      } else {
        Text("One").font(.headline)
        Text("One에서 위젯 선택").font(.caption)
      }
    }.lineLimit(1).privacySensitive().containerBackground(.background, for: .widget)
  }
}

@main
struct OneWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "OneWidget", intent: ChooseCard.self, provider: Provider()) { CardView(entry: $0) }
      .configurationDisplayName("One")
      .description("One에서 선택한 지표를 표시합니다.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}
