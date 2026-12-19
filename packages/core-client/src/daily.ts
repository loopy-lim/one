import type { NormalizedMetricSample } from "./contract";
import type { WidgetThemeId } from "./design";

export interface DailyMetricSpec {
  key: string;
  title: string;
  subtitle: string;
  unit: string;
  defaultGoal: number;
  chart: "ring" | "stat" | "calendar";
  theme: WidgetThemeId;
  steps: readonly { label: string; delta: number }[];
  decimals: number;
}

export const DAILY_METRICS: readonly DailyMetricSpec[] = [
  {
    key: "daily.water.liters",
    title: "오늘 물 마시기",
    subtitle: "하루 2L 목표를 한 번의 탭으로 기록",
    unit: "L",
    defaultGoal: 2,
    chart: "ring",
    theme: "paper",
    steps: [
      { label: "+0.25L", delta: 0.25 },
      { label: "+0.5L", delta: 0.5 },
    ],
    decimals: 2,
  },
  {
    key: "daily.reading.minutes",
    title: "오늘 독서",
    subtitle: "하루 30분 읽기 목표와 달성률",
    unit: "분",
    defaultGoal: 30,
    chart: "ring",
    theme: "amber",
    steps: [
      { label: "+15분", delta: 15 },
      { label: "+30분", delta: 30 },
    ],
    decimals: 0,
  },
  {
    key: "daily.focus.minutes",
    title: "집중 시간",
    subtitle: "깊은 작업 시간과 7일 흐름",
    unit: "분",
    defaultGoal: 90,
    chart: "stat",
    theme: "midnight",
    steps: [
      { label: "+25분", delta: 25 },
      { label: "+50분", delta: 50 },
    ],
    decimals: 0,
  },
  {
    key: "daily.coffee.cups",
    title: "오늘 커피",
    subtitle: "하루 카페인 섭취량 가볍게 체크",
    unit: "잔",
    defaultGoal: 2,
    chart: "stat",
    theme: "sunset",
    steps: [{ label: "+1잔", delta: 1 }],
    decimals: 0,
  },
  {
    key: "daily.habit.done",
    title: "오늘의 습관",
    subtitle: "매일 체크하며 30일 달력을 채우기",
    unit: "회",
    defaultGoal: 1,
    chart: "calendar",
    theme: "forest",
    steps: [{ label: "오늘 완료", delta: 1 }],
    decimals: 0,
  },
] as const;

export function dailyMetricByKey(key: string): DailyMetricSpec | undefined {
  return DAILY_METRICS.find((item) => item.key === key);
}

export function localTodayIso(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function roundDailyValue(value: number, decimals: number): number {
  const clamped = Math.max(0, value);
  const factor = 10 ** decimals;
  return Math.round(clamped * factor) / factor;
}

export function buildDailySample(
  metricKey: string,
  value: number,
  date = localTodayIso(),
): NormalizedMetricSample {
  const spec = dailyMetricByKey(metricKey);
  const rounded = roundDailyValue(value, spec?.decimals ?? 2);
  const id = `daily:${metricKey}:${date}`;
  return {
    id,
    metricKey,
    timestamp: date,
    value: rounded,
    dimensions: {},
    sourceRecordId: id,
  };
}
