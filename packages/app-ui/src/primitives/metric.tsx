import { useMemo } from "react";
import { Badge } from "@unikit-bridge/ui";
import { ChartContainer, ChartLineSeries, ChartPath, ChartSurface } from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import type { HydratedQueryResult, SuggestedAction } from "@one/core-client/contract";
import { useChartPalette } from "./palette";

export interface VisualProps {
  query: HydratedQueryResult;
  compact?: boolean;
  onApplyPolicy?: (action: SuggestedAction, query: HydratedQueryResult) => void;
}

const formatter = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
export const number = (value: number) => formatter.format(value);

export function MetricStatCard({ query, compact }: VisualProps) {
  const palette = useChartPalette();
  const points = query.timeSeries
    .slice(compact ? -7 : -30)
    .map(({ label, value }) => ({ label, value }));
  const config = useMemo(
    () => ({ value: { label: "측정값", color: palette.signal } }),
    [palette.signal],
  );
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-baseline justify-between gap-2">
        <View className="flex-row items-baseline gap-1.5">
          <Text
            className={
              compact
                ? "text-2xl font-bold tracking-tight text-foreground"
                : "text-4xl font-bold tracking-tight text-foreground"
            }
          >
            {number(query.currentValue)}
          </Text>
          <Text className="text-sm text-muted-foreground">{query.unit}</Text>
        </View>
        <Badge variant="secondary">{`${query.deltaPct > 0 ? "+" : ""}${number(query.deltaPct)}%`}</Badge>
      </View>
      {points.length > 1 && (
        <ChartContainer
          width="fluid"
          height={compact ? 42 : 68}
          data={points}
          xKey="label"
          config={config}
          accessibilityLabel={`${points[0]?.label}부터 ${points.at(-1)?.label}까지 ${query.summary}`}
        >
          <ChartLineSeries dataKey="value" />
        </ChartContainer>
      )}
    </View>
  );
}

function progressArc(fraction: number) {
  if (fraction >= 1) return "M32 5 A27 27 0 0 1 32 59 A27 27 0 0 1 32 5";
  const angle = fraction * 2 * Math.PI;
  return `M32 5 A27 27 0 ${fraction > 0.5 ? 1 : 0} 1 ${32 + 27 * Math.sin(angle)} ${32 - 27 * Math.cos(angle)}`;
}

export function ProgressRing({ query, compact }: VisualProps) {
  const palette = useChartPalette();
  const percent =
    query.targetValue != null && query.targetValue > 0
      ? Math.round((100 * query.currentValue) / query.targetValue)
      : null;
  const fraction = Math.max(0, Math.min(1, (percent ?? 0) / 100));
  return (
    <View className="gap-3">
      <View className="flex-row items-center gap-4">
        <ChartSurface
          width={64}
          height={64}
          accessibilityLabel={percent == null ? "목표 미설정" : `달성률 ${percent}%`}
        >
          <ChartPath d={progressArc(1)} strokeWidth={6} fill="none" stroke={palette.muted} />
          {fraction > 0 && (
            <ChartPath
              d={progressArc(fraction)}
              strokeWidth={6}
              fill="none"
              stroke={palette.signal}
            />
          )}
        </ChartSurface>
        <View className="flex-1 gap-1">
          <Text
            className={
              compact
                ? "text-2xl font-bold tracking-tight text-foreground"
                : "text-3xl font-bold tracking-tight text-foreground"
            }
          >
            {percent == null ? "목표 미설정" : `${percent}%`}
          </Text>
          <Text className="text-sm text-muted-foreground">{`${number(query.currentValue)} / ${query.targetValue == null ? "—" : number(query.targetValue)} ${query.unit}`}</Text>
        </View>
      </View>
      {percent != null && (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={`달성률 ${percent}%`}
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
