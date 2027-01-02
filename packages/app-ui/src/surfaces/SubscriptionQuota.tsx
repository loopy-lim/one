import { useState } from "react";
import { Card, CardContent, toast } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { freshCapture, previewQuota, type QuotaOption } from "@one/core-client/api";
import { Button, Input } from "../primitives/Controls";
import type { Engine } from "../useEngine";
import { CodexConnection, useCodex } from "./CodexConnection";
import { CredentialField } from "./Security";

const services = { codex: "Codex", gemini: "Gemini", claude: "Claude" };
type Provider = keyof typeof services;
type Props = { engine: Engine; go: (tab: string, id?: string) => void };

function Limits({ engine, go, provider }: Props & { provider: Provider }) {
  const { client, snapshot, busy } = engine;
  const login = useCodex();
  const [rows, setRows] = useState<QuotaOption[]>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [origin, setOrigin] = useState("");
  const [key, setKey] = useState("");
  const claude = provider === "claude";
  const google = provider === "gemini";

  async function fetchLimits(): Promise<QuotaOption[]> {
    if (google) return previewQuota(client, { auth: "google" });
    if (claude) return previewQuota(client, { auth: "relay", baseUrl: origin, key });
    return previewQuota(client, { auth: "codex" });
  }
  async function read() {
    if (reading || busy) return;
    setError("");
    setRows(undefined);
    setReading(true);
    await engine.run(
      async () => {
        try {
          return await fetchLimits();
        } catch (cause) {
          if (provider === "codex") await login?.check();
          const message = cause instanceof Error ? cause.message : "";
          setError(
            google && (cause as { code?: string })?.code === "google_auth"
              ? "Google 권한과 One의 Android 앱 등록을 확인하세요."
              : /^[가-힣][^\r\n]{0,128}$/.test(message)
                ? message
                : "한도를 불러오지 못했어요. 인증과 네트워크를 확인해 주세요.",
          );
        }
      },
      (result) => {
        if (result) {
          setRows(result);
          setKey("");
        }
      },
    );
    setReading(false);
  }
  function save(
    { title, planJson, value, credential, resetAt, capturedAt }: QuotaOption,
    metricKey?: string,
  ) {
    if (claude && !freshCapture(capturedAt)) {
      setError("수집 후 2시간이 지났어요. Claude Code에서 새 응답을 받은 뒤 다시 조회하세요.");
      return;
    }
    if (resetAt && resetAt * 1000 <= Date.now()) {
      setError("초기화 시각이 지났어요. 다시 조회해 주세요.");
      return;
    }
    setError("");
    if (metricKey) {
      const current = snapshot?.apiConnections[metricKey];
      if (!claude || !current?.sealedInputs || current.planJson !== planJson) return;
      return engine.mutate(
        () =>
          client.apiReading({
            metricKey,
            lastSync: current.lastSync,
            value,
            disconnect: false,
            previousInputs: current.sealedInputs,
            sealedInputs: credential,
          }),
        "이 기간의 공유 키와 잔여율을 갱신했습니다.",
      );
    }
    return engine.run(
      async () => {
        const item = await client.apiWidget({
          planJson,
          credential,
          value,
          apply: true,
          recipeJson: JSON.stringify({
            title,
            metric: "$api",
            aggregation: "latest",
            days: 7,
            chart: "ring",
            goal: 100,
          }),
        });
        return { id: item.artifact.id, next: await client.getSnapshot({}) };
      },
      ({ id, next }) => {
        engine.setSnapshot(next);
        go("pinned", id);
        toast.success("보드에 추가했습니다.");
      },
    );
  }
  if (provider === "codex" && (!login || !client.codexQuota))
    return (
      <Text className="text-sm text-foreground">
        Codex 구독 한도는 Android에서 조회할 수 있어요.
      </Text>
    );
  if (provider === "codex" && login?.status !== "ready") return <CodexConnection busy={busy} />;
  if (google && !client.googleAccess)
    return (
      <Text className="text-sm text-foreground">
        Gemini Code Assist 계정 연결은 Android에서 지원합니다.
      </Text>
    );
  return (
    <Card className="py-4">
      <CardContent className="gap-3">
        <Text className="text-base font-semibold text-foreground">
          {google ? "Gemini Code Assist" : claude ? "Claude Code" : "Codex"} 구독 한도
        </Text>
        {!rows &&
          (claude ? (
            <>
              <Text className="text-sm text-muted-foreground">
                Claude Code 상태 표시줄에서 공유한 최근 2시간 이내의 한도를 읽어요. 개인 서버에 One
                한도 공유 도구를 먼저 설정하세요. Claude 로그인 정보나 API 키는 입력하지 마세요.
              </Text>
              <Text className="text-sm text-foreground">개인 서버 주소</Text>
              <Input
                accessibilityLabel="한도 공유 서버 주소"
                placeholder="https://quota.example.org"
                value={origin}
                onChangeText={setOrigin}
                {...{ autoCapitalize: "none", autoCorrect: false }}
                editable={!reading}
              />
              <Text className="text-xs text-muted-foreground">
                GET /v1/claude/quota · 입력한 서버로만 공유 키를 보냅니다.
              </Text>
              <CredentialField
                label="One 한도 공유 키"
                value={key}
                onChange={setKey}
                placeholder="oneq_…"
              />
            </>
          ) : google ? (
            <>
              <Text className="text-sm text-foreground">
                Gemini CLI에서 사용하는 계정으로 승인하세요. Gemini 앱이나 API 키의 한도와 다를 수
                있어요.
              </Text>
              <Text className="text-sm text-muted-foreground">
                Google 계정 식별과 Google Cloud 전체 접근 권한(cloud-platform)을 요청합니다. 읽기
                전용 권한이 아닙니다. One은 계정 확인과 기존 프로젝트·한도 조회에만 사용합니다.
              </Text>
              <Text className="text-xs text-muted-foreground">
                cloudcode-pa.googleapis.com · loadCodeAssist, retrieveUserQuota 두 요청만 보냅니다.
                비공식 API라 지원되지 않는 계정이 있어요.
              </Text>
            </>
          ) : (
            <Text className="text-sm text-muted-foreground">
              이 기기의 ChatGPT 로그인으로 chatgpt.com에서 잔여율과 초기화 시각을 조회합니다. 비공식
              API라 변경될 수 있어요.
            </Text>
          ))}
        {!!error && <Text className="text-sm text-destructive">{error}</Text>}
        {rows?.map((row) => {
          const existing = snapshot?.pinned.find(({ artifact }) => {
            const metric = artifact.queries[0]?.metricKey;
            return (
              artifact.status === "active" &&
              artifact.queries.length === 1 &&
              metric &&
              snapshot.apiConnections[metric]?.planJson === row.planJson
            );
          });
          const action = existing ? "보드에서 보기" : "보드에 추가";
          const metric = existing?.artifact.queries[0]?.metricKey;
          const canReplace =
            claude && metric && snapshot?.apiConnections[metric]?.sealedInputs !== row.credential;
          return (
            <View key={row.planJson} className="gap-2 border-t border-border pt-3">
              <Text className="text-base font-semibold text-foreground">
                {row.label} · {row.value.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}%
                남음
              </Text>
              <Text className="text-sm text-muted-foreground">
                {row.resetAt
                  ? `${new Date(row.resetAt * 1000).toLocaleString("ko-KR")} 초기화`
                  : "초기화 시각 미제공"}
              </Text>
              <Button
                variant="outline"
                disabled={busy}
                accessibilityLabel={`${services[provider]} ${row.label} ${action}`}
                onPress={() => (existing ? go("pinned", existing.artifact.id) : save(row))}
              >
                {action}
              </Button>
              {canReplace && (
                <Button
                  disabled={busy}
                  accessibilityLabel={`Claude ${row.label} 공유 키 교체`}
                  onPress={() => save(row, metric)}
                >
                  이 기간의 공유 키 교체
                </Button>
              )}
            </View>
          );
        })}
        {rows && (
          <Text className="text-xs text-muted-foreground">
            추가한 잔여율은 기기에 저장하고 앱과 홈 위젯에서 2시간 간격으로 갱신해요.{" "}
            {claude ? "공유 키는 암호화해 저장해요. " : ""}설정 → 보안에서 연결을 해제할 수 있어요.
          </Text>
        )}
        {rows && claude ? (
          <Button
            variant="ghost"
            disabled={busy}
            onPress={() => {
              setRows(undefined);
              setError("");
            }}
          >
            연결 정보 다시 입력
          </Button>
        ) : (
          <Button
            disabled={busy || reading || (claude && (!origin.trim() || !key.trim()))}
            variant={rows ? "ghost" : "default"}
            onPress={read}
          >
            {reading
              ? "조회 중…"
              : rows
                ? "다시 조회"
                : google
                  ? "Google 승인 후 조회"
                  : "한도 조회"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function SubscriptionQuota({ engine, go, request }: Props & { request?: string }) {
  const [provider, choose] = useState<Provider>(
    request === "gemini" || request === "claude"
      ? request
      : engine.client.codexQuota || request === "codex"
        ? "codex"
        : "claude",
  );
  const login = useCodex();
  return (
    <View className="gap-3">
      <Text accessibilityRole="heading" className="text-lg font-semibold text-foreground">
        AI 구독 한도
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {(Object.keys(services) as Provider[]).map((id) => (
          <Button
            key={id}
            size="sm"
            variant={id === provider ? "default" : "outline"}
            aria-pressed={id === provider}
            disabled={engine.busy}
            onPress={() => choose(id)}
          >
            {services[id]}
          </Button>
        ))}
      </View>
      <Limits
        key={provider === "codex" ? `codex:${login?.session}` : provider}
        engine={engine}
        go={go}
        provider={provider}
      />
    </View>
  );
}
