import { useEffect, useRef, useState } from "react";
import { Button, Input } from "../primitives/Controls";
import { Badge, Card, CardContent, Switch } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import {
  authorizeDevice,
  authorizeBrowser,
  oauthTargets,
  storedPlan,
  executePlan,
  planSources,
  packInputs,
  refreshApi,
  type ApiPlan,
  type ApiProposal,
} from "@one/core-client/api";
import {
  applyRegistry,
  configuredClient,
  discoverOAuth,
  resolveClientId,
} from "@one/core-client/oauthClients";
import { sealForPreview, unavailable } from "@one/core-client/security";
import type {
  ApiWidgetInput,
  AppSnapshot,
  CompilerSettings,
  HydratedArtifact,
} from "@one/core-client/contract";
import type { Engine } from "../useEngine";
import { RegistrationCode } from "../primitives/RegistrationCode";
import { CredentialField, securityEntries } from "./Security";

const periods = new Map([
  [0, "수동"],
  [120, "2시간"],
  [360, "6시간"],
  [1440, "하루"],
]);
export const reductions = { single: "", sum: "합계", avg: "평균", min: "최솟값", max: "최댓값" };
export type ApiDraft = Omit<ApiWidgetInput, "apply">;

type OpenVerification = (url: string) => Promise<unknown>;
const variables = "ABCD";
const operators = { add: "+", subtract: "−", multiply: "×", divide: "÷" };
function formula(plan: ApiPlan) {
  return plan.combine?.reduce(
    (acc, step, i) => `${i ? `(${acc})` : acc} ${operators[step.op]} ${variables[i + 1]}`,
    "A",
  );
}

function DiscoverLogin({
  source,
  redirectUri,
  resolve,
}: {
  source: ApiPlan;
  redirectUri?: string;
  resolve: (plan: ApiPlan) => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  async function discover() {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setPending(true);
    setError("");
    try {
      const plan = await discoverOAuth(source, { redirectUri, signal: request.signal });
      if (!request.signal.aborted) resolve(plan);
    } catch {
      if (!request.signal.aborted)
        setError(
          "로그인 정보를 찾지 못했습니다. 공식 권한 요청 주소와 토큰 주소를 AI와 확인하세요.",
        );
    } finally {
      controller.current = undefined;
      setPending(false);
    }
  }
  return (
    <View className="gap-2">
      <Text className="text-xs text-foreground">인증 서버 · {source.oauth?.issuer}</Text>
      <Text className="text-xs text-muted-foreground">
        공개된 로그인 주소만 확인합니다. 아직 앱을 등록하거나 로그인하지 않습니다.
      </Text>
      <Button
        size="sm"
        variant="outline"
        onPress={pending ? () => controller.current?.abort() : discover}
      >
        {pending ? "확인 중 · 취소" : "로그인 정보 확인"}
      </Button>
      {!!error && <Text className="text-sm text-destructive">{error}</Text>}
    </View>
  );
}

function OAuthGrant({
  client,
  source,
  value,
  setValue,
  openVerification,
  disabled,
}: {
  client: Engine["client"];
  source: ApiPlan;
  value: string;
  setValue: (value: string) => void;
  openVerification?: OpenVerification;
  disabled: boolean;
}) {
  const browser = client.browserOAuth;
  const redirectUri = browser?.redirectUri;
  const known = configuredClient(source, { redirectUri });
  const [manual, setManual] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [id, setId] = useState("");
  const targets = oauthTargets(source);
  const [confirmed, setConfirmed] = useState<ReturnType<typeof oauthTargets>>();
  const approved = !targets.crossHost || JSON.stringify(confirmed) === JSON.stringify(targets);
  const [challenge, setChallenge] = useState<{ url: string; code: string }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  async function start() {
    if (controller.current || !approved || disabled || (targets.browser && !browser)) return;
    const request = new AbortController();
    controller.current = request;
    setPending(true);
    setError("");
    try {
      const deps = { signal: request.signal, confirmedTargets: confirmed };
      let clientId = id.trim();
      if (!manual) {
        setResolving(true);
        try {
          clientId = await resolveClientId(source, {
            ...deps,
            redirectUri,
            cache: client.publicClients,
          });
        } finally {
          setResolving(false);
        }
      }
      if (request.signal.aborted) return;
      const sealed =
        targets.browser && browser
          ? await authorizeBrowser(source, clientId, browser, deps)
          : await authorizeDevice(source, clientId, setChallenge, deps);
      if (!request.signal.aborted) setValue(sealed);
    } catch (cause) {
      if (!request.signal.aborted)
        setError(cause instanceof Error ? cause.message : "인증을 완료하지 못했습니다.");
    } finally {
      controller.current = undefined;
      setChallenge(undefined);
      setPending(false);
    }
  }
  return (
    <View className="gap-2">
      {value ? (
        <Button size="sm" disabled={disabled} variant="outline" onPress={() => setValue("")}>
          승인 완료 · 다시 인증
        </Button>
      ) : pending ? (
        <>
          {resolving ? (
            <Text className="text-sm text-foreground">로그인 정보 확인 중…</Text>
          ) : (
            targets.browser && (
              <Text className="text-sm text-foreground">
                브라우저에서 로그인하고 권한을 승인하면 One으로 돌아옵니다.
              </Text>
            )
          )}
          {challenge && (
            <>
              <Text className="text-sm text-foreground">
                브라우저에서 다음 주소를 열고 코드를 입력하세요.
              </Text>
              <Text className="text-xs text-foreground">{challenge.url}</Text>
              <RegistrationCode
                key={challenge.code}
                code={challenge.code}
                open={openVerification && (() => openVerification(challenge.url))}
              />
            </>
          )}
          <Button size="sm" variant="outline" onPress={() => controller.current?.abort()}>
            승인 대기 중 · 취소
          </Button>
        </>
      ) : (
        <>
          {!manual && !known && (
            <Text className="text-xs text-muted-foreground">
              로그인을 누르면 서비스의 공개 설정을 확인합니다. 자동 등록을 지원하면 One을 등록하고
              공개 앱 ID를 이 기기에 보관합니다.
            </Text>
          )}
          {manual && (
            <>
              {targets.browser && (
                <>
                  <Text className="text-xs font-semibold text-foreground">
                    {browser
                      ? "서비스에 등록할 리디렉션 주소"
                      : "이 환경에서는 브라우저 로그인을 사용할 수 없습니다."}
                  </Text>
                  {browser && <RegistrationCode address={browser.redirectUri} />}
                </>
              )}
              <Text className="text-xs text-muted-foreground">
                서비스에 등록한 공개 클라이언트 ID만 입력하세요. 비밀 키는 필요하지 않습니다.
              </Text>
              <Input
                accessibilityLabel="공개 클라이언트 ID"
                placeholder="공개 client_id"
                {...{ autoCapitalize: "none", autoCorrect: false }}
                value={id}
                onChangeText={setId}
              />
            </>
          )}
          {targets.crossHost && (
            <View className="flex-row items-center gap-3">
              <Text className="flex-1 text-sm text-foreground">
                데이터와 인증 주소가 다릅니다. 모두 공식 주소인지 확인했습니다.
              </Text>
              <Switch
                className="h-6 w-10 px-1"
                accessibilityLabel="데이터와 인증 주소 모두 확인"
                checked={approved}
                onCheckedChange={(checked) => setConfirmed(checked ? targets : undefined)}
              />
            </View>
          )}
          <Button
            size="sm"
            disabled={
              disabled || (manual && !id.trim()) || !approved || (targets.browser && !browser)
            }
            onPress={start}
          >
            {targets.browser ? "브라우저로 로그인" : "기기 코드로 로그인"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onPress={() => {
              setManual(!manual);
              setError("");
              setId("");
            }}
          >
            {manual ? "자동 연결로 돌아가기" : "고급 · 직접 등록한 앱 사용"}
          </Button>
        </>
      )}
      {!!error && <Text className="text-sm text-destructive">{error}</Text>}
    </View>
  );
}

function SourceDetails({ source, index }: { source: ApiPlan; index: number }) {
  const page = source.pagination;
  const targets = source.oauth?.tokenPath ? oauthTargets(source) : undefined;
  return (
    <View className="gap-1.5">
      <Text className="text-sm font-semibold text-foreground">
        {variables[index]} · {source.baseUrl.split("/")[2]}
      </Text>
      <Text className="text-xs text-foreground">
        {source.baseUrl}
        {source.path}
      </Text>
      <Text className="text-xs text-muted-foreground">{`숫자 항목 · ${source.field} ${reductions[source.reduce]}${source.scale === 1 ? "" : ` × ${source.scale}`}${source.offset ? ` + (${source.offset})` : ""}`}</Text>
      {page && (
        <Text className="text-xs text-foreground">
          {page.start === undefined ? "커서" : `${page.start}번부터`} · {page.param} · {page.next} ·
          최대 {page.maxPages}페이지
        </Text>
      )}
      <Text className="text-xs text-muted-foreground">
        인증 ·{" "}
        {source.oauth
          ? `OAuth ${!targets ? "자동 탐색" : targets.browser ? "브라우저(PKCE)" : "기기 코드"} · ${source.oauth.scope}`
          : source.auth === "none"
            ? "없음"
            : source.auth}
      </Text>
      {targets && (
        <>
          <Text className="text-xs text-foreground">
            {targets.browser ? "권한 요청" : "코드 요청"} · {targets.startUrl}
          </Text>
          <Text className="text-xs text-foreground">토큰 발급·갱신 · {targets.tokenUrl}</Text>
          {!targets.browser && (
            <Text className="text-xs text-foreground">
              브라우저 로그인 · {targets.verification}
            </Text>
          )}
          {targets.crossHost && (
            <Text className="text-xs font-semibold text-foreground">
              접근 토큰을 받는 API · {targets.api}
            </Text>
          )}
        </>
      )}
      {Object.entries(source.headers).map(([name, value]) => (
        <Text key={name} className="text-xs text-muted-foreground">
          {name}: {value}
        </Text>
      ))}
    </View>
  );
}

export function RefreshInterval({
  minutes,
  setMinutes,
  busy,
}: {
  minutes: number;
  setMinutes: (value: number) => void;
  busy: boolean;
}) {
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium text-foreground">보드에 추가한 뒤 갱신 간격</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {[...periods].map(([n, label]) => (
          <Button
            size="sm"
            key={n}
            disabled={busy}
            aria-pressed={minutes === n}
            variant={minutes === n ? "default" : "outline"}
            onPress={() => setMinutes(n)}
          >
            {label}
          </Button>
        ))}
      </View>
    </View>
  );
}

export function ApiPermission({
  engine,
  snapshot,
  ai,
  proposal,
  external,
  openVerification,
  onPreview,
  cancel,
}: {
  engine: Engine;
  snapshot: AppSnapshot;
  ai?: CompilerSettings;
  proposal: ApiProposal;
  external: boolean;
  openVerification?: OpenVerification;
  onPreview: (item: HydratedArtifact, draft: ApiDraft) => void;
  cancel: () => void;
}) {
  const { recipeJson } = proposal;
  const [plan, setPlan] = useState(() =>
    applyRegistry(proposal.plan, { redirectUri: engine.client.browserOAuth?.redirectUri }),
  );
  function resolveSource(index: number, resolved: ApiPlan) {
    setPlan((current) =>
      index === 0
        ? { ...current, oauth: resolved.oauth }
        : {
            ...current,
            combine: current.combine?.map((step, i) =>
              i === index - 1 ? { ...step, source: resolved } : step,
            ),
          },
    );
  }
  const [minutes, setMinutes] = useState(plan.intervalMinutes);
  const sources = planSources(plan);
  const [keys, setKeys] = useState(() => sources.map(() => ""));
  const bound = sources.reduce((sum, s) => sum + (s.pagination?.maxPages ?? 1), 0);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const missing = sources.some((s, i) => s.auth !== "none" && !keys[i]?.trim());
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => request.current?.abort(), [proposal]);
  const busy = working || engine.busy;
  async function preview() {
    if (busy || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setWorking(true);
    setError("");
    try {
      const sealed = await Promise.all(
        sources.map((s, i) =>
          s.auth === "none"
            ? ""
            : s.auth === "oauth"
              ? keys[i]!
              : sealForPreview(s.baseUrl, keys[i]!),
        ),
      );
      const approved = { ...plan, intervalMinutes: minutes };
      const { value, credential } = await executePlan(
        approved,
        packInputs(plan, sealed),
        { signal },
        (rotated) => {
          if (!signal.aborted)
            setKeys((current) => current.map((key, i) => (sources[i]?.oauth ? rotated[i]! : key)));
        },
      );
      if (signal.aborted) return;
      const draft = { recipeJson, planJson: JSON.stringify(approved), value, credential };
      await engine.run(
        () => engine.client.apiWidget({ ...draft, apply: false }),
        (item) => {
          if (!signal.aborted) onPreview(item, draft);
        },
        true,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "API를 읽지 못했습니다.");
    } finally {
      request.current = undefined;
      setWorking(false);
    }
  }
  return (
    <Card className="py-4">
      <CardContent className="gap-3">
        <View className="flex-row flex-wrap items-center gap-2">
          <Badge>{proposal.publisher ?? (external ? "외부 AI 제안" : "AI 제안")}</Badge>
          <Text className="text-xs text-muted-foreground">HTTPS GET · API {sources.length}개</Text>
        </View>
        <Text accessibilityRole="heading" className="text-lg font-semibold text-foreground">
          {plan.name} 조회를 허용할까요?
        </Text>
        {sources.some((s) => s.auth !== "none") && (
          <Text className="text-sm text-foreground">
            공식 주소와 읽기 권한을 확인하세요. 인증 정보는 AI에 보내지 않습니다.
          </Text>
        )}
        {sources.map((source, index) => {
          const saved = snapshot.credentials[source.baseUrl];
          const available =
            saved ??
            securityEntries(snapshot, ai).find(
              (e) => e.scope === source.baseUrl && e.credential !== unavailable && e.credential,
            )?.credential;
          const setKey = (value: string) =>
            setKeys((prev) => prev.map((key, i) => (index === i ? value : key)));
          const key = keys[index]!;
          return (
            <View key={index} className="gap-2 rounded-xl bg-muted p-3">
              <SourceDetails source={source} index={index} />
              {source.oauth && !source.oauth.tokenPath ? (
                <DiscoverLogin
                  source={source}
                  redirectUri={engine.client.browserOAuth?.redirectUri}
                  resolve={(resolved) => resolveSource(index, resolved)}
                />
              ) : source.oauth ? (
                <OAuthGrant
                  client={engine.client}
                  key={JSON.stringify(source)}
                  source={source}
                  value={key}
                  setValue={setKey}
                  openVerification={openVerification}
                  disabled={busy}
                />
              ) : (
                source.auth !== "none" &&
                (saved && !plan.combine ? (
                  <Button
                    size="sm"
                    disabled={busy}
                    variant={key ? "default" : "outline"}
                    onPress={() => setKey(key ? "" : saved)}
                  >
                    {key ? "저장된 인증 선택됨" : "저장된 인증 사용"}
                  </Button>
                ) : (
                  <CredentialField
                    label={`${variables[index]} · API 키`}
                    value={key}
                    available={available}
                    onChange={setKey}
                    placeholder="대화 대신 여기에 입력하세요"
                  />
                ))
              )}
            </View>
          );
        })}
        <Text className="text-sm font-medium text-foreground">
          결과 · {formula(plan) ?? "A"} {plan.unit}
        </Text>
        <RefreshInterval minutes={minutes} setMinutes={setMinutes} busy={busy} />
        <Text className="text-xs text-muted-foreground">
          미리보기와 갱신마다 최대 {bound}회 데이터를 조회합니다. 보드 추가 시 연결과 인증을 기기에
          저장합니다.
          {minutes
            ? " 갱신 시점은 앱 실행과 홈 위젯의 OS 일정에 따르며 API 비용이 발생할 수 있습니다."
            : ""}
        </Text>
        {!!error && <Text className="text-sm text-destructive">{error}</Text>}
        <View className="flex-row flex-wrap gap-2">
          <Button size="sm" disabled={busy || missing} onPress={preview}>
            {working ? "조회 중…" : bound === 1 ? "한 번 조회해 미리보기" : "조회해 미리보기"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              request.current?.abort();
              cancel();
            }}
          >
            연결 안 함
          </Button>
        </View>
      </CardContent>
    </Card>
  );
}

export function ApiConnections({ engine }: { engine: Engine }) {
  const snapshot = engine.snapshot;
  const [confirm, setConfirm] = useState("");
  if (!snapshot) return null;
  return (
    <>
      {Object.entries(snapshot.apiConnections).map(([metricKey, record]) => {
        let plan: ReturnType<typeof storedPlan> | undefined;
        try {
          plan = storedPlan(record);
        } catch {
          plan = undefined;
        }
        return (
          <Card key={metricKey} className="py-4">
            <CardContent className="gap-2">
              <Text className="font-semibold text-foreground">
                {plan
                  ? `${plan.name} · ${periods.get(plan.intervalMinutes)}`
                  : (snapshot.sources.find((source) => source.key === metricKey)?.displayName ??
                    "API 연결")}
              </Text>
              {!plan ? (
                <Text className="text-sm text-destructive">
                  연결 정보를 읽지 못했어요. 이 연결을 해제하고 다시 추가해 주세요.
                </Text>
              ) : plan.auth === "codex" || plan.auth === "google" || plan.auth === "relay" ? (
                <Text className="text-sm text-foreground">
                  {plan.auth === "google"
                    ? "Google · POST"
                    : plan.auth === "relay"
                      ? "One 공유 키 · GET"
                      : "ChatGPT 로그인"}{" "}
                  · {plan.baseUrl}
                  {plan.path}
                </Text>
              ) : (
                planSources(plan).map((source, index) => (
                  <SourceDetails key={index} source={source} index={index} />
                ))
              )}
              <Text className="text-xs text-muted-foreground">
                {plan &&
                  `${plan.auth === "codex" || plan.auth === "google" || plan.auth === "relay" ? "잔여율" : (formula(plan) ?? "A")} ${plan.unit} · `}
                {new Date(record.lastSync).toLocaleString()}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {confirm === metricKey ? (
                  <>
                    <Button
                      size="sm"
                      disabled={engine.busy}
                      onPress={() =>
                        engine.mutate(
                          () =>
                            engine.client.apiReading({
                              metricKey,
                              lastSync: record.lastSync,
                              disconnect: true,
                              value: 0,
                            }),
                          "연결을 해제했습니다. 이전 기록은 유지됩니다.",
                        )
                      }
                    >
                      연결 해제 확인
                    </Button>
                    <Button size="sm" variant="outline" onPress={() => setConfirm("")}>
                      취소
                    </Button>
                  </>
                ) : (
                  <>
                    {plan && (
                      <Button
                        size="sm"
                        disabled={engine.busy}
                        onPress={() =>
                          engine.mutate(
                            () => refreshApi(engine.client, snapshot, metricKey),
                            "기록을 갱신했습니다.",
                          )
                        }
                      >
                        지금 갱신
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onPress={() => setConfirm(metricKey)}>
                      연결 해제
                    </Button>
                  </>
                )}
              </View>
            </CardContent>
          </Card>
        );
      })}
    </>
  );
}
