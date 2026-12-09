import { useState } from "react";
import type { AppSnapshot, CompilerPayload } from "@one/core-client/contract";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Separator,
} from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { ChartCircle, ChartSurface } from "@unikit-bridge/ui/chart";
import type { HealthConnectConnector } from "@one/core-client/sources";
import { useChartPalette } from "../primitives/palette";
import type { Engine } from "../useEngine";
import type { CompilerController } from "../useCompiler";
import type { SourceSyncController } from "../useSourceSync";
import { compileExample } from "./compileExample";
import { CompilerSettingsCard } from "./CompilerSettings";
import { SourceRow } from "./SourceConnect";

const sourceDefs = [
  ["github", "GitHub", "클라우드 API"],
  ["health_connect", "Health Connect", "Android · 기기 SDK"],
  ["healthkit", "HealthKit", "iOS · 기기 SDK"],
] as const;
const events = [
  ["1", "새 저장소 커밋 유입", "new_repo"],
  ["2–3", "14일 누적 · 교차 분석", "advance_maturity_14d"],
  ["3", "수면 급락 · 이상치 주입", "inject_anomaly"],
  ["4", "월간 회고 뷰 합성", "compile_monthly_report"],
] as const;

const signalOptions = [
  ["cobalt", "코발트"],
  ["monochrome", "순수 흑백"],
] as const;

function SignalModeCard({ engine, signalMode }: { engine: Engine; signalMode: string }) {
  const { client, busy, mutate } = engine;
  return (
    <Card className="border-border bg-card py-5">
      <CardHeader>
        <CardTitle className="text-base">차트 시그널 색</CardTitle>
        <CardDescription>
          차트의 신호색을 고릅니다. 코발트 포인트가 기본이고 순수 흑백은 신호까지 흑백 톤으로 그립니다. 선택은 이
          기기에 저장됩니다.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-row flex-wrap gap-2">
        {signalOptions.map(([mode, label]) => (
          <Button
            key={mode}
            size="sm"
            variant={signalMode === mode ? "default" : "outline"}
            aria-pressed={signalMode === mode}
            disabled={busy}
            onPress={() =>
              mutate(() => client.setSignalMode({ mode }), "차트 시그널 색을 저장했습니다.")
            }
          >
            {label}
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}

export function GrowthLab({
  snapshot,
  engine,
  compiler,
  sourceSync,
  healthConnect,
  githubClientId,
}: {
  snapshot: AppSnapshot;
  engine: Engine;
  compiler: CompilerController;
  sourceSync: SourceSyncController;
  healthConnect?: HealthConnectConnector;
  githubClientId?: string;
}) {
  const { client, busy, mutate } = engine;
  const palette = useChartPalette();
  const [loaded, setLoaded] = useState<{ at: AppSnapshot; payload: CompilerPayload }>();
  const [result, setResult] = useState<string>();
  const payload = loaded?.at === snapshot ? loaded.payload : undefined;
  const github = snapshot.sources.some((m) => m.source === "github" && m.connected);

  function submit(allowed: boolean) {
    const artifactJson = JSON.stringify(compileExample(allowed, new Date()));
    void engine.run(
      () => client.submitCompiledArtifact({ artifactJson }),
      (value) => {
        engine.setSnapshot(value.snapshot);
        setResult(
          `${allowed ? "허용 위젯" : "제한 위젯"} · ${value.accepted ? "제안 등록됨" : "등록 거부됨"}${value.retried ? " (재시도)" : ""}${value.errors.length ? `\n${value.errors.join("\n")}` : ""}`,
        );
      },
    );
  }

  return (
    <View className="gap-4">
      <Card className="border-border bg-card py-5">
        <CardHeader>
          <CardTitle className="text-base">데이터 소스 연결</CardTitle>
          <CardDescription>
            샘플로 먼저 시험하거나 실제 기록을 연결합니다. 실제 연결은 직접 선택할 때만 계정·건강 데이터
            접근 권한을 요청합니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="gap-4">
          {sourceDefs.map(([key, title], index) => {
            const metrics = snapshot.sources.filter((metric) => metric.source === key);
            const connected = metrics.some((metric) => metric.connected);
            return (
              <View key={key} className="gap-2.5">
                {index > 0 && <Separator />}
                <SourceRow
                  sourceKey={key}
                  title={title}
                  channel={sourceDefs[index][2]}
                  snapshot={snapshot}
                  healthConnect={healthConnect}
                  githubClientId={githubClientId}
                  actions={{
                    syncing: sourceSync.syncing,
                    sync: sourceSync.sync,
                    connectSample: () =>
                      mutate(
                        () =>
                          connected
                            ? client.disconnectSource({ source: key })
                            : client.connectSource({ source: key, seedDays: 7 }),
                        `${title} ${connected ? "연결을 해제했습니다." : "샘플을 연결했습니다."}`,
                      ),
                    disconnectReal: () =>
                      mutate(async () => {
                        const settings = snapshot.sourceSettings.find((item) => item.source === key);
                        await client.updateSourceSettings({
                          source: key,
                          realData: false,
                          account: "",
                          token: "",
                          repos: [],
                          syncDays: settings?.syncDays ?? 30,
                          autoSync: settings?.autoSync ?? true,
                        });
                        return client.disconnectSource({ source: key });
                      }, `${title} 실제 연결을 해제했습니다.`),
                    saveGithub: async (input) => {
                      const next = await mutate(
                        () => client.updateSourceSettings(input),
                        `${title} 실제 연결 설정을 저장했습니다.`,
                      );
                      return next?.sourceSettings.find((item) => item.source === key);
                    },
                  }}
                />
              </View>
            );
          })}
        </CardContent>
      </Card>
      <Card className="border-border bg-card py-5">
        <CardHeader>
          <CardTitle className="text-base">4단계 성장 시뮬레이터</CardTitle>
          <CardDescription>
            {`현재 Stage ${snapshot.evolutionStage} · 사건을 추가한 뒤 인박스에서 점선 드래프트 제안과 변경 내용을 확인하세요.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="gap-3">
          {events.map(([stage, label, eventKind]) => (
            <View key={eventKind} className="flex-row flex-wrap items-center gap-2">
              <Badge variant="outline">{`Stage ${stage}`}</Badge>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onPress={() =>
                  mutate(
                    () => client.simulateGrowthEvent({ eventKind }),
                    `${label} 평가를 마쳤습니다.`,
                  )
                }
              >
                {label}
              </Button>
            </View>
          ))}
          {snapshot.lastTriggers.map((trigger, i) => (
            <Text
              key={`${trigger.kind}:${i}`}
              className="text-xs text-muted-foreground"
            >{`${trigger.fired ? "발생" : "대기"} · ${trigger.reason}`}</Text>
          ))}
        </CardContent>
      </Card>
      <CompilerSettingsCard compiler={compiler} />
      <Card className="border-border bg-card py-5">
        <CardHeader>
          <CardTitle className="text-base">컴파일러에 전달되는 정보</CardTitle>
          <CardDescription>
            원시 기록 대신 연결된 지표 요약과 적용 중인 정책을 확인합니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="gap-3">
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            disabled={busy}
            onPress={() =>
              engine.run(
                () => client.getCompilerPayload({}),
                (value) => setLoaded({ at: snapshot, payload: value }),
              )
            }
          >
            전달 범위 확인
          </Button>
          {payload && (
            <View className="gap-2 rounded-lg border border-border bg-muted p-3">
              <View className="flex-row">
                <Badge
                  variant={payload.rawTelemetryIncluded ? "destructive" : "secondary"}
                >{`rawTelemetryIncluded: ${payload.rawTelemetryIncluded}`}</Badge>
              </View>
              {payload.connectedMetrics.length ? (
                payload.connectedMetrics.map((m) => (
                  <Text
                    key={m.metricKey}
                    className="text-xs text-foreground"
                  >{`${m.displayName} · ${m.metricKey} · ${m.sampleDays}일 · 7일 평균 ${m.sevenDayAvg.toFixed(1)} ${m.unit}`}</Text>
                ))
              ) : (
                <Text className="text-xs text-muted-foreground">연결된 스키마 없음</Text>
              )}
              <Text className="text-xs font-medium text-foreground">{`정책 ${payload.policyRules.length}개`}</Text>
              {payload.policyRules.map((rule, i) => (
                <Text key={i} className="text-xs text-muted-foreground">
                  {rule}
                </Text>
              ))}
            </View>
          )}
          <Separator />
          <Text className="text-xs text-muted-foreground">
            {github
              ? "허용된 제안은 인박스에 점선 카드로 추가됩니다. OS 위젯에서 산점도는 허용되지 않습니다."
              : "검증 예제에 사용할 GitHub 샘플을 먼저 연결하세요."}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !github}
              onPress={() => submit(true)}
            >
              허용 위젯 제출
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !github}
              onPress={() => submit(false)}
            >
              제한 위젯 제출
            </Button>
          </View>
          {result && <Text className="text-xs text-foreground">{result}</Text>}
        </CardContent>
      </Card>
      <Card className="border-border bg-card py-5">
        <CardHeader>
          <CardTitle className="text-base">{`학습된 사용자 정책 · ${snapshot.policies.length}`}</CardTitle>
        </CardHeader>
        <CardContent className="gap-3">
          {snapshot.policies.length ? (
            snapshot.policies.map((p) => (
              <View key={p.id} className="flex-row items-center gap-3">
                <View className="flex-1 gap-0.5">
                  <Text className="text-sm font-medium text-foreground">{p.summary}</Text>
                  <Text className="text-xs text-muted-foreground">
                    {p.relatedMetricKeys.join(" · ")}
                  </Text>
                </View>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  accessibilityLabel={`${p.summary} 정책 삭제`}
                  onPress={() =>
                    mutate(
                      () => client.removeUserPolicy({ policyId: p.id }),
                      "정책을 삭제했습니다.",
                    )
                  }
                >
                  삭제
                </Button>
              </View>
            ))
          ) : (
            <Text className="text-xs text-muted-foreground">
              인박스에서 저장한 목표와 예외가 여기에 나타납니다.
            </Text>
          )}
        </CardContent>
      </Card>
      <SignalModeCard engine={engine} signalMode={snapshot.signalMode} />
    </View>
  );
}
