import { useMemo } from "react";
import { Badge } from "@unikit-bridge/ui";
import { ChartContainer, ChartLineSeries, ChartPath, ChartSurface } from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import type { HydratedQueryResult, SuggestedAction } from "@one/core-client/contract";
import { amount, changeLabel, measurement, unitLabel } from "@one/core-client/metricDisplay";
import type { CardTier } from "../renderer/layout";
import { useChartPalette } from "./palette";

export interface VisualProps {
  query: HydratedQueryResult;
  tier: CardTier;
  width: number;
  onApplyPolicy?: (action: SuggestedAction, query: HydratedQueryResult) => void;
}

const formatter = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
export const number = (value: number) => formatter.format(value);

export function MetricStatCard({ query, tier }: VisualProps) {
  const palette = useChartPalette();
  const wide = tier === "wide";
  const points = query.timeSeries
    .slice(tier === "compact" ? -7 : -30)
    .map(({ label, value }) => ({ label, value }));
  const config = useMemo(
    () => ({ value: { label: "측정값", color: palette.signal } }),
    [palette.signal],
  );
  const chart =
    points.length > 1 ? (
      <ChartContainer
        width="fluid"
        height={tier === "compact" ? 42 : 68}
        className={wide ? "flex-1" : undefined}
        data={points}
        xKey="label"
        config={config}
        accessibilityLabel={`${points[0]?.label}부터 ${points.at(-1)?.label}까지 ${query.summary}`}
      >
        <ChartLineSeries dataKey="value" />
      </ChartContainer>
    ) : null;
  const headline = (
    <View
      className={
        wide
          ? "flex-col items-start gap-2"
          : "flex-row flex-wrap items-baseline justify-between gap-2"
      }
    >
      <View className="min-w-0 flex-row flex-wrap items-baseline gap-1.5">
        <Text
          className={
            tier === "compact"
              ? "text-2xl font-bold tracking-tight text-foreground"
              : "text-4xl font-bold tracking-tight text-foreground"
          }
        >
          {amount(query.currentValue, query.unit)}
          {query.unit === "%" ? "%" : ""}
        </Text>
        {query.unit !== "%" && (
          <Text className="text-sm text-muted-foreground">{unitLabel(query.unit)}</Text>
        )}
      </View>
      {query.hasComparison && (query.unit === "%" || query.previousValue !== 0) && (
        <Badge variant="secondary">{changeLabel(query)}</Badge>
      )}
    </View>
  );
  if (wide)
    return (
      <View className="flex-row items-center gap-6">
        <View className="flex-1 gap-2">{headline}</View>
        {chart}
      </View>
    );
  return (
    <View className="gap-2">
      {headline}
      {chart}
    </View>
  );
}

export function progressArc(fraction: number, size: number) {
  const center = size / 2;
  const radius = center - 5;
  if (fraction >= 1)
    return `M${center} ${center - radius} A${radius} ${radius} 0 0 1 ${center} ${center + radius} A${radius} ${radius} 0 0 1 ${center} ${center - radius}`;
  const angle = fraction * 2 * Math.PI;
  return `M${center} ${center - radius} A${radius} ${radius} 0 ${fraction > 0.5 ? 1 : 0} 1 ${center + radius * Math.sin(angle)} ${center - radius * Math.cos(angle)}`;
}

export function ProgressRing({ query, tier }: VisualProps) {
  const palette = useChartPalette();
  const size = tier === "wide" ? 80 : 64;
  const remaining = query.metricKey === "usage.ai.quota.remaining";
  const percent = remaining
    ? query.currentValue
    : query.targetValue != null && query.targetValue > 0
      ? Math.round((100 * query.currentValue) / query.targetValue)
      : null;
  const fraction = Math.max(0, Math.min(1, (percent ?? 0) / 100));
  const label = percent == null ? "목표 미설정" : `${remaining ? "잔여율" : "달성률"} ${percent}%`;
  const ring = (
    <ChartSurface width={size} height={size} accessibilityLabel={label}>
      <ChartPath
        d={progressArc(1, size)}
        strokeWidth={6}
        fill="none"
        stroke={palette.muted}
      />
      {fraction > 0 && (
        <ChartPath
          d={progressArc(fraction, size)}
          strokeWidth={6}
          fill="none"
          stroke={palette.signal}
        />
      )}
    </ChartSurface>
  );
  return (
    <View className="gap-3">
      <View className="flex-row items-center gap-4">
        {ring}
        <View className="flex-1 gap-1">
          <Text
            className={
              tier === "compact"
                ? "text-2xl font-bold tracking-tight text-foreground"
                : "text-3xl font-bold tracking-tight text-foreground"
            }
          >
            {percent == null ? "목표 미설정" : `${percent}%`}
          </Text>
          <Text className="text-sm text-muted-foreground">
            {remaining
              ? "사용 가능"
              : `${amount(query.currentValue, query.unit)} / ${query.targetValue == null ? "—" : measurement(query.targetValue, query.unit)}`}
          </Text>
        </View>
      </View>
      {percent != null && (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <View
            className="h-full rounded-full"
            style={{ width: `${Math.round(fraction * 100)}%`, backgroundColor: palette.signal }}
          />
        </View>
      )}
    </View>
  );
}
