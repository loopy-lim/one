import { useEffect, useRef, useState } from "react";
import type {
  AppSnapshot,
  SourceSettings,
  UpdateSourceSettingsInput,
} from "@one/core-client/contract";
import { getGithubLogin, parseRepoList, startGithubDeviceLogin, type GithubDeviceLogin } from "@one/core-client/github";
import type { HealthConnectConnector } from "@one/core-client/sources";
import { Button, Field, FieldLabel, Input, Switch } from "@unikit-bridge/ui";
import { ChartCircle, ChartSurface } from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { useChartPalette } from "../primitives/palette";
import { describeConnection, describeSyncedSource } from "../sourceText";
import type { SourceSyncController } from "../useSourceSync";

const plainInput = { autoCapitalize: "none", autoCorrect: false } as Record<string, unknown>;

interface GithubDraft {
  account: string;
  token: string;
  reposText: string;
  autoSync: boolean;
}

function draftOf(settings: SourceSettings | undefined): GithubDraft {
  return {
    account: settings?.account ?? "",
    token: settings?.token ?? "",
    reposText: settings?.repos.join(", ") ?? "",
    autoSync: settings?.autoSync ?? true,
  };
}

export interface SourceRowActions extends SourceSyncController {
  connectSample(): void;
  disconnectReal(): void;
  saveGithub(input: UpdateSourceSettingsInput): Promise<SourceSettings | undefined>;
}

export function SourceRow({
  sourceKey,
  title,
  channel,
  snapshot,
  healthConnect,
  githubClientId,
  actions,
}: {
  sourceKey: string;
  title: string;
  channel: string;
  snapshot: AppSnapshot;
  healthConnect?: HealthConnectConnector;
  githubClientId?: string;
  actions: SourceRowActions;
}) {
  const palette = useChartPalette();
  const metrics = snapshot.sources.filter((metric) => metric.source === sourceKey);
  const connected = metrics.some((metric) => metric.connected);
  const days = metrics.reduce((count, metric) => Math.max(count, metric.sampleDays), 0);
  const count = metrics.reduce((total, metric) => total + metric.sampleCount, 0);
  const settings = snapshot.sourceSettings.find((item) => item.source === sourceKey);
  const real = Boolean(settings?.realData);
  const isHealth = sourceKey === "health_connect";
  const isGithub = sourceKey === "github";
  const realCapable = isGithub || (isHealth && Boolean(healthConnect));
  const busy = actions.syncing === sourceKey;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<GithubDraft>(() => draftOf(settings));
  const [login, setLogin] = useState<GithubDeviceLogin>();
  const [loginNote, setLoginNote] = useState<string>();
  const [loggingIn, setLoggingIn] = useState(false);
  const loginRequest = useRef<AbortController>(undefined);
  useEffect(() => () => loginRequest.current?.abort(), []);

  function openEditor() {
    setDraft(draftOf(settings));
    setLoginNote(undefined);
    setEditing(true);
  }

  const statusLine = describeConnection({ connected, real, days, count });
  const lastSync = describeSyncedSource(settings);

  async function saveGithub() {
    const saved = await actions.saveGithub({
      source: sourceKey,
      realData: true,
      account: draft.account,
      token: draft.token,
      repos: parseRepoList(draft.reposText),
      syncDays: settings?.syncDays || 30,
      autoSync: draft.autoSync,
    });
    if (!saved) return;
    setDraft(draftOf(undefined));
    setEditing(false);
    void actions.sync(sourceKey);
  }

  async function startLogin() {
    if (!githubClientId || loginRequest.current) return;
    const request = new AbortController();
    loginRequest.current = request;
    setLoggingIn(true);
    setLoginNote(undefined);
    const deps = { signal: request.signal };
    try {
      const started = await startGithubDeviceLogin({ clientId: githubClientId }, deps);
      if (request.signal.aborted) return;
      setLogin(started);
      const token = await started.poll();
      const account = await getGithubLogin(token, deps);
      if (request.signal.aborted) return;
      setDraft((previous) => ({
        ...previous,
        token,
        account: previous.account.trim() || account,
      }));
      setLoginNote(`${account} 계정으로 승인했습니다. 저장하고 동기화하면 연결됩니다.`);
    } catch (cause) {
      if (!request.signal.aborted) setLoginNote(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (loginRequest.current === request && !request.signal.aborted) {
        loginRequest.current = undefined;
        setLogin(undefined);
        setLoggingIn(false);
      }
    }
  }

  function cancelLogin() {
    loginRequest.current?.abort();
    loginRequest.current = undefined;
    setLogin(undefined);
    setLoggingIn(false);
    setLoginNote(undefined);
  }

  return (
    <View className="gap-2.5">
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <View className="flex-row items-center gap-2.5">
          <ChartSurface width={8} height={8}>
            <ChartCircle
              cx={4}
              cy={4}
              r={3.5}
              fill={connected ? palette.signal : palette.border}
            />
          </ChartSurface>
          <View className="shrink gap-0.5">
            <Text className="text-sm font-semibold text-foreground">{title}</Text>
            <Text className="text-xs text-muted-foreground">{channel}</Text>
          </View>
        </View>
        <View className="flex-row flex-wrap gap-2">
          {!real && (
            <>
              <Button
                size="sm"
                variant={connected ? "outline" : "default"}
                disabled={busy}
                accessibilityLabel={`${title} ${connected ? "연결 해제" : "샘플 연결"}`}
                onPress={actions.connectSample}
              >
                {connected ? "연결 해제" : "샘플 연결"}
              </Button>
              {realCapable && (
                <Button
                  size="sm"
                  variant="secondary"
                  accessibilityLabel={`${title} 실제 연결`}
                  disabled={busy || editing}
                  onPress={() => (isGithub ? openEditor() : actions.sync(sourceKey))}
                >
                  실제 연결
                </Button>
              )}
            </>
          )}
          {real && (
            <>
              <Button
                size="sm"
                disabled={busy}
                accessibilityLabel={`${title} 동기화`}
                onPress={() => actions.sync(sourceKey)}
              >
                {busy ? "동기화 중…" : "동기화"}
              </Button>
              {isGithub && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={editing || busy}
                  onPress={openEditor}
                >
                  설정
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy || editing}
                accessibilityLabel={`${title} 실제 연결 해제`}
                onPress={actions.disconnectReal}
              >
                연결 해제
              </Button>
            </>
          )}
        </View>
      </View>
      <Text className="text-xs text-muted-foreground">{statusLine}</Text>
      {lastSync && <Text className="text-xs text-muted-foreground">{lastSync}</Text>}
      {!realCapable && !isGithub && !connected && (
        <Text className="text-xs text-muted-foreground">
          이 기기에서는 실제 연결을 지원하지 않습니다
        </Text>
      )}
      {isHealth && realCapable && !real && (
        <Text className="text-xs text-muted-foreground">
          하루 걸음·수면 합계를 이 기기에 저장합니다. AI 연결을 사용하면 요약 통계만 설정한 모델
          서버로 전송됩니다.
        </Text>
      )}
      {isGithub && editing && (
        <View className="gap-3 rounded-lg border border-border bg-muted p-3">
          <Field>
            <FieldLabel>사용자명 또는 조직</FieldLabel>
            <Input
              {...plainInput}
              accessibilityLabel="GitHub 사용자명"
              value={draft.account}
              onChangeText={(account) => setDraft((previous) => ({ ...previous, account }))}
              placeholder="loopy-lim"
            />
          </Field>
          <Field>
            <FieldLabel>저장소 (선택)</FieldLabel>
            <Input
              {...plainInput}
              accessibilityLabel="GitHub 저장소"
              value={draft.reposText}
              onChangeText={(reposText) => setDraft((previous) => ({ ...previous, reposText }))}
              placeholder="쉼표로 구분 · 비워두면 최근에 push한 공개 저장소"
            />
          </Field>
          {githubClientId && (
            <View className="gap-2">
              <View className="flex-row flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={loggingIn || busy}
                  onPress={() => void startLogin()}
                >
                  {loggingIn ? "GitHub 승인 대기 중…" : "GitHub으로 로그인"}
                </Button>
                {loggingIn && (
                  <Button size="sm" variant="outline" onPress={cancelLogin}>로그인 취소</Button>
                )}
              </View>
              {login && (
                <View className="gap-1 rounded-md border border-border bg-card p-3">
                  <Text className="text-xs text-muted-foreground">브라우저에서 {login.verificationUri}를 열고 이 코드를 입력하세요.</Text>
                  <Text className="text-2xl font-bold tracking-widest text-foreground">{login.userCode}</Text>
                </View>
              )}
              {loginNote && <Text className="text-xs text-foreground">{loginNote}</Text>}
            </View>
          )}
          <Field>
            <FieldLabel>토큰 (선택)</FieldLabel>
            <Input
              {...plainInput}
              accessibilityLabel="GitHub 토큰"
              secureTextEntry
              value={draft.token}
              onChangeText={(token) => setDraft((previous) => ({ ...previous, token }))}
              placeholder="비공개 저장소 접근 또는 요청 한도 확장"
            />
          </Field>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="text-sm font-medium text-foreground">GitHub 자동 동기화</Text>
            <Switch
              accessibilityLabel="GitHub 자동 동기화"
              checked={draft.autoSync}
              onCheckedChange={(autoSync) => setDraft((previous) => ({ ...previous, autoSync }))}
            />
          </View>
          <Text className="text-xs text-muted-foreground">
            앱을 열 때와 모바일 홈 화면의 GitHub 위젯을 갱신할 때 동기화합니다.
            {` 최근 ${settings?.syncDays || 30}일의 커밋과 병합된 PR을 저장소별로 하루 단위로 집계합니다. 토큰은 이 기기에만 보관됩니다.`}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy || loggingIn || !draft.account.trim()}
              accessibilityLabel="GitHub 실제 연결 저장"
              onPress={() => void saveGithub()}
            >
              저장하고 동기화
            </Button>
            <Button size="sm" variant="outline" onPress={() => {
              cancelLogin();
              setDraft(draftOf(undefined));
              setEditing(false);
            }}>
              취소
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
