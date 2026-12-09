import type { HydratedArtifact, SemanticPrimitiveId } from "@one/core-client/contract";
import { resolveQuery } from "./bindings";

export type CardTier = "compact" | "narrow" | "wide";

export const WIDE_CARD_WIDTH = 380;
export const WIDE_BAR_GROUPS = 4;
const CHILD_COLUMN_WIDTH = 276;

export function cardTier(width: number, compact = false): CardTier {
  if (compact) return "compact";
  return width >= WIDE_CARD_WIDTH ? "wide" : "narrow";
}

export function boardSpan(item: HydratedArtifact) {
  const { view } = item.artifact;
  if (view.children.length > 0) return "full";
  const groups =
    view.component === "PeriodComparisonBar"
      ? (resolveQuery(view, item)?.groupedSeries.length ?? 0)
      : 0;
  return groups >= WIDE_BAR_GROUPS ? "full" : "half";
}

export function boardSpans(items: readonly HydratedArtifact[]) {
  const spans = items.map(boardSpan);
  let column = 0;
  items.forEach((_, index) => {
    if (spans[index] === "full") {
      if (column === 1) spans[index - 1] = "full";
      column = 0;
      return;
    }
    column += 1;
    if (column === 2) column = 0;
  });
  if (column === 1) spans[spans.length - 1] = "full";
  return spans;
}

export function boardColumns(width: number) {
  return width >= 640 ? 2 : 1;
}

export function boardCellClass(span: "half" | "full", columns: number) {
  return span === "full" || columns < 2 ? "w-full p-2" : "w-1/2 p-2";
}

export function compositeColumns(count: number, width: number) {
  return Math.max(1, Math.min(count, Math.trunc((width + 16) / 276)));
}

export function heatmapLayout(tier: CardTier, weeks: number, width: number) {
  if (tier === "compact") return { pitch: 10, sideBySide: false };
  const pitch = Math.min(
    tier === "wide" ? 22 : 15,
    Math.max(15, Math.trunc((width - 186) / Math.max(1, weeks))),
  );
  const sideBySide = width > 0 && 22 + pitch * weeks + 164 <= width;
  return { pitch, sideBySide };
}

export function scatterSize(tier: CardTier, width: number) {
  if (tier !== "wide" || width <= 0) return { width: 244, height: 132 };
  const wide = Math.min(480, Math.max(244, Math.round(width)));
  return { width: wide, height: Math.round(Math.min(200, Math.max(132, wide * 0.54))) };
}

export function barChartWidth(groups: number, width: number) {
  const fit = 56 + Math.max(1, groups) * 94;
  return width > 0 ? Math.min(width, fit) : fit;
}

const primitiveNames: Record<SemanticPrimitiveId, string> = {
  MetricStatCard: "숫자 카드",
  ProgressRing: "목표 링",
  TrendAgainstBaseline: "추이 차트",
  PeriodComparisonBar: "비교 막대",
  ActivityHeatmap: "활동 달력",
  CorrelationScatter: "상관 산점도",
  ActionAlertBanner: "이상 알림",
};

export function primitiveLabel(component: string) {
  return Object.hasOwn(primitiveNames, component)
    ? primitiveNames[component as SemanticPrimitiveId]
    : component;
}
