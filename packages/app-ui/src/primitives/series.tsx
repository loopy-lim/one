import { useMemo } from "react";
import { measurement, unitLabel } from "@one/core-client/metricDisplay";
import { Badge } from "@unikit-bridge/ui";
import { ChartAreaSeries, ChartContainer, ChartReferenceLine } from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { type VisualProps } from "./metric";
import { useChartPalette } from "./palette";

function sampleTicks(labels: string[], maxTicks = 4): string[] {
  if (labels.length <= maxTicks) return labels.map((label) => label.slice(-5));
  const picked: string[] = [];
  for (let i = 0; i < maxTicks; i += 1) {
    const index = Math.round((i * (labels.length - 1)) / (maxTicks - 1));
    const label = labels[index];
    if (label) picked.push(label.slice(-5));
  }
  return picked;
}

export function TrendAgainstBaseline({ query }: VisualProps) {
  const palette = useChartPalette();
  const data = query.timeSeries.map(({ label, value }) => ({ label, value }));
  const values = data.map((point) => point.value);
  const minVal = values.length ? Math.min(...values) : 0;
  const maxVal = values.length ? Math.max(...values) : 0;
  const ticks = sampleTicks(
    data.map((point) => point.label),
    4,
  );
  const config = useMemo(
    () => ({ value: { label: unitLabel(query.unit), color: palette.signal } }),
    [query.unit, palette.signal],
  );
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        {query.baselineValue != null && (
          <Badge variant="outline">{`기간 평균 ${measurement(query.baselineValue, query.unit)}`}</Badge>
        )}
        {data.length > 0 && (
          <Text className="text-xs text-muted-foreground">{`최소 ${measurement(minVal, query.unit)} · 최대 ${measurement(maxVal, query.unit)}`}</Text>
        )}
      </View>
      {data.length ? (
        <View className="gap-1">
          <ChartContainer
            width="fluid"
            height={148}
            config={config}
            data={data}
            xKey="label"
            accessibilityLabel={query.summary}
          >
            <ChartAreaSeries dataKey="value" />
            {query.baselineValue != null && (
              <ChartReferenceLine y={query.baselineValue} stroke={palette.mutedForeground} />
            )}
          </ChartContainer>
          <View className="flex-row items-center justify-between px-1">
            {ticks.map((tick, index) => (
              <Text key={`${tick}:${index}`} className="text-xs text-muted-foreground">
                {tick}
              </Text>
            ))}
          </View>
        </View>
      ) : (
        <Text className="text-sm text-muted-foreground">아직 추세를 계산할 기록이 없습니다.</Text>
      )}
    </View>
  );
}

export function PeriodComparisonBar({ query }: VisualProps) {
  const palette = useChartPalette();
  const groups = query.groupedSeries;
  const peak = Math.max(0, ...groups.map(({ value }) => value));
  if (!groups.length)
    return <Text className="text-sm text-muted-foreground">비교할 항목이 없습니다.</Text>;
  return (
    <View className="gap-4">
      {groups.map(({ group, value, isNew }) => (
        <View key={group} className="gap-1.5">
          <View className="flex-row items-center gap-2">
            <Text className="min-w-0 flex-1 text-sm font-medium text-foreground">{group}</Text>
            {isNew && <Badge variant="secondary">자동 추가</Badge>}
            <Text className="text-sm font-semibold text-foreground">
              {measurement(value, query.unit)}
            </Text>
          </View>
          <View className="h-2 overflow-hidden rounded-full bg-muted">
            <View
              className="h-2 rounded-full"
              style={{
                width: `${peak ? (Math.max(0, value) / peak) * 100 : 0}%`,
                backgroundColor: isNew ? palette.signal : palette.neutral,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
