import { useMemo } from "react";
import { Badge, cn } from "@unikit-bridge/ui";
import {
  ChartAreaSeries,
  ChartBarSeries,
  ChartContainer,
  ChartReferenceLine,
} from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { barChartWidth } from "../renderer/layout";
import { number, type VisualProps } from "./metric";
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
    () => ({ value: { label: query.unit, color: palette.signal } }),
    [query.unit, palette.signal],
  );
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        {query.baselineValue != null && (
          <Badge variant="outline">{`이동 평균 ${number(query.baselineValue)} ${query.unit}`}</Badge>
        )}
        {data.length > 0 && (
          <Text className="text-xs text-muted-foreground">{`최소 ${number(minVal)} · 최대 ${number(maxVal)} ${query.unit}`}</Text>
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

export function PeriodComparisonBar({ query, tier, width }: VisualProps) {
  const palette = useChartPalette();
  const data = query.groupedSeries.map(({ group, value, isNew }) => ({
    group,
    known: isNew ? null : value,
    added: isNew ? value : null,
  }));
  const added = query.groupedSeries.filter((item) => item.isNew).map((item) => item.group);
  const config = useMemo(
    () => ({
      known: { label: "기존 항목", color: palette.neutral },
      added: { label: "자동 추가", color: palette.signal },
    }),
    [palette.neutral, palette.signal],
  );
  const chartWidth = tier === "wide" ? barChartWidth(data.length, width) : undefined;
  return (
    <View className="gap-2">
      {added.length > 0 && (
        <View className="flex-row flex-wrap items-center gap-2">
          <Badge variant="secondary">자동 추가</Badge>
          <Text className="text-xs font-medium text-foreground">{added.join(", ")}</Text>
        </View>
      )}
      {data.length ? (
        <View
          className={cn("gap-2", chartWidth && "self-center")}
          style={chartWidth ? { width: chartWidth } : undefined}
        >
          <ChartContainer
            width={chartWidth ?? "fluid"}
            height={144}
            config={config}
            data={data}
            xKey="group"
            accessibilityLabel={query.groupedSeries
              .map((d) => `${d.group}: ${number(d.value)} ${query.unit}`)
              .join(", ")}
          >
            <ChartBarSeries dataKey="known" />
            <ChartBarSeries dataKey="added" />
          </ChartContainer>
          <View className="flex-row flex-wrap justify-between gap-2 px-1">
            {query.groupedSeries.map((item) => (
              <View key={item.group} className="flex-row items-center gap-1.5">
                <Text
                  className={
                    item.isNew
                      ? "text-xs font-semibold text-foreground"
                      : "text-xs font-medium text-muted-foreground"
                  }
                >
                  {item.group}
                </Text>
                <Text className="text-xs text-muted-foreground">{`${number(item.value)} ${query.unit}`}</Text>
                {item.isNew && <Badge variant="outline">NEW</Badge>}
              </View>
            ))}
          </View>
        </View>
      ) : (
        <Text className="text-sm text-muted-foreground">비교할 항목이 없습니다.</Text>
      )}
    </View>
  );
}
