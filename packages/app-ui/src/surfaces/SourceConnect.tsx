import { useEffect, useRef, useState } from "react";
import type {
  AppSnapshot,
  SourceSettings,
  UpdateSourceSettingsInput,
} from "@one/core-client/contract";
import {
  getGithubLogin,
  parseRepoList,
  startGithubDeviceLogin,
  type GithubDeviceLogin,
} from "@one/core-client/github";
import type { HealthConnectConnector } from "@one/core-client/sources";
import { Button, Input } from "../primitives/Controls";
import { Field, FieldLabel, Switch } from "@unikit-bridge/ui";
import { ChevronDownIcon, ChevronUpIcon, Text, View } from "@unikit-bridge/ui/primitives";
import { OneIcon } from "../primitives/OneIcon";
import { describeConnection, describeSyncedSource } from "../sourceText";
import { GITHUB_SCOPE } from "@one/core-client/security";
import { CredentialField } from "./Security";
import type { SourceSyncController } from "../useSourceSync";

const githubApprovalUrl = "https://github.com/login/device";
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
  openVerification,
  actions,
}: {
  sourceKey: string;
  title: string;
  channel: string;
  snapshot: AppSnapshot;
  healthConnect?: HealthConnectConnector;
  githubClientId?: string;
  openVerification?: (url: string) => Promise<unknown>;
  actions: SourceRowActions;
}) {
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
  const [details, setDetails] = useState(false);
  const [draft, setDraft] = useState<GithubDraft>(() => draftOf(settings));
  const [login, setLogin] = useState<GithubDeviceLogin>();
  const [loginNote, setLoginNote] = useState<string>();
  const [approved, setApproved] = useState<string>();
  const [loggingIn, setLoggingIn] = useState(false);
  const loginRequest = useRef<AbortController>(undefined);
  useEffect(() => () => loginRequest.current?.abort(), []);

  function openEditor() {
    setDraft(draftOf(settings));
    setDetails(Boolean(settings?.repos.length || settings?.token));
    setLoginNote(undefined);
    setEditing(true);
  }

  const statusLine =
    !real && connected
      ? `샘플 · ${days}일`
      : isGithub && real && !count
        ? "연결됨 · 최근 활동 없음"
        : describeConnection({ connected, real, days, count });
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
    setApproved(undefined);
    setLoginNote(undefined);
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
      setDraft({
        ...(editing ? draft : draftOf(settings)),
        token,
        account: editing ? draft.account.trim() || account : account,
      });
      if (!editing) setDetails(Boolean(settings?.repos.length));
      setEditing(true);
      setLoginNote(undefined);
      setApproved(account);
    } catch (cause) {
      if (!request.signal.aborted)
        setLoginNote(cause instanceof Error ? cause.message : String(cause));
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
    setApproved(undefined);
    setLogin(undefined);
    setLoggingIn(false);
    setLoginNote(undefined);
  }

  return (
    <View className="gap-3">
      <View className="flex-row items-center gap-3">
        <OneIcon name={isGithub ? "github" : "health"} />
        <View className="flex-1 gap-0.5">
          <Text className="text-lg font-semibold text-foreground">{title}</Text>
          {!editing && !loggingIn && (
            <Text className="text-xs text-muted-foreground">
              {connected ? statusLine : channel}
            </Text>
          )}
        </View>
      </View>
      {!loggingIn && !approved && (!editing || (real && githubClientId)) && (
        <View className={real && !editing ? "flex-row flex-wrap gap-2" : "gap-2"}>
          {isGithub && githubClientId && (!real || editing) && (
            <Button
              className="h-12 rounded-xl"
              variant={editing ? "outline" : "default"}
              disabled={busy}
              onPress={() => void startLogin()}
            >
              GitHub으로 로그인
            </Button>
          )}
          {!real && !editing && (
            <>
              {realCapable && (
                <Button
                  className="h-12 rounded-xl"
                  variant={isGithub && githubClientId ? "outline" : "default"}
                  accessibilityLabel={isGithub ? "GitHub 로그인 없이 연결" : `${title} 실제 연결`}
                  disabled={busy}
                  onPress={() => (isGithub ? openEditor() : actions.sync(sourceKey))}
                >
                  {isGithub ? "로그인 없이 연결" : "실제 연결"}
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={busy}
                accessibilityLabel={`${title} ${connected ? "연결 해제" : "샘플 연결"}`}
                onPress={actions.connectSample}
              >
                {connected ? "연결 해제" : "샘플 연결"}
              </Button>
            </>
          )}
          {real && !editing && (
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
                <Button size="sm" variant="secondary" disabled={busy} onPress={openEditor}>
                  설정
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                accessibilityLabel={`${title} 실제 연결 해제`}
                onPress={actions.disconnectReal}
              >
                연결 해제
              </Button>
            </>
          )}
        </View>
      )}
      {lastSync && !editing && <Text className="text-xs text-muted-foreground">{lastSync}</Text>}
      {!realCapable && !isGithub && !connected && (
        <Text className="text-xs text-muted-foreground">
          이 기기에서는 실제 연결을 지원하지 않습니다
        </Text>
      )}
      {isHealth && realCapable && !real && (
        <Text className="text-xs text-muted-foreground">
          걸음·수면은 기기에 저장하고, AI 사용 시 요약만 보냅니다.
        </Text>
      )}
      {loggingIn && (
        <View className="gap-3 rounded-xl bg-muted p-4">
          {login ? (
            <>
              <Text className="text-sm text-foreground">
                {githubApprovalUrl}에서 아래 코드를 입력하고 승인한 뒤 One으로 돌아오세요.
              </Text>
              <Text className="text-2xl font-bold tracking-widest text-foreground">
                {login.userCode}
              </Text>
              {openVerification && (
                <Button
                  onPress={() =>
                    void openVerification(githubApprovalUrl).catch(() =>
                      setLoginNote("브라우저에서 위 주소를 직접 열어 주세요."),
                    )
                  }
                >
                  GitHub 승인 페이지 열기
                </Button>
              )}
            </>
          ) : (
            <Text className="text-sm text-foreground">GitHub 로그인 코드 요청 중…</Text>
          )}
          <Button size="sm" variant="outline" onPress={cancelLogin}>
            로그인 취소
          </Button>
        </View>
      )}
      {loginNote && <Text className="text-sm text-foreground">{loginNote}</Text>}
      {approved && <Text className="text-sm text-foreground">{approved} · 승인 완료</Text>}
      {isGithub && editing && !loggingIn && (
        <View className="gap-3">
          <Field>
            <FieldLabel>사용자명 또는 조직</FieldLabel>
            <Input
              {...plainInput}
              accessibilityLabel="GitHub 사용자명"
              value={draft.account}
              onChangeText={(account) => setDraft((previous) => ({ ...previous, account }))}
              placeholder="예: octocat"
            />
          </Field>
          <Button
            variant="ghost"
            className="self-start"
            aria-expanded={details}
            onPress={() => setDetails(!details)}
          >
            {approved ? "저장소 선택" : "저장소 · 토큰"}
            {details ? (
              <ChevronUpIcon className="size-4 text-foreground" />
            ) : (
              <ChevronDownIcon className="size-4 text-foreground" />
            )}
          </Button>
          {details && (
            <>
              <Field>
                <FieldLabel>저장소 (선택)</FieldLabel>
                <Input
                  {...plainInput}
                  accessibilityLabel="GitHub 저장소"
                  value={draft.reposText}
                  onChangeText={(reposText) => setDraft((previous) => ({ ...previous, reposText }))}
                  placeholder="예: app, website"
                />
                <Text className="text-xs text-muted-foreground">
                  기본값은 최근 공개 저장소 6개예요.
                </Text>
              </Field>
              {!approved && (
                <CredentialField
                  optional
                  available={snapshot.credentials[GITHUB_SCOPE]}
                  label="GitHub 토큰 (선택)"
                  value={draft.token}
                  saved={settings?.token}
                  onChange={(token) => setDraft((previous) => ({ ...previous, token }))}
                  placeholder="필요할 때만 입력"
                />
              )}
            </>
          )}
          <View className="flex-row items-center justify-between gap-3">
            <Text className="min-w-0 flex-1 text-sm font-medium text-foreground">자동 동기화</Text>
            <Switch
              className="h-6 w-10 px-1"
              accessibilityLabel="GitHub 자동 동기화"
              checked={draft.autoSync}
              onCheckedChange={(autoSync) => setDraft((previous) => ({ ...previous, autoSync }))}
            />
          </View>
          <Text className="text-xs text-muted-foreground">
            {`최근 ${settings?.syncDays || 30}일 커밋·병합 PR`}
            {draft.autoSync && " · 앱 실행 및 홈 위젯 갱신 시"}
            {draft.token && " · 토큰은 기기에만 저장"}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              className="h-11 rounded-xl"
              disabled={busy || !draft.account.trim()}
              accessibilityLabel="GitHub 실제 연결 저장"
              onPress={() => void saveGithub()}
            >
              저장하고 동기화
            </Button>
            <Button
              size="sm"
              variant="outline"
              onPress={() => {
                cancelLogin();
                setDraft(draftOf(undefined));
                setEditing(false);
              }}
            >
              취소
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
