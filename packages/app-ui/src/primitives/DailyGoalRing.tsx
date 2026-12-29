import type { HydratedQueryResult } from "@one/core-client/contract";
import type { DailyGoal } from "@one/core-client/dailyGoal";
import { measurement } from "@one/core-client/metricDisplay";
import { ChartPath, ChartSurface } from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { OneIcon, metricIcon } from "./OneIcon";
import { progressArc } from "./metric";
import { useChartPalette } from "./palette";
import { Reveal } from "./Reveal";

export function DailyGoalRing({ state, query }: { state: DailyGoal; query: HydratedQueryResult }) {
  const palette = useChartPalette();
  const { phase, history } = state;
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-sm font-semibold" style={{ color: palette.signal }}>
            {state.caption}
          </Text>
          <Reveal trigger={state.headline} onChangeOnly>
            <Text className="text-2xl font-bold tracking-tight text-foreground">
              {state.headline}
            </Text>
          </Reveal>
          <Text className="text-sm text-muted-foreground">{state.detail}</Text>
        </View>
        <View
          className="items-center justify-center"
          accessibilityRole="progressbar"
          accessibilityLabel={`오늘 목표 ${state.percent}%`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={state.percent}
        >
          <ChartSurface width={76} height={76}>
            <ChartPath d={progressArc(1, 76)} strokeWidth={8} fill="none" stroke={palette.muted} />
            {state.fraction > 0 && (
              <ChartPath
                d={progressArc(state.fraction, 76)}
                strokeWidth={8}
                fill="none"
                stroke={palette.signal}
              />
            )}
            {phase === "complete" && (
              <ChartPath
                d="M24 38l9 9 19-20"
                fill="none"
                stroke={palette.signal}
                strokeWidth={6}
              />
            )}
          </ChartSurface>
          {phase === "start" && (
            <View className="absolute" aria-hidden>
              <OneIcon name={metricIcon(query.metricKey)} />
            </View>
          )}
          {phase === "progress" && (
            <Text
              aria-hidden
              className="absolute text-lg font-bold text-foreground"
            >{`${state.percent}%`}</Text>
          )}
        </View>
      </View>
      {history && (
        <View className="gap-2 border-t border-border pt-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-medium text-foreground">최근 7일</Text>
            <Text className="text-sm text-muted-foreground">{`${history.completedDays}일 목표 달성`}</Text>
          </View>
          <View className="flex-row gap-2">
            {history.week.map(({ date, fraction, amount }, index) => (
              <View
                key={date}
                className="flex-1 items-center gap-1"
                accessibilityLabel={`${date}, ${amount === undefined ? "기록 없음" : measurement(amount, query.unit)}`}
              >
                <View className="h-10 w-4 justify-end overflow-hidden rounded-md bg-muted">
                  {fraction > 0 && (
                    <View
                      className="w-full rounded-md"
                      style={{
                        height: `${fraction * 100}%`,
                        minHeight: 2,
                        backgroundColor: palette.signal,
                        opacity: fraction === 1 ? 1 : 0.55,
                      }}
                    />
                  )}
                </View>
                <Text className="text-xs text-muted-foreground">
                  {index === 6 ? "오늘" : Number(date.slice(-2))}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}
