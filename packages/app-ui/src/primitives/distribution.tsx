import { amount, measurement, unitLabel } from "@one/core-client/metricDisplay";
import { Badge } from "@unikit-bridge/ui";
import { ChartCircle, ChartLine, ChartRect, ChartSurface } from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { heatmapLayout, scatterSize } from "../renderer/layout";
import { number, type VisualProps } from "./metric";
import { useChartPalette } from "./palette";

const dayMs = 86_400_000;
const dateOf = (day: number) => new Date(day * dayMs).toISOString().slice(0, 10);
const weekdaySlots = ["월", "", "수", "", "금", "", ""] as const;

export function ActivityHeatmap({ query, tier, width }: VisualProps) {
  const palette = useChartPalette();
  const records = query.dailyCounts
    .map((d) => ({ ...d, day: Math.floor(Date.parse(d.date) / dayMs) }))
    .filter((d) => Number.isFinite(d.day))
    .sort((a, b) => a.day - b.day);
  const last = records.at(-1)?.day;
  if (last == null)
    return <Text className="text-sm text-muted-foreground">아직 일별 기록이 없습니다.</Text>;
  const weekOf = (day: number) => Math.floor((day + 3) / 7);
  const firstWeek = Math.max(weekOf(records[0]!.day), weekOf(last) - (tier === "compact" ? 7 : 11));
  const visible = records.filter((d) => weekOf(d.day) >= firstWeek);
  const weeks = weekOf(last) - firstWeek + 1;
  const { pitch, sideBySide } = heatmapLayout(tier, weeks, width);
  const total = query.currentValue;
  const range = `${dateOf(records[0]!.day)} – ${dateOf(last)}`;
  const visibleRange = visible.length < records.length ? ` · 달력은 최근 ${weeks}주` : "";
  const caption = `${range} · ${measurement(total, query.unit)}${visibleRange}`;
  const calendar = (
    <View className="flex-row items-center gap-2">
      <View style={{ height: pitch * 7 }}>
        {weekdaySlots.map((label, row) => (
          <View key={row} className="justify-center" style={{ height: pitch }}>
            {label ? (
              <Text className="text-xs leading-none text-muted-foreground">{label}</Text>
            ) : null}
          </View>
        ))}
      </View>
      <ChartSurface width={pitch * weeks} height={pitch * 7} accessibilityLabel={caption}>
        {visible.map((d) => {
          const level = Math.min(4, Math.max(0, Math.trunc(d.level)));
          return (
            <ChartRect
              key={d.date}
              x={(weekOf(d.day) - firstWeek) * pitch}
              y={((((d.day + 3) % 7) + 7) % 7) * pitch}
              width={pitch - 2}
              height={pitch - 2}
              rx={3}
              fill={d.count === 0 ? palette.muted : palette.heatmapLevels[level]}
            />
          );
        })}
      </ChartSurface>
    </View>
  );
  if (sideBySide)
    return (
      <View className="flex-row items-center gap-6">
        <View className="flex-1 gap-1">
          <View className="flex-row flex-wrap items-baseline gap-1.5">
            <Text className="text-4xl font-bold tracking-tight text-foreground">
              {amount(total, query.unit)}
              {query.unit === "%" ? "%" : ""}
            </Text>
            {query.unit !== "%" && (
              <Text className="text-sm text-muted-foreground">{unitLabel(query.unit)}</Text>
            )}
          </View>
          <Text className="text-xs text-muted-foreground">
            {range}
            {visibleRange}
          </Text>
        </View>
        {calendar}
      </View>
    );
  return (
    <View className="gap-2">
      {calendar}
      <Text className="text-xs text-muted-foreground">{caption}</Text>
    </View>
  );
}

export function CorrelationScatter({ query, tier, width }: VisualProps) {
  const palette = useChartPalette();
  const points = query.pairedSeries.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!points.length)
    return (
      <Text className="text-sm text-muted-foreground">
        같은 날짜에 기록된 두 지표가 필요합니다.
      </Text>
    );
  const [minX, maxX, minY, maxY] = points.reduce(
    ([lx, hx, ly, hy], p) =>
      [Math.min(lx, p.x), Math.max(hx, p.x), Math.min(ly, p.y), Math.max(hy, p.y)] as const,
    [Infinity, -Infinity, Infinity, -Infinity] as readonly [number, number, number, number],
  );
  const ratio = (v: number, low: number, high: number) =>
    high === low ? 0.5 : (v - low) / (high - low);
  const size = scatterSize(tier, width);
  const plotWidth = size.width - 32;
  const baseY = size.height - 16;
  const plotHeight = size.height - 28;
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Badge variant="outline">{`상관계수 · ${query.pearsonR?.toFixed(2) ?? "계산 불가"}`}</Badge>
        <Text className="text-xs text-muted-foreground">{`Y ${number(minY)}–${number(maxY)} · X ${number(minX)}–${number(maxX)}`}</Text>
      </View>
      <ChartSurface
        width={size.width}
        height={size.height}
        accessibilityLabel={`${points.length}개 관측쌍. ${query.summary}`}
      >
        {[12, size.height / 2, baseY].map((y) => (
          <ChartLine key={y} x1={12} x2={size.width - 12} y1={y} y2={y} stroke={palette.border} />
        ))}
        {points.map((p, i) => (
          <ChartCircle
            key={`${p.label}:${i}`}
            cx={16 + ratio(p.x, minX, maxX) * plotWidth}
            cy={baseY - ratio(p.y, minY, maxY) * plotHeight}
            r={3.5}
            fill={palette.signal}
          />
        ))}
      </ChartSurface>
      <Text className="text-xs text-muted-foreground">{`${points.length}개 관측쌍 · ${query.summary}`}</Text>
    </View>
  );
}
