import { useState } from "react";
import type { AppSnapshot, CompilerPayload } from "@one/core-client/contract";
import {
  Badge,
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
import { resolveChartPalette, SIGNAL_MODE_OPTIONS, signalModeLabel } from "../primitives/palette";
import { OneIcon, type IconName } from "../primitives/OneIcon";
import type { Engine } from "../useEngine";
import type { CompilerController } from "../useCompiler";
import type { SourceSyncController } from "../useSourceSync";
import { compileExample } from "./compileExample";
import { CompilerSettingsCard } from "./CompilerSettings";
import { DailySourcePanel } from "./DailyQuickLog";
import { SourceRow } from "./SourceConnect";
import { githubStatus } from "../sourceText";
import { ApiConnections } from "./ApiPermission";
import { Security, securityEntries } from "./Security";
import { UsageSource } from "./UsageSource";
import { ConnectedWidget } from "./ConnectedWidget";
import { Button, Input } from "../primitives/Controls";
import { Reveal } from "../primitives/Reveal";
import { matchesSetting } from "./setup";
import { CodexConnection, useCodex } from "./CodexConnection";
import { SubscriptionQuota } from "./SubscriptionQuota";

const settingsIcons: Record<string, IconName> = {
  codex: "chat",
  ai: "lab",
  daily: "habit",
  usage: "usage",
  subscriptions: "usage",
  github: "github",
  healthkit: "health",
  health_connect: "health",
  security: "security",
  appearance: "appearance",
  rules: "rules",
  advanced: "advanced",
};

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
  const { client, busy } = engine;
  const { colorScheme, setColorScheme } = useUnikitTheme();
  const activeScheme: UnikitColorScheme = colorScheme === "dark" ? "dark" : "light";

  return (
    <View className="gap-4">
      <Card className="border-border bg-card py-5">
        <CardHeader>
          <CardTitle className="text-base">화면 테마</CardTitle>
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
                onPress={() => engine.run(() => client.setSignalMode({ mode }), engine.setSnapshot)}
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
  page,
  request,
  go,
  open,
  snapshot,
  engine,
  compiler,
  sourceSync,
  healthConnect,
  healthKit,
  githubClientId,
  openVerification,
}: {
  page?: string;
  request?: string;
  go: (tab: string, id?: string) => void;
  open: (page?: string) => void;
  snapshot: AppSnapshot;
  engine: Engine;
  compiler: CompilerController;
  sourceSync: SourceSyncController;
  healthConnect?: HealthConnectConnector;
  healthKit?: HealthConnectConnector;
  githubClientId?: string;
  openVerification?: (url: string) => Promise<unknown>;
}) {
  const { client, busy, mutate } = engine;
  const [search, setSearch] = useState("");
  const [wide, setWide] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const login = useCodex();
  const { colorScheme } = useUnikitTheme();
  const [loaded, setLoaded] = useState<{ at: AppSnapshot; payload: CompilerPayload }>();
  const [showTools, setShowTools] = useState(false);
  const [failedSource, setFailedSource] = useState<string>();
  const [result, setResult] = useState<string>();
  const payload = loaded?.at === snapshot ? loaded.payload : undefined;
  const github = snapshot.sources.some((m) => m.source === "github" && m.connected);
  const view = page === "health_connect" && !healthConnect && healthKit ? "healthkit" : page;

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
    ["usage", "API 사용량", "OpenRouter 키 한도와 일일 비용"],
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
      title: "AI 연결",
      rows: [
        ...(login
          ? [
              {
                id: "codex",
                name: "ChatGPT",
                hint: "Codex 코덱스 로그인 계정 연결 모델 선택",
                state:
                  login.status === "ready"
                    ? login.model
                    : login.status === "pending"
                      ? "승인 대기"
                      : login.status === "off"
                        ? "로그인"
                        : login.status === "loading"
                          ? "확인 중"
                          : "확인 필요",
                active: login.status === "ready",
              },
            ]
          : []),
        {
          id: "ai",
          name: "베타 AI 및 서버",
          hint: compiler.state?.ready
            ? `${
                compiler.state.settings.mode === "managed"
                  ? "One 베타 AI"
                  : compiler.state.settings.mode === "byok"
                    ? "클라우드 API"
                    : "개인 서버"
              } · ${compiler.state.settings.model}`
            : "무료 베타 개인 서버 클라우드 API",
          state: compiler.state?.ready ? "연결됨" : "",
          active: Boolean(compiler.state?.ready),
        },
      ],
    },
    {
      title: "데이터 연결",
      collapsible: true,
      rows: [
        {
          id: "subscriptions",
          name: "AI 구독 한도",
          hint: "Codex · Gemini Code Assist · Claude Code",
          state: "",
          active: undefined,
        },
        ...sources
          .filter(([id]) => {
            const linked = snapshot.sources.some((s) => s.source === id && s.connected);
            if (id === "health_connect") return Boolean(healthConnect) || linked;
            if (id === "healthkit") return Boolean(healthKit) || linked;
            return true;
          })
          .map(([id, name, hint]) => {
            const setting = snapshot.sourceSettings.find((s) => s.source === id);
            const linked = snapshot.sources.some((s) => s.source === id && s.connected);
            const status = githubStatus(setting);
            const connector =
              id === "healthkit" ? healthKit : id === "health_connect" ? healthConnect : undefined;
            const state = !linked
              ? (id === "health_connect" || id === "healthkit") && !connector
                ? "샘플만 가능"
                : id === "github" && githubClientId
                  ? "로그인"
                  : ""
              : id === "daily"
                ? "사용 중"
                : !setting?.realData
                  ? "샘플"
                  : id === "usage"
                    ? setting.token
                      ? "OpenRouter"
                      : "직접 입력"
                    : "연결됨";
            return {
              id,
              name,
              hint:
                id === "github" && !setting?.realData
                  ? githubClientId
                    ? "로그인 또는 사용자명으로 연결"
                    : "사용자명으로 공개 저장소 연결"
                  : hint,
              state: status?.label ?? state,
              active: linked && !status?.failed,
            };
          }),
      ],
    },
    {
      title: "환경설정",
      rows: [
        {
          id: "security",
          name: "보안",
          hint: "API 키와 로그인 인증 관리",
          state: savedCount ? `인증 ${savedCount}개` : "",
          active: undefined,
        },
        {
          id: "appearance",
          name: "화면",
          hint: `라이트·다크 테마와 차트 포인트 색상 ${signalModeLabel(snapshot.signalMode)}`,
          state: colorScheme === "dark" ? "다크" : "라이트",
          active: undefined,
        },
        {
          id: "rules",
          name: "목표와 예외",
          hint: "저장된 목표값과 예외 기록 규칙",
          state: snapshot.policies.length ? `${snapshot.policies.length}개` : "",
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
    const results = groups
      .map((group) => ({ ...group, rows: group.rows.filter((row) => matchesSetting(search, row)) }))
      .filter((group) => group.rows.length);
    const split = wide && results.length > 1;
    const columns = split ? [results.slice(0, -1), results.slice(-1)] : [results];
    return (
      <View className="w-full self-center gap-4" onLayout={({ width }) => setWide(width >= 552)}>
        <View className="flex-row items-center gap-2">
          <Input
            className="flex-1 rounded-xl bg-card"
            accessibilityLabel="설정 검색"
            placeholder="설정 검색"
            value={search}
            onChangeText={setSearch}
            maxLength={100}
          />
          {!!search && (
            <Button size="sm" variant="ghost" onPress={() => setSearch("")}>
              지우기
            </Button>
          )}
        </View>
        {!results.length && (
          <Text className="text-sm text-muted-foreground">검색 결과가 없어요.</Text>
        )}
        <View
          key={split ? "wide" : "narrow"}
          className={split ? "-mx-2 flex-row items-start" : "gap-4"}
        >
          {columns.map((column, index) => (
            <View key={index} className={split ? "w-1/2 gap-4 px-2" : "gap-4"}>
              {column.map((group) => (
                <View key={group.title} className="gap-2">
                  {group.collapsible && !search.trim() && !wide ? (
                    <Pressable
                      accessibilityRole="button"
                      aria-expanded={showSources}
                      onPress={() => setShowSources(!showSources)}
                      className="flex-row items-center gap-3 border-b border-border px-1 py-2"
                    >
                      <OneIcon name="usage" tone="foreground" />
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text className="text-base font-medium text-foreground">데이터 연결</Text>
                        <Text className="text-xs text-muted-foreground">
                          {showSources ? "접기" : "일상 · API · GitHub · 건강"}
                        </Text>
                      </View>
                      {showSources ? (
                        <ChevronUpIcon className="size-4 text-muted-foreground" />
                      ) : (
                        <ChevronDownIcon className="size-4 text-muted-foreground" />
                      )}
                    </Pressable>
                  ) : (
                    <Text className="px-1 text-xs font-semibold text-muted-foreground">
                      {group.title}
                    </Text>
                  )}
                  {(!group.collapsible || showSources || wide || !!search.trim()) && (
                    <Reveal
                      trigger={!!group.collapsible && showSources && !search && !wide}
                      className="border-b border-border"
                    >
                      {group.rows.map(({ id, name, state, active }, i) => (
                        <View key={id}>
                          {i > 0 && <Separator />}
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${name} ${state}`.trim()}
                            onPress={() => open(id)}
                            className="min-h-12 flex-row items-center gap-3 px-1 py-2"
                          >
                            <OneIcon
                              name={settingsIcons[id] ?? "lab"}
                              tone={active ? "signal" : "foreground"}
                            />
                            <Text className="min-w-0 flex-1 text-base font-medium text-foreground">
                              {name}
                            </Text>
                            {!!state && (
                              <Text className="max-w-36 text-right text-sm text-muted-foreground">
                                {state}
                              </Text>
                            )}
                            <ChevronRightIcon className="size-4 text-muted-foreground" />
                          </Pressable>
                        </View>
                      ))}
                    </Reveal>
                  )}
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View className="w-full max-w-2xl self-center gap-4">
      {view === "security" && (
        <>
          <Security engine={engine} entries={credentials} open={open} />
          <ApiConnections engine={engine} />
        </>
      )}
      {view === "subscriptions" && <SubscriptionQuota engine={engine} go={go} request={request} />}
      {view === "codex" &&
        (login ? (
          <>
            <CodexConnection busy={busy} />
            {client.codexQuota && (
              <Button variant="outline" onPress={() => open("subscriptions")}>
                AI 구독 한도
              </Button>
            )}
          </>
        ) : (
          <Text className="text-sm text-muted-foreground">
            ChatGPT 로그인은 Android에서 지원합니다.
          </Text>
        ))}
      {view === "ai" && <CompilerSettingsCard compiler={compiler} snapshot={snapshot} />}
      {sources.some(([key]) => key === view) && (
        <Card className="border-border bg-card py-5">
          <CardContent className="gap-4">
            {view === "daily" && <DailySourcePanel snapshot={snapshot} engine={engine} />}
            {view === "usage" && (
              <UsageSource engine={engine} sync={sourceSync} ai={compiler.state?.settings} />
            )}
            {sourceDefs.map(([key, title], index) => {
              if (key !== view) return null;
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
                    healthKit={healthKit}
                    githubClientId={githubClientId}
                    openVerification={openVerification}
                    actions={{
                      syncing: sourceSync.syncing,
                      sync: async (source) => {
                        const result = await sourceSync.sync(source);
                        setFailedSource(result.outcome !== "accepted" ? source : undefined);
                        return result;
                      },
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
                        const next = await engine.run(
                          () => client.updateSourceSettings(input),
                          engine.setSnapshot,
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
      {request === "selection" && (
        <Text className="text-sm text-muted-foreground">
          연결한 뒤 만들기로 돌아가면 작성한 요청을 다시 보낼 수 있어요.
        </Text>
      )}
      {request !== "grid" &&
        request !== "selection" &&
        (view === "github" ||
          view === "usage" ||
          view === "health_connect" ||
          view === "healthkit" ||
          view === "daily") &&
        failedSource !== view &&
        !githubStatus(snapshot.sourceSettings.find((s) => s.source === view))?.failed &&
        sourceSync.syncing !== view &&
        snapshot.sources.some((m) => m.source === view && m.connected) && (
          <ConnectedWidget
            source={view}
            request={request}
            snapshot={snapshot}
            engine={engine}
            go={go}
          />
        )}
      {view === "advanced" && (
        <>
          <Card className="border-border bg-card py-5">
            <CardHeader>
              <CardTitle className="text-base">AI에 전달되는 요약 정보</CardTitle>
              <CardDescription>
                지표 요약에는 원본 기록과 인증 정보가 포함되지 않아요.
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
      {view === "rules" && (
        <Card className="border-border bg-card py-5">
          <CardHeader>
            <CardTitle className="text-base">{`목표와 예외 · ${snapshot.policies.length}`}</CardTitle>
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
              <Text className="text-xs text-muted-foreground">저장한 목표와 예외가 없어요.</Text>
            )}
          </CardContent>
        </Card>
      )}
      {view === "appearance" && <AppearanceCard engine={engine} signalMode={snapshot.signalMode} />}
    </View>
  );
}
