import AppIntents
import SwiftUI
import UIKit
import WidgetKit

struct Card: Decodable {
  let title: String
  let kind: String
  let value: Double
  let unit: String
  let goal: Double
  let points: [Double]
  let period: String?
  var canvas: Design? = nil
  var layout: [[Block]]? = nil
  var delta: Double? = nil
  var change: String? = nil
  var metrics: [Reading]? = nil

  struct Reading: Decodable {
    let label, amount, unit: String
  }

  struct Block: Decodable {
    let kind: String
    let weight: Int
    let text: String?
  }
}

private enum IconPath {
  static func tokenize(_ data: String) -> [String] {
    var tokens: [String] = []
    var current = ""
    for ch in data {
      if ch == " " || ch == "," {
        if !current.isEmpty { tokens.append(current); current = "" }
      } else if ch.isLetter {
        if !current.isEmpty { tokens.append(current); current = "" }
        tokens.append(String(ch))
      } else {
        current.append(ch)
      }
    }
    if !current.isEmpty { tokens.append(current) }
    return tokens
  }

  static func path(_ data: String, in rect: CGRect) -> Path? {
    let tokens = tokenize(data)
    guard !tokens.isEmpty else { return nil }
    var path = Path()
    let sx = rect.width / 24
    let sy = rect.height / 24
    var index = 0
    var command: Character?
    func number() -> CGFloat? {
      guard index < tokens.count, let value = Double(tokens[index]) else { return nil }
      index += 1
      return CGFloat(value)
    }
    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: rect.minX + x * sx, y: rect.minY + y * sy)
    }
    while index < tokens.count {
      if tokens[index].count == 1, let char = tokens[index].first, "MLCQZ".contains(char) {
        command = char
        index += 1
      }
      guard let active = command else { return nil }
      if active == "Z" {
        path.closeSubpath()
        command = nil
        continue
      }
      switch active {
      case "M":
        guard let x = number(), let y = number() else { return nil }
        path.move(to: point(x, y))
        command = "L"
      case "L":
        guard let x = number(), let y = number() else { return nil }
        path.addLine(to: point(x, y))
      case "Q":
        guard let cx = number(), let cy = number(), let x = number(), let y = number() else { return nil }
        path.addQuadCurve(to: point(x, y), control: point(cx, cy))
      case "C":
        guard let c1x = number(), let c1y = number(), let c2x = number(), let c2y = number(),
              let x = number(), let y = number() else { return nil }
        path.addCurve(to: point(x, y), control1: point(c1x, c1y), control2: point(c2x, c2y))
      default:
        return nil
      }
    }
    return path
  }
}

struct Design: Decodable, View {
  let background: String
  let layers: [Layer]
  struct Layer: Decodable {
    let kind, color: String
    let x, y, w, h: CGFloat
    let text: String?
    let size, radius, fraction: CGFloat?
    let bold: Bool?
    let points: [CGFloat]?
    let icon: String?
    let path: String?
  }

  static func ink(_ hex: String) -> Color {
    let rgb = Int(hex.dropFirst(), radix: 16) ?? 0
    return Color(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
  }

  var body: some View {
    Canvas { context, size in
      context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Self.ink(background)))
      let scale = min(size.width / 360, size.height / 200)
      context.translateBy(x: (size.width - 360 * scale) / 2, y: (size.height - 200 * scale) / 2)
      context.scaleBy(x: scale, y: scale)
      for l in layers {
        var ctx = context
        let rect = CGRect(x: l.x, y: l.y, width: l.w, height: l.h)
        let color = Self.ink(l.color)
        ctx.clip(to: Path(rect))
        switch l.kind {
        case "rect": ctx.fill(Path(roundedRect: rect, cornerRadius: l.radius ?? 0), with: .color(color))
        case "image":
          if let data = l.path, let icon = IconPath.path(data, in: rect) {
            ctx.stroke(icon, with: .color(color), style: StrokeStyle(lineWidth: max(1.2, min(l.w, l.h) * 0.075), lineCap: .butt, lineJoin: .miter))
          } else {
            let side = min(l.w, l.h) * 0.36
            ctx.fill(Path(ellipseIn: CGRect(x: rect.midX - side / 2, y: rect.midY - side / 2, width: side, height: side)), with: .color(color))
          }
        case "ring":
          let radius = min(l.w, l.h) * 0.45
          for (value, alpha) in [(1.0, 0.2), (Double(l.fraction ?? 0), 1.0)] {
            var path = Path()
            path.addArc(center: CGPoint(x: rect.midX, y: rect.midY), radius: radius, startAngle: .degrees(-90), endAngle: .degrees(value * 360 - 90), clockwise: false)
            ctx.stroke(path, with: .color(color.opacity(alpha)), lineWidth: radius * 0.18)
          }
        case "line", "bars":
          let points = l.points ?? []
          var path = Path()
          for (i, v) in points.enumerated() {
            if l.kind == "bars" {
              let step = l.w / CGFloat(points.count)
              let bar = CGRect(x: l.x + CGFloat(i) * step, y: l.y + l.h * (1-v), width: step * 0.72, height: l.h * v)
              ctx.fill(Path(roundedRect: bar, cornerRadius: 3), with: .color(color))
            } else if points.count == 1 {
              ctx.fill(Path(ellipseIn: CGRect(x: rect.midX-3, y: rect.midY-3, width: 6, height: 6)), with: .color(color))
            } else {
              let p = CGPoint(x: l.x + 2 + CGFloat(i) * (l.w-4) / CGFloat(points.count-1), y: l.y + 2 + (1-v) * (l.h-4))
              if i == 0 { path.move(to: p) } else { path.addLine(to: p) }
            }
          }
          ctx.stroke(path, with: .color(color), lineWidth: 2.6)
        default:
          let label = Text(l.text ?? "").font(.system(size: l.size ?? 12, weight: l.bold == true ? .bold : .medium)).foregroundColor(color)
          let centered = l.kind == "delta"
          ctx.draw(label, at: CGPoint(x: centered ? rect.midX : rect.minX, y: rect.midY), anchor: centered ? .center : .leading)
        }
      }
    }
  }
}

struct Entry: TimelineEntry {
  let date = Date()
  let card: Card?
  var url: URL? = nil
  var stale = false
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
                     unit: "커밋", goal: 0, points: [1, 3, 2, 6, 5, 3, 4], period: nil))
  }

  func current(_ configuration: ChooseCard) -> Entry {
    guard let id = configuration.card?.id ?? WidgetCards.initialID,
          let json = WidgetCards.all[id] else { return Entry(card: nil) }
    let url = URL(string: "kr.ll3.one://widget")?.appendingPathComponent(id)
    return Entry(card: try? JSONDecoder().decode(Card.self, from: Data(json.utf8)), url: url,
                 stale: WidgetCards.defaults?.bool(forKey: "stale.\(id)") ?? false)
  }

  func snapshot(for configuration: ChooseCard, in context: Context) async -> Entry {
    context.isPreview ? placeholder(in: context) : current(configuration)
  }

  func timeline(for configuration: ChooseCard, in context: Context) async -> Timeline<Entry> {
    Timeline(entries: [current(configuration)], policy: .after(Date().addingTimeInterval(900)))
  }
}

struct CardView: View {
  let entry: Entry
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let card = entry.card {
        if entry.stale && card.canvas == nil { Text("갱신 실패 · 이전 값").font(.caption2.bold()).minimumScaleFactor(0.75) }
        if let metrics = card.metrics, !metrics.isEmpty {
          GeometryReader { bounds in
            let wide = bounds.size.width > bounds.size.height * 1.6
            let columns = metrics.count == 4 ? 2 : (wide ? metrics.count : 1)
            let rows = (metrics.count + columns - 1) / columns
            let height = bounds.size.height / CGFloat(rows)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: columns), spacing: 0) {
              ForEach(metrics.indices, id: \.self) { index in
                let cell = metrics[index]
                VStack(spacing: 2) {
                  Text(cell.amount + (cell.unit == "%" ? "%" : " " + cell.unit))
                    .font(.system(size: min(40, height * 0.45), weight: .bold))
                  Text(cell.label).font(.caption).foregroundStyle(.secondary)
                }.minimumScaleFactor(0.45).frame(maxWidth: .infinity).frame(height: height)
              }
            }
          }
          if let period = card.period { Text(period).font(.caption2).foregroundStyle(.secondary).frame(maxWidth: .infinity) }
        } else if let design = card.canvas {
          GeometryReader { bounds in
            ZStack(alignment: .top) {
              design.frame(width: bounds.size.width, height: bounds.size.height)
              if entry.stale || !design.layers.contains(where: { $0.text == card.title }) {
                Text(entry.stale ? "갱신 실패 · 이전 값" : card.title)
                  .font(.caption2.weight(.medium))
                  .lineLimit(1)
                  .minimumScaleFactor(0.75)
                  .padding(.horizontal, 8)
                  .padding(.vertical, 4)
                  .background(Color.black.opacity(0.55), in: Capsule())
                  .foregroundStyle(.white)
                  .padding(.top, 8)
                  .accessibilityHidden(true)
              }
            }
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(Text(card.title))
          .accessibilityValue(Text(reading(card)))
        } else if let rows = card.layout {
          ForEach(rows.indices, id: \.self) { index in
            let row = rows[index]
            GeometryReader { bounds in
              let total = CGFloat(max(1, row.reduce(0) { $0 + $1.weight }))
              let available = max(0, bounds.size.width - CGFloat(row.count - 1) * 4)
              HStack(spacing: 4) {
                ForEach(row.indices, id: \.self) { column in
                  let block = row[column]
                  Group {
                    switch block.kind {
                    case "value": value(card, size: min(bounds.size.height * 0.64, available * CGFloat(block.weight) / total * 0.34))
                    case "chart": graphic(card)
                    case "delta": Text(card.change ?? "\((card.delta ?? 0).formatted())%")
                    case "date": Text(card.period ?? "")
                    default: Text(block.text ?? "")
                    }
                  }.font(.caption).minimumScaleFactor(0.5)
                    .frame(width: available * CGFloat(block.weight) / total, height: bounds.size.height)
                }
              }
            }
          }
          caption(card)
        } else {
          GeometryReader { bounds in
            let size = min(bounds.size.width * 0.28, bounds.size.height * 0.32)
            VStack(spacing: 4) {
              value(card, size: size)
              caption(card)
              graphic(card)
              if let period = card.period { Text(period).font(.caption2).foregroundStyle(.secondary) }
            }.frame(width: bounds.size.width, height: bounds.size.height)
          }
        }
      } else {
        Text("One").font(.headline)
        Text("One에서 위젯 선택").font(.caption)
      }
    }.lineLimit(1).privacySensitive().widgetURL(entry.url).containerBackground(for: .widget) {
      if let design = entry.card?.canvas { Design.ink(design.background) }
      else { Color(uiColor: .systemBackground) }
    }
  }

  private func caption(_ card: Card) -> some View {
    Text(card.title).font(.caption.weight(.medium)).foregroundStyle(.secondary)
      .minimumScaleFactor(0.7).frame(maxWidth: .infinity)
  }

  private func reading(_ card: Card) -> String {
    let amount = card.value.formatted(.number.precision(.fractionLength(card.unit == "USD" ? 2...2 : 0...2)))
    let unit = card.unit == "%" ? "%" : " " + card.unit
    let goal = card.kind == "ProgressRing" && card.goal > 0 ? "목표 \(card.goal.formatted())\(unit)" : nil
    return [amount + unit, goal, card.period].compactMap { $0 }.joined(separator: ", ")
  }

  private func value(_ card: Card, size: CGFloat) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 4) {
      Text(card.value.formatted(.number.precision(.fractionLength(card.unit == "USD" ? 2...2 : 0...2))) + (card.unit == "%" ? "%" : ""))
        .font(.system(size: size, weight: .bold))
      if card.kind == "ProgressRing" && card.unit != "%" {
        Text("/ \(card.goal.formatted())").font(.system(size: size * 0.55, weight: .medium))
      }
      if card.unit != "%" { Text(card.unit).font(.system(size: size * 0.45)) }
    }.minimumScaleFactor(0.45)
  }

  private func graphic(_ card: Card) -> some View {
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
