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
  useUnikitTheme,
  type UnikitColorScheme,
} from "@unikit-bridge/ui";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  Pressable,
  Text,
  View,
} from "@unikit-bridge/ui/primitives";
import { ChartCircle, ChartSurface } from "@unikit-bridge/ui/chart";
import { measurement } from "@one/core-client/metricDisplay";
import type { HealthConnectConnector } from "@one/core-client/sources";
import {
  resolveChartPalette,
  SIGNAL_MODE_OPTIONS,
  signalModeLabel,
  useChartPalette,
} from "../primitives/palette";
import type { Engine } from "../useEngine";
import type { CompilerController } from "../useCompiler";
import type { SourceSyncController } from "../useSourceSync";
import { compileExample } from "./compileExample";
import { CompilerSettingsCard } from "./CompilerSettings";
import { DailySourcePanel } from "./DailyQuickLog";
import { SourceRow } from "./SourceConnect";
import { ApiConnections } from "./ApiPermission";
import { Security, securityEntries } from "./Security";
import { UsageSource } from "./UsageSource";

const sourceDefs = [
  ["github", "GitHub", "커밋과 병합된 PR"],
  ["health_connect", "Health Connect", "Android 걸음 수와 수면"],
  ["healthkit", "HealthKit", "iPhone 걸음 수와 수면"],
] as const;

const events = [
  ["초기 유입", "새 저장소 커밋 유입", "new_repo"],
  ["14일 누적", "14일 누적 · 교차 분석", "advance_maturity_14d"],
  ["이상 징후", "수면 급락 · 이상치 주입", "inject_anomaly"],
  ["월간 회고", "월간 회고 뷰 합성", "compile_monthly_report"],
] as const;

const themeOptions: ReadonlyArray<readonly [UnikitColorScheme, string, string]> = [
  ["light", "라이트", "밝은 바탕"],
  ["dark", "다크", "어두운 바탕"],
];

function AppearanceCard({ engine, signalMode }: { engine: Engine; signalMode: string }) {
  const { client, busy, mutate } = engine;
  const { colorScheme, setColorScheme } = useUnikitTheme();
  const activeScheme: UnikitColorScheme = colorScheme === "dark" ? "dark" : "light";

  return (
    <View className="gap-4">
      <Card className="border-border bg-card py-5">
        <CardHeader>
          <CardTitle className="text-base">화면 테마</CardTitle>
          <CardDescription>
            앱 전체의 밝기를 선택합니다. 선택한 테마는 이 기기에 저장됩니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex-row flex-wrap gap-2">
          {themeOptions.map(([scheme, label, desc]) => {
            const active = activeScheme === scheme;
            return (
              <Button
                key={scheme}
                size="sm"
                variant={active ? "default" : "outline"}
                accessibilityRole="button"
                accessibilityLabel={`${label} 테마 (${desc})`}
                aria-pressed={active}
                onPress={() => setColorScheme(scheme)}
              >
                {label}
              </Button>
            );
          })}
        </CardContent>
      </Card>
      <Card className="border-border bg-card py-5">
        <CardHeader>
          <CardTitle className="text-base">기본 차트 색상</CardTitle>
          <CardDescription>
            그래프와 링의 강조 색상을 고릅니다. 선택한 색상은 이 기기에 저장됩니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex-row flex-wrap gap-2">
          {SIGNAL_MODE_OPTIONS.map(({ mode, label }) => {
            const swatch = resolveChartPalette(activeScheme, mode).signal;
            return (
              <Button
                key={mode}
                size="sm"
                variant={signalMode === mode ? "default" : "outline"}
                accessibilityRole="button"
                accessibilityLabel={`${label} 차트 색상`}
                aria-pressed={signalMode === mode}
                disabled={busy}
                onPress={() =>
                  mutate(() => client.setSignalMode({ mode }), "차트 포인트 색상을 저장했습니다.")
                }
              >
                <ChartSurface width={10} height={10}>
                  <ChartCircle cx={5} cy={5} r={4.5} fill={swatch} />
                </ChartSurface>
                {label}
              </Button>
            );
          })}
        </CardContent>
      </Card>
    </View>
  );
}

export function GrowthLab({
  isDesktop,
  page,
  open,
  snapshot,
  engine,
  compiler,
  sourceSync,
  healthConnect,
  githubClientId,
}: {
  isDesktop: boolean;
  page?: string;
  open: (page?: string) => void;
  snapshot: AppSnapshot;
  engine: Engine;
  compiler: CompilerController;
  sourceSync: SourceSyncController;
  healthConnect?: HealthConnectConnector;
  githubClientId?: string;
}) {
  const { client, busy, mutate } = engine;
  const palette = useChartPalette();
  const { colorScheme } = useUnikitTheme();
  const [loaded, setLoaded] = useState<{ at: AppSnapshot; payload: CompilerPayload }>();
  const [showTools, setShowTools] = useState(false);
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
          `${allowed ? "허용 위젯" : "제한 위젯"} · ${value.accepted ? "인박스에 추가됨" : "거부됨"}${value.retried ? " (재시도)" : ""}${value.errors.length ? `\n${value.errors.join("\n")}` : ""}`,
        );
      },
    );
  }

  const sources = [
    ["daily", "일상 기록", "물 마시기 · 독서 · 집중 · 커피 · 습관"],
    ["usage", "API 사용량", "일일 비용과 AI 잔여 한도"],
    ...sourceDefs,
  ] as const;
  const credentials = securityEntries(snapshot, compiler.state?.settings);
  const savedCount = new Set(
    [
      ...Object.values(snapshot.credentials),
      ...credentials.map((entry) => entry.credential),
    ].filter(Boolean),
  ).size;
  const groups = [
    {
      title: "AI 디자인",
      rows: [
        {
          id: "ai",
          name: "AI 연결",
          hint: compiler.state?.ready
            ? `${
                compiler.state.settings.mode === "managed"
                  ? "One 베타 AI"
                  : compiler.state.settings.mode === "byok"
                    ? "클라우드 API"
                    : "개인 서버"
              } · ${compiler.state.settings.model}`
            : "미연결 · 기기 프리셋 사용 중",
          state: compiler.state?.ready ? "연결됨" : "연결하기",
          active: Boolean(compiler.state?.ready),
        },
      ],
    },
    {
      title: "데이터 연결",
      rows: sources
        .filter(
          ([id]) =>
            id !== "healthkit" ||
            !healthConnect ||
            snapshot.sources.some((s) => s.source === id && s.connected),
        )
        .map(([id, name, hint]) => {
          const setting = snapshot.sourceSettings.find((s) => s.source === id);
          const linked = snapshot.sources.some((s) => s.source === id && s.connected);
          const state = !linked
            ? id === "healthkit" || (id === "health_connect" && !healthConnect)
              ? "샘플만 가능"
              : "연결하기"
            : id === "daily"
              ? "사용 중"
              : !setting?.realData
                ? "샘플"
                : id === "usage"
                  ? setting.token
                    ? "OpenRouter"
                    : "직접 입력"
                  : "연결됨";
          return { id, name, hint, state, active: linked };
        }),
    },
    {
      title: "환경설정",
      rows: [
        {
          id: "security",
          name: "보안",
          hint: "API 키와 로그인 인증 관리",
          state: savedCount ? `인증 ${savedCount}개` : "등록하기",
          active: undefined,
        },
        {
          id: "appearance",
          name: "화면",
          hint: "라이트·다크 테마와 차트 포인트 색상",
          state: `${colorScheme === "dark" ? "다크" : "라이트"} · ${signalModeLabel(snapshot.signalMode)}`,
          active: undefined,
        },
        {
          id: "rules",
          name: "목표와 예외",
          hint: "저장된 목표값과 예외 기록 규칙",
          state: `${snapshot.policies.length}개`,
          active: undefined,
        },
        {
          id: "advanced",
          name: "개인정보 및 고급",
          hint: "AI에 전달되는 요약 정보 확인",
          state: "",
          active: undefined,
        },
      ],
    },
  ];

  if (!page) {
    return (
      <View className="w-full max-w-2xl self-center gap-6">
        {groups.map((group) => (
          <View key={group.title} className="gap-2">
            <Text className="px-1 text-xs font-semibold text-muted-foreground">{group.title}</Text>
            <View className="overflow-hidden rounded-2xl border border-border bg-card">
              {group.rows.map(({ id, name, hint, state, active }, i) => (
                <View key={id}>
                  {i > 0 && <Separator />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${name} ${state}`}
                    onPress={() => open(id)}
                    className="flex-row items-center gap-3 px-5 py-4"
                  >
                    {active !== undefined && (
                      <ChartSurface width={8} height={8}>
                        <ChartCircle
                          cx={4}
                          cy={4}
                          r={3.5}
                          fill={active ? palette.signal : palette.border}
                        />
                      </ChartSurface>
                    )}
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text className="text-base font-medium text-foreground">{name}</Text>
                      {!!hint && <Text className="text-xs text-muted-foreground">{hint}</Text>}
                    </View>
                    {!!state && <Text className="text-sm text-muted-foreground">{state}</Text>}
                    <ChevronRightIcon className="size-4 text-muted-foreground" />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View className="w-full max-w-2xl self-center gap-4">
      {isDesktop && (
        <View className="hidden flex-row md:flex">
          <Button size="sm" variant="ghost" onPress={() => open()}>
            <ArrowLeftIcon className="size-4 text-foreground" />
            설정
          </Button>
        </View>
      )}
      {page === "security" && (
        <>
          <Security engine={engine} entries={credentials} open={open} />
          <ApiConnections engine={engine} />
        </>
      )}
      {page === "ai" && <CompilerSettingsCard compiler={compiler} snapshot={snapshot} />}
      {sources.some(([key]) => key === page) && (
        <Card className="border-border bg-card py-5">
          <CardContent className="gap-4">
            {page === "daily" && <DailySourcePanel snapshot={snapshot} engine={engine} />}
            {page === "usage" && (
              <UsageSource engine={engine} sync={sourceSync} ai={compiler.state?.settings} />
            )}
            {sourceDefs.map(([key, title], index) => {
              if (key !== page) return null;
              const metrics = snapshot.sources.filter((metric) => metric.source === key);
              const connected = metrics.some((metric) => metric.connected);
              return (
                <View key={key} className="gap-2.5">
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
                          const settings = snapshot.sourceSettings.find(
                            (item) => item.source === key,
                          );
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
      )}
      {page === "advanced" && (
        <>
          <Card className="border-border bg-card py-5">
            <CardHeader>
              <CardTitle className="text-base">AI에 전달되는 요약 정보</CardTitle>
              <CardDescription>
                AI 연결을 사용할 때에도 원본 일일 기록이나 토큰은 외부로 나가지 않습니다. 아래
                버튼을 눌러 실제 전달되는 지표 요약을 확인할 수 있어요.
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
                    <Badge variant={payload.rawTelemetryIncluded ? "destructive" : "secondary"}>
                      {payload.rawTelemetryIncluded
                        ? "원본 기록 포함됨"
                        : "요약 통계만 전송 (원본 제외)"}
                    </Badge>
                  </View>
                  {payload.connectedMetrics.length ? (
                    payload.connectedMetrics.map((m) => (
                      <Text
                        key={m.metricKey}
                        className="text-xs text-foreground"
                      >{`${m.displayName} · ${m.sampleDays}일 · 7일 평균 ${measurement(m.sevenDayAvg, m.unit)}`}</Text>
                    ))
                  ) : (
                    <Text className="text-xs text-muted-foreground">연결된 지표 없음</Text>
                  )}
                  <Text className="text-xs font-medium text-foreground">{`적용 중인 규칙 ${payload.policyRules.length}개`}</Text>
                  {payload.policyRules.map((rule, i) => (
                    <Text key={i} className="text-xs text-muted-foreground">
                      {rule}
                    </Text>
                  ))}
                </View>
              )}
            </CardContent>
          </Card>

          <View className="gap-3">
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              onPress={() => setShowTools(!showTools)}
            >
              {showTools ? "개발자 진단 도구 접기" : "개발자 진단 도구"}
              {showTools ? (
                <ChevronUpIcon className="size-4 text-foreground" />
              ) : (
                <ChevronDownIcon className="size-4 text-foreground" />
              )}
            </Button>
            {showTools && (
              <Card className="border-border bg-card py-5">
                <CardHeader>
                  <CardTitle className="text-base">인박스 제안 시뮬레이션</CardTitle>
                  <CardDescription>
                    샘플 사건을 발생시키거나 제안 규칙 검증을 실행해 인박스 동작을 확인합니다.
                  </CardDescription>
                </CardHeader>
                <CardContent className="gap-3">
                  {events.map(([badge, label, eventKind]) => (
                    <View key={eventKind} className="flex-row flex-wrap items-center gap-2">
                      <Badge variant="outline">{badge}</Badge>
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
                    >{`${trigger.fired ? "제안 생성됨" : "대기"} · ${trigger.reason}`}</Text>
                  ))}
                  <Separator />
                  <Text className="text-xs text-muted-foreground">
                    {github
                      ? "허용된 제안은 인박스에 추가되며, 홈 화면 위젯에서 지원하지 않는 차트는 자동으로 걸러집니다."
                      : "검증 예제에 사용할 GitHub 샘플을 먼저 연결하세요."}
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || !github}
                      onPress={() => submit(true)}
                    >
                      허용 위젯 검증
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !github}
                      onPress={() => submit(false)}
                    >
                      제한 위젯 검증
                    </Button>
                  </View>
                  {result && <Text className="text-xs text-foreground">{result}</Text>}
                </CardContent>
              </Card>
            )}
          </View>
        </>
      )}
      {page === "rules" && (
        <Card className="border-border bg-card py-5">
          <CardHeader>
            <CardTitle className="text-base">{`목표와 예외 · ${snapshot.policies.length}`}</CardTitle>
            <CardDescription>
              위젯에서 설정한 목표값이나 예외 사유가 이곳에 저장됩니다.
            </CardDescription>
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
                    accessibilityLabel={`${p.summary} 규칙 삭제`}
                    onPress={() =>
                      mutate(
                        () => client.removeUserPolicy({ policyId: p.id }),
                        "규칙을 삭제했습니다.",
                      )
                    }
                  >
                    삭제
                  </Button>
                </View>
              ))
            ) : (
              <Text className="text-xs text-muted-foreground">
                인박스나 위젯에서 저장한 목표와 예외가 여기에 나타납니다.
              </Text>
            )}
          </CardContent>
        </Card>
      )}
      {page === "appearance" && <AppearanceCard engine={engine} signalMode={snapshot.signalMode} />}
    </View>
  );
}
