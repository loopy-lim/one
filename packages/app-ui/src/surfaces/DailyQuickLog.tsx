import { useState } from "react";
import type {
  AppSnapshot,
  HydratedArtifact,
  NormalizedMetricSample,
} from "@one/core-client/contract";
import {
  buildDailySample,
  DAILY_METRICS,
  dailyMetricByKey,
  localTodayIso,
} from "@one/core-client/daily";
import { measurement } from "@one/core-client/metricDisplay";
import { activityState, executeActivity } from "@one/core-client/activity";
import { quickLog } from "@one/core-client/homeWidget";
import { Button, Input, submitOnEnter } from "../primitives/Controls";
import { Reveal } from "../primitives/Reveal";
import { Badge, Separator, toast } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { resolveQuery } from "../renderer/bindings";
import type { Engine } from "../useEngine";

function parseValue(input: string) {
  const raw = input.trim();
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(raw)) return;
  const value = Number(raw.replace(/,/g, ""));
  if (Number.isFinite(value)) return value;
}

export function DailyQuickBar({ item, engine }: { item: HydratedArtifact; engine: Engine }) {
  const query = resolveQuery(item.artifact.view, item);
  const spec = query && dailyMetricByKey(query.metricKey);
  const [draft, setDraft] = useState<string>();
  const [showHistory, setShowHistory] = useState(false);
  if (!spec || item.artifact.view.id === "metric-grid") return null;
  const { key, title, unit, steps } = spec;
  const history = activityState(item)?.history ?? [];
  const latest = query.timeSeries.at(-1);
  const current = () => (latest?.date === localTodayIso() ? latest.value : 0);
  const connected = engine.snapshot?.sources.some(
    (source) => source.key === key && source.connected,
  );
  if (!connected)
    return (
      <Button
        variant="outline"
        disabled={engine.busy}
        onPress={() =>
          engine.mutate(
            () => engine.client.connectSource({ source: "daily", seedDays: 0 }),
            "일상 기록을 다시 연결했습니다.",
          )
        }
      >
        일상 기록 다시 연결
      </Button>
    );

  async function save(value: number | undefined) {
    if (value == null) return toast.error("0 이상의 숫자를 입력해 주세요.");
    const sample = buildDailySample(key, value);
    const next = await engine.mutate(
      () => engine.client.ingestSamples({ samples: [sample], runTriggers: true }),
      `${title} · ${measurement(sample.value, unit)} 기록했습니다.`,
    );
    if (next) setDraft(undefined);
  }

  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center gap-2">
        {steps.map((step, index) => (
          <Button
            key={step.label}
            variant="secondary"
            className="grow rounded-xl px-2"
            disabled={engine.busy && item.artifact.queries.length !== 1}
            onPress={() =>
              item.artifact.queries.length === 1
                ? engine.record(() => quickLog(engine.client, item.artifact.id, index))
                : save(current() + step.delta)
            }
          >
            {step.label}
          </Button>
        ))}
        <Button
          variant="ghost"
          className="grow rounded-xl px-2"
          disabled={engine.busy}
          aria-expanded={draft !== undefined}
          onPress={() => setDraft(draft === undefined ? "" : undefined)}
        >
          {draft !== undefined ? "닫기" : "직접 입력"}
        </Button>
      </View>
      {!!history.length && (
        <View className="flex-row flex-wrap gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={engine.busy}
            onPress={() =>
              engine.record(() =>
                executeActivity(engine.client, item.artifact.id, {
                  op: "undo",
                  id: history[0]?.id,
                }),
              )
            }
          >
            기록 취소
          </Button>
          <Button size="sm" variant="ghost" onPress={() => setShowHistory(!showHistory)}>
            {showHistory ? "기록 접기" : "최근 기록"}
          </Button>
        </View>
      )}
      {showHistory &&
        history.slice(0, 5).map((e) => (
          <Text key={e.id} className="text-xs text-muted-foreground">
            {new Date(e.at).toLocaleString("ko-KR")} · {measurement(e.value, unit)}
          </Text>
        ))}
      {draft !== undefined && (
        <Reveal className="gap-1">
          <Text className="text-sm text-muted-foreground">
            {`현재 ${measurement(current(), unit)} · 오늘 합계를 새 값으로 바꿔요.`}
          </Text>
          <View className="flex-row items-center gap-2">
            <Input
              autoFocus
              className="min-w-0 flex-1"
              accessibilityLabel={`${title} 합계 (${unit})`}
              inputMode="decimal"
              value={draft}
              onChangeText={setDraft}
              onKeyDown={submitOnEnter(() => {
                if (!engine.busy && draft.trim()) void save(parseValue(draft));
              })}
              placeholder={`오늘 합계 (${unit})`}
            />
            <Button
              disabled={engine.busy || !draft.trim()}
              onPress={() => void save(parseValue(draft))}
            >
              저장
            </Button>
          </View>
        </Reveal>
      )}
    </View>
  );
}

export function DailySourcePanel({ snapshot, engine }: { snapshot: AppSnapshot; engine: Engine }) {
  const dailyCatalog = snapshot.sources.filter((item) => item.source === "daily");
  const connected = dailyCatalog.some((item) => item.connected);
  const hasHistory = dailyCatalog.some((item) => item.sampleCount > 0);
  const [values, setValues] = useState<Record<string, string>>({});

  async function saveAll() {
    const samples: NormalizedMetricSample[] = [];
    for (const { key, title } of DAILY_METRICS) {
      const raw = values[key]?.trim();
      if (!raw) continue;
      const value = parseValue(raw);
      if (value == null) return toast.error(`${title}에 0 이상의 숫자를 입력해 주세요.`);
      samples.push(buildDailySample(key, value));
    }
    if (!samples.length) return toast.error("저장할 숫자를 하나 이상 입력해 주세요.");
    const next = await engine.mutate(async () => {
      if (!connected) {
        engine.setSnapshot(await engine.client.connectSource({ source: "daily", seedDays: 0 }));
      }
      return engine.client.ingestSamples({ samples, runTriggers: true });
    }, "오늘의 일상 기록을 저장했습니다.");
    if (next) setValues({});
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
        <Text className="text-xs text-muted-foreground">입력한 값만 오늘 합계로 저장해요.</Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {connected ? (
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
        ) : (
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
              {hasHistory ? "기존 기록 이어가기" : "빈 기록으로 시작"}
            </Button>
            {!hasHistory && (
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
            )}
          </>
        )}
      </View>
      <Separator />
      <View className="gap-3">
        <Text className="text-sm font-medium text-foreground">{localTodayIso()}</Text>
        {DAILY_METRICS.map((spec) => {
          const item = dailyCatalog.find((entry) => entry.key === spec.key);
          return (
            <View key={spec.key} className="flex-row items-center gap-2">
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-sm font-medium text-foreground">
                  {spec.title.replace(/^오늘(의)? /, "")}
                </Text>
                {!!item?.sampleDays && (
                  <Text className="text-xs text-muted-foreground">{item.sampleDays}일 기록</Text>
                )}
              </View>
              <Input
                className="w-24"
                accessibilityLabel={`${spec.title} 입력 (${spec.unit})`}
                inputMode="decimal"
                value={values[spec.key] ?? ""}
                onChangeText={(next) => setValues((prev) => ({ ...prev, [spec.key]: next }))}
                placeholder={`예: ${spec.defaultGoal}`}
              />
              <Text className="w-6 text-sm text-muted-foreground">{spec.unit}</Text>
            </View>
          );
        })}
        <Button className="self-start" disabled={engine.busy} onPress={() => void saveAll()}>
          오늘 기록 저장
        </Button>
      </View>
    </View>
  );
}
