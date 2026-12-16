import { useState } from "react";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { ChartPath, ChartRect, ChartSurface } from "@unikit-bridge/ui/chart";
import type { HydratedQueryResult } from "@one/core-client/contract";
import type { WidgetLayout } from "@one/core-client/homeWidget";
import { amount, changeLabel, unitLabel } from "@one/core-client/metricDisplay";
import { progressArc } from "../primitives/metric";
import { useChartPalette } from "../primitives/palette";

interface Data {
  query: HydratedQueryResult;
  component: string;
}

function Graphic({ query, component }: Data) {
  const palette = useChartPalette();
  const [width, setWidth] = useState(0);
  const ring = component === "ProgressRing";
  const calendar = component === "ActivityHeatmap";
  const values = calendar
    ? query.dailyCounts.slice(-28).map((p) => p.level)
    : query.timeSeries.slice(-28).map((p) => p.value);
  const peak = Math.max(1, ...values);
  const fraction = Math.min(1, Math.max(0, query.currentValue / (query.targetValue || 1)));
  const size = Math.min(66, width);
  const step = width / (calendar ? 14 : Math.max(1, values.length));
  return (
    <View className="w-full items-center" onLayout={(e) => setWidth(Math.floor(e.width))}>
      {width > 12 && (
        <ChartSurface
          width={ring ? size : width}
          height={ring ? size : 56}
          accessibilityLabel={query.summary}
        >
          {ring ? (
            <>
              <ChartPath
                d={progressArc(1, size)}
                stroke={palette.muted}
                strokeWidth={5}
                fill="none"
              />
              {fraction > 0 && (
                <ChartPath
                  d={progressArc(fraction, size)}
                  stroke={palette.signal}
                  strokeWidth={5}
                  fill="none"
                />
              )}
            </>
          ) : (
            values.map((v, i) => {
              const barW = Math.max(2, step * 0.66);
              const x = (calendar ? i % 14 : i) * step + (step - barW) / 2;
              const h = calendar ? 25 : Math.max(3, (56 * v) / peak);
              const y = calendar ? Math.floor(i / 14) * 28 : 56 - h;
              return (
                <ChartRect
                  key={i}
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={calendar ? 4 : Math.min(3, barW / 2)}
                  fill={calendar && !v ? palette.muted : palette.signal}
                />
              );
            })
          )}
        </ChartSurface>
      )}
    </View>
  );
}

export function LayoutGrid({
  rows,
  query,
  component,
  compact,
}: Data & { rows: WidgetLayout; compact?: boolean }) {
  const value = amount(query.currentValue, query.unit);
  const labels = {
    delta: changeLabel(query),
    date: query.timeSeries.at(-1)?.date ?? "기록 없음",
  };
  return (
    <View className="gap-3 py-1">
      {rows.map((row, i) => (
        <View key={i} className="flex-row items-center gap-3">
          {row.map(({ kind, weight, text }, j) => (
            <View
              key={j}
              className={
                j === 0 && kind === "value" && !compact
                  ? "min-w-0 items-start"
                  : "min-w-0 items-center"
              }
              style={{ flexBasis: 0, flexGrow: weight }}
            >
              {kind === "chart" ? (
                <Graphic query={query} component={component} />
              ) : kind === "value" ? (
                <View
                  className={compact ? "items-center" : "flex-row flex-wrap items-baseline gap-x-1"}
                >
                  <Text
                    className={
                      compact || value.length > 5
                        ? "text-2xl font-bold tracking-tight text-foreground"
                        : "text-4xl font-bold tracking-tight text-foreground"
                    }
                  >
                    {value}
                    {query.unit === "%" ? "%" : ""}
                  </Text>
                  {query.unit !== "%" && (
                    <Text className="text-sm text-muted-foreground">{unitLabel(query.unit)}</Text>
                  )}
                </View>
              ) : (
                <Text className="text-center text-sm font-medium text-muted-foreground">
                  {kind === "text" ? text : labels[kind]}
                </Text>
              )}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
