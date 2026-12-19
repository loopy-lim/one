import { useState } from "react";
import type { AppSnapshot, HydratedArtifact } from "@one/core-client/contract";
import {
  buildDailySample,
  DAILY_METRICS,
  dailyMetricByKey,
  localTodayIso,
  roundDailyValue,
  type DailyMetricSpec,
} from "@one/core-client/daily";
import { themedDesign, WIDGET_THEMES, type WidgetThemeId } from "@one/core-client/design";
import { amount, unitLabel } from "@one/core-client/metricDisplay";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Separator,
  toast,
} from "@unikit-bridge/ui";
import { ChartCircle, ChartSurface } from "@unikit-bridge/ui/chart";
import { Pressable, Text, View } from "@unikit-bridge/ui/primitives";
import { resolveQuery } from "../renderer/bindings";
import type { Engine } from "../useEngine";

function themeAccent(themeId: WidgetThemeId): string {
  return WIDGET_THEMES.find((item) => item.id === themeId)?.accent ?? "#2050B8";
}

function todayValueOf(item: HydratedArtifact, today: string): number {
  const query = resolveQuery(item.artifact.view, item);
  if (!query) return 0;
  const latest = query.timeSeries.at(-1);
  if (latest?.date === today) return latest.value;
  return 0;
}

export function DailyQuickBar({
  item,
  engine,
}: {
  item: HydratedArtifact;
  engine: Engine;
}) {
  const metricKey = item.artifact.queries[0]?.metricKey;
  const spec = metricKey ? dailyMetricByKey(metricKey) : undefined;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (!spec) return null;

  const today = localTodayIso();
  const current = todayValueOf(item, today);

  function saveValue(nextValue: number, label: string) {
    if (!spec) return;
    const sample = buildDailySample(spec.key, nextValue, today);
    void engine.mutate(
      () => engine.client.ingestSamples({ samples: [sample], runTriggers: false }),
      `${spec.title} · ${label} 기록했습니다.`,
    );
  }

  function submitManual() {
    if (!spec) return;
    const parsed = Number(draft.trim().replace(/,/g, ""));
    if (!Number.isFinite(parsed) || parsed < 0) {
      toast.error("0 이상의 숫자를 입력해 주세요.");
      return;
    }
    const rounded = roundDailyValue(parsed, spec.decimals);
    saveValue(rounded, `${amount(rounded, spec.unit)}${unitLabel(spec.unit)}`);
    setEditing(false);
    setDraft("");
  }

  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center gap-1.5">
        {spec.steps.map((step) => (
          <Button
            key={step.label}
            size="sm"
            variant="secondary"
            disabled={engine.busy}
            onPress={() => {
              const nextValue = roundDailyValue(current + step.delta, spec.decimals);
              saveValue(nextValue, `${amount(nextValue, spec.unit)}${unitLabel(spec.unit)}`);
            }}
          >
            {step.label}
          </Button>
        ))}
        <Button
          size="sm"
          variant="ghost"
          disabled={engine.busy}
          onPress={() => {
            setEditing(!editing);
            setDraft(current > 0 ? String(current) : "");
          }}
        >
          {editing ? "닫기" : "직접 입력"}
        </Button>
      </View>
      {editing && (
        <View className="flex-row items-center gap-2 rounded-xl border border-border bg-muted p-2.5">
          <Input
            className="flex-1"
            accessibilityLabel={`${spec.title} 오늘 값`}
            inputMode="decimal"
            value={draft}
            onChangeText={setDraft}
            placeholder={`오늘 값 (${spec.unit})`}
          />
          <Button size="sm" disabled={engine.busy || !draft.trim()} onPress={submitManual}>
            저장
          </Button>
        </View>
      )}
    </View>
  );
}

interface StarterOption {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  accent: string;
  source: "daily" | "github" | "usage";
  metric: string;
  aggregation: "latest" | "sum";
  days: number;
  chart: "ring" | "stat" | "calendar";
  goal?: number;
  theme?: WidgetThemeId;
}

const STARTER_OPTIONS: readonly StarterOption[] = [
  ...DAILY_METRICS.map(
    (spec: DailyMetricSpec): StarterOption => ({
      id: spec.key,
      title: spec.title,
      subtitle: spec.subtitle,
      badge: spec.chart === "ring" ? `목표 ${spec.defaultGoal}${spec.unit}` : spec.chart === "calendar" ? "30일 달력" : "7일 흐름",
      accent: themeAccent(spec.theme),
      source: "daily",
      metric: spec.key,
      aggregation: spec.chart === "calendar" ? "sum" : "latest",
      days: spec.chart === "calendar" ? 30 : 7,
      chart: spec.chart,
      goal: spec.chart === "ring" ? spec.defaultGoal : undefined,
      theme: spec.chart === "calendar" ? undefined : spec.theme,
    }),
  ),
  {
    id: "usage.api.cost.daily",
    title: "AI · API 비용",
    subtitle: "일일 사용 금액과 최근 7일 추이",
    badge: "티커 스타일",
    accent: themeAccent("midnight"),
    source: "usage",
    metric: "usage.api.cost.daily",
    aggregation: "latest",
    days: 7,
    chart: "stat",
    theme: "midnight",
  },
  {
    id: "usage.ai.quota.remaining",
    title: "AI 잔여 한도",
    subtitle: "남은 사용량 비율을 좌측 다이얼로 표시",
    badge: "다이얼 스타일",
    accent: themeAccent("violet"),
    source: "usage",
    metric: "usage.ai.quota.remaining",
    aggregation: "latest",
    days: 7,
    chart: "ring",
    goal: 100,
    theme: "violet",
  },
  {
    id: "github.commits.daily",
    title: "GitHub 커밋",
    subtitle: "최근 7일 커밋과 벤토 그리드 추이",
    badge: "벤토 스타일",
    accent: themeAccent("forest"),
    source: "github",
    metric: "github.commits.daily",
    aggregation: "latest",
    days: 7,
    chart: "stat",
    theme: "forest",
  },
];

export function StarterGallery({
  snapshot,
  engine,
  go,
}: {
  snapshot: AppSnapshot;
  engine: Engine;
  go: (tab: string, id?: string) => void;
}) {
  const [creatingId, setCreatingId] = useState<string>();

  async function quickStart(option: StarterOption) {
    if (engine.busy || creatingId) return;
    setCreatingId(option.id);
    try {
      await engine.run(
        async () => {
          const alreadyConnected = snapshot.sources.some(
            (item) => item.key === option.metric && item.connected,
          );
          if (!alreadyConnected) {
            await engine.client.connectSource({ source: option.source, seedDays: 7 });
          }
          const recipe: Record<string, unknown> = {
            title: option.title,
            metric: option.metric,
            aggregation: option.aggregation,
            days: option.days,
            chart: option.chart,
          };
          if (option.chart === "ring" && option.goal) recipe.goal = option.goal;
          if (option.theme && (option.chart === "stat" || option.chart === "ring")) {
            recipe.canvas = themedDesign(option.theme, option.chart === "ring");
          }
          await engine.client.widgetChat({
            recipeJson: JSON.stringify(recipe),
            parentId: null,
            apply: true,
          });
          return engine.client.getSnapshot({});
        },
        (next) => {
          engine.setSnapshot(next);
          toast.success(`${option.title} 위젯을 보드에 추가했습니다.`);
        },
      );
    } finally {
      setCreatingId(undefined);
    }
  }

  return (
    <View className="gap-5">
      <Card className="border-border bg-card py-6">
        <CardHeader className="gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <Badge variant="secondary">One 베타</Badge>
            <Text className="text-xs text-muted-foreground">원본 기록은 내 기기에만 저장됩니다</Text>
          </View>
          <CardTitle className="text-xl font-semibold tracking-tight">
            원하는 위젯으로 바로 시작해 보세요
          </CardTitle>
          <CardDescription>
            아래 카드를 누르면 예쁜 위젯이 보드에 바로 올라옵니다. 대화로 색과 모양을 바꾸고, 홈
            화면에도 띄워둘 수 있어요.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex-row flex-wrap gap-2">
          <Button onPress={() => go("chat")}>대화로 새 위젯 만들기</Button>
          {snapshot.autoFeed.length > 0 ? (
            <Button variant="outline" onPress={() => go("feed")}>
              {`인박스 제안 보기 (${snapshot.autoFeed.length})`}
            </Button>
          ) : (
            <Button variant="outline" onPress={() => go("lab")}>
              데이터 · AI 연결 설정
            </Button>
          )}
        </CardContent>
      </Card>

      <View className="gap-2.5">
        <View className="flex-row items-center justify-between px-1">
          <Text className="text-sm font-semibold text-foreground">한 번에 시작하는 위젯</Text>
          <Text className="text-xs text-muted-foreground">탭하면 바로 보드에 추가됩니다</Text>
        </View>
        <View className="overflow-hidden rounded-2xl border border-border bg-card">
          {STARTER_OPTIONS.map((option, index) => {
            const loading = creatingId === option.id;
            return (
              <View key={option.id}>
                {index > 0 && <Separator />}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${option.title} 위젯 시작`}
                  disabled={engine.busy || Boolean(creatingId)}
                  onPress={() => void quickStart(option)}
                  className="flex-row items-center gap-3.5 px-5 py-4"
                >
                  <ChartSurface width={12} height={12}>
                    <ChartCircle cx={6} cy={6} r={5} fill={option.accent} />
                  </ChartSurface>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-sm font-semibold text-foreground">{option.title}</Text>
                      <Badge variant="outline">{option.badge}</Badge>
                    </View>
                    <Text className="text-xs text-muted-foreground">{option.subtitle}</Text>
                  </View>
                  <Text className="text-xs font-medium text-foreground">
                    {loading ? "만드는 중…" : "추가"}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export function DailySourcePanel({
  snapshot,
  engine,
}: {
  snapshot: AppSnapshot;
  engine: Engine;
}) {
  const dailyCatalog = snapshot.sources.filter((item) => item.source === "daily");
  const connected = dailyCatalog.some((item) => item.connected);
  const [values, setValues] = useState<Record<string, string>>({});
  const today = localTodayIso();

  function saveAll() {
    const samples = DAILY_METRICS.flatMap((spec) => {
      const raw = values[spec.key]?.trim();
      if (!raw) return [];
      const parsed = Number(raw.replace(/,/g, ""));
      if (!Number.isFinite(parsed) || parsed < 0) return [];
      return [buildDailySample(spec.key, parsed, today)];
    });
    if (!samples.length) {
      toast.error("저장할 숫자를 하나 이상 입력해 주세요.");
      return;
    }
    void engine.mutate(async () => {
      if (!connected) {
        await engine.client.connectSource({ source: "daily", seedDays: 0 });
      }
      return engine.client.ingestSamples({ samples, runTriggers: true });
    }, "오늘의 일상 기록을 저장했습니다.");
    setValues({});
  }

  return (
    <View className="gap-4">
      <View className="gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="text-base font-semibold text-foreground">일상 기록</Text>
          <Badge variant={connected ? "secondary" : "outline"}>
            {connected ? "사용 중" : "미연결"}
          </Badge>
        </View>
        <Text className="text-xs text-muted-foreground">
          외부 계정 없이 물 마시기, 독서, 집중 시간, 커피, 습관을 기기에 직접 기록합니다.
        </Text>
      </View>

      <View className="flex-row flex-wrap gap-2">
        {!connected ? (
          <>
            <Button
              size="sm"
              disabled={engine.busy}
              onPress={() =>
                engine.mutate(
                  () => engine.client.connectSource({ source: "daily", seedDays: 0 }),
                  "일상 기록을 시작했습니다.",
                )
              }
            >
              빈 기록으로 시작
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={engine.busy}
              onPress={() =>
                engine.mutate(
                  () => engine.client.connectSource({ source: "daily", seedDays: 7 }),
                  "7일 샘플로 일상 기록을 연결했습니다.",
                )
              }
            >
              샘플 7일 채우기
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={engine.busy}
            onPress={() =>
              engine.mutate(
                () => engine.client.disconnectSource({ source: "daily" }),
                "일상 기록 연결을 해제했습니다.",
              )
            }
          >
            연결 해제
          </Button>
        )}
      </View>

      <Separator />

      <View className="gap-3">
        <Text className="text-sm font-medium text-foreground">{`오늘 기록 입력 (${today})`}</Text>
        {DAILY_METRICS.map((spec) => {
          const item = dailyCatalog.find((entry) => entry.key === spec.key);
          return (
            <View key={spec.key} className="flex-row items-center gap-3">
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-sm font-medium text-foreground">{spec.title}</Text>
                <Text className="text-xs text-muted-foreground">
                  {item?.sampleDays ? `${item.sampleDays}일 기록됨 · 단위 ${spec.unit}` : `단위 ${spec.unit}`}
                </Text>
              </View>
              <Input
                className="w-28"
                accessibilityLabel={`${spec.title} 입력`}
                inputMode="decimal"
                value={values[spec.key] ?? ""}
                onChangeText={(next) => setValues((prev) => ({ ...prev, [spec.key]: next }))}
                placeholder={`예: ${spec.defaultGoal}`}
              />
            </View>
          );
        })}
        <Button size="sm" className="self-start" disabled={engine.busy} onPress={saveAll}>
          오늘 기록 저장
        </Button>
      </View>
    </View>
  );
}
