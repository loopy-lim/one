import { useEffect, useRef, useState } from "react";
import type {
  AppSnapshot,
  SourceSettings,
  UpdateSourceSettingsInput,
} from "@one/core-client/contract";
import {
  getGithubLogin,
  githubCodeHint,
  DEFAULT_REPO_LIMIT,
  isGithubUserCode,
  parseRepoList,
  startGithubDeviceLogin,
  type GithubDeviceLogin,
} from "@one/core-client/github";
import type { HealthConnectConnector } from "@one/core-client/sources";
import { Button, Input } from "../primitives/Controls";
import { Field, FieldLabel, Switch } from "@unikit-bridge/ui";
import { ChevronDownIcon, ChevronUpIcon, Text, View } from "@unikit-bridge/ui/primitives";
import { OneIcon } from "../primitives/OneIcon";
import { RegistrationCode } from "../primitives/RegistrationCode";
import { describeConnection, describeSyncedSource, githubStatus } from "../sourceText";
import { formatRunTime } from "../compilerText";
import { GITHUB_SCOPE } from "@one/core-client/security";
import { publicGithubRefreshMinutes } from "@one/core-client/connections";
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
  healthKit,
  githubClientId,
  openVerification,
  actions,
}: {
  sourceKey: string;
  title: string;
  channel: string;
  snapshot: AppSnapshot;
  healthConnect?: HealthConnectConnector;
  healthKit?: HealthConnectConnector;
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
  const isHealthConnect = sourceKey === "health_connect";
  const isHealthKit = sourceKey === "healthkit";
  const isHealth = isHealthConnect || isHealthKit;
  const isGithub = sourceKey === "github";
  const realCapable =
    isGithub || (isHealthConnect && Boolean(healthConnect)) || (isHealthKit && Boolean(healthKit));
  const syncing = actions.syncing === sourceKey;
  const busy = Boolean(actions.syncing);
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

  const status = githubStatus(settings);
  const needsLogin = status?.needsLogin;
  const enteredCode = isGithubUserCode(draft.token);
  const statusLine = !connected
    ? channel
    : !real
      ? `샘플 · ${days}일`
      : describeConnection({ connected, real, days, count });
  const lastSync = status ? undefined : describeSyncedSource(settings);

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
        account: editing ? draft.account.trim() || account : settings?.account.trim() || account,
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
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-lg font-semibold text-foreground">{title}</Text>
          {!editing && !loggingIn && (
            <Text className="text-sm text-muted-foreground">
              {status && settings ? `@${settings.account}` : statusLine}
            </Text>
          )}
        </View>
        {status && !editing && !loggingIn && (
          <Text
            className={
              status.failed && !syncing
                ? "text-sm font-medium text-destructive"
                : "text-sm font-medium text-foreground"
            }
          >
            {syncing ? "동기화 중" : status.label}
          </Text>
        )}
      </View>
      {isGithub && !editing && !loggingIn && !real && (
        <Text className="text-sm text-muted-foreground">
          공개 저장소는 사용자명만 입력하세요. 비공개 저장소에는 읽기 토큰이 필요해요.
        </Text>
      )}
      {status && settings && !editing && !loggingIn && (
        <View className="gap-1.5 border-t border-border pt-3">
          <Text className="text-xs text-muted-foreground">
            {settings.repos.length
              ? `직접 선택한 저장소 ${settings.repos.length}개`
              : `최근 공개 저장소 최대 ${DEFAULT_REPO_LIMIT}개`}
            {settings.autoSync ? " · 자동 동기화" : " · 수동 동기화"}
          </Text>
          {!syncing && status.summary && (
            <Text
              accessibilityRole={status.failed ? "alert" : undefined}
              className="text-sm font-medium text-foreground"
            >
              {status.summary}
            </Text>
          )}
          {!syncing && status.reason && (
            <Text className="text-sm text-muted-foreground">{status.reason}</Text>
          )}
          {settings.lastSyncAt && !syncing && (
            <Text className="text-xs text-muted-foreground">
              {status.failed ? "마지막 시도" : "마지막 동기화"} {formatRunTime(settings.lastSyncAt)}
            </Text>
          )}
        </View>
      )}
      {!loggingIn && !approved && (!editing || (real && githubClientId)) && (
        <View className="gap-2">
          {isGithub && githubClientId && (!real || editing || status?.offerLogin) && (
            <Button
              className="h-12 rounded-xl"
              variant={editing || status?.fallback ? "outline" : "default"}
              disabled={busy}
              onPress={() => void startLogin()}
            >
              {needsLogin ? "GitHub 다시 로그인" : "GitHub으로 로그인"}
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
            <View className="flex-row flex-wrap gap-2">
              <Button
                size="sm"
                className={isGithub ? "min-h-10 flex-1 rounded-xl" : undefined}
                disabled={busy}
                variant={
                  status?.offerLogin && githubClientId && status.failed ? "outline" : "default"
                }
                accessibilityLabel={`${title} 동기화`}
                onPress={() => actions.sync(sourceKey)}
              >
                {syncing ? "동기화 중…" : status?.failed ? "다시 시도" : "동기화"}
              </Button>
              {isGithub ? (
                <Button
                  className="rounded-xl"
                  variant="outline"
                  disabled={busy}
                  onPress={openEditor}
                >
                  설정
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  accessibilityLabel={`${title} 실제 연결 해제`}
                  onPress={actions.disconnectReal}
                >
                  연결 해제
                </Button>
              )}
            </View>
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
                GitHub에 아래 코드를 붙여넣고 승인한 뒤 One으로 돌아오세요.
              </Text>
              <Text className="text-xs text-muted-foreground">{githubApprovalUrl}</Text>
              <RegistrationCode
                key={login.userCode}
                code={login.userCode}
                open={openVerification && (() => openVerification(githubApprovalUrl))}
              />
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
          {!details && (
            <Text className="text-xs text-muted-foreground">
              {`최근 업데이트한 공개 저장소를 최대 ${DEFAULT_REPO_LIMIT}개까지 가져와요.`}
            </Text>
          )}
          <Button
            variant="outline"
            className="justify-between rounded-xl"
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
                  {`비워 두면 최근 공개 저장소를 최대 ${DEFAULT_REPO_LIMIT}개까지 가져와요.`}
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
                  placeholder="개인 액세스 토큰"
                />
              )}
            </>
          )}
          {enteredCode && (
            <Text accessibilityRole="alert" className="text-sm text-destructive">
              {githubCodeHint}
            </Text>
          )}
          <View className="flex-row items-center justify-between gap-3 border-t border-border pt-3">
            <View className="min-w-0 flex-1 gap-1">
              <Text className="text-sm font-medium text-foreground">자동 동기화</Text>
              <Text className="text-xs text-muted-foreground">
                {draft.autoSync ? "앱 실행 및 홈 위젯 갱신 시" : "동기화를 누를 때만"}
                {draft.autoSync &&
                  !draft.token &&
                  ` · 앱 재실행 시 최소 ${publicGithubRefreshMinutes}분 간격`}
              </Text>
            </View>
            <Switch
              className="h-6 w-10 px-1"
              accessibilityLabel="GitHub 자동 동기화"
              checked={draft.autoSync}
              onCheckedChange={(autoSync) => setDraft((previous) => ({ ...previous, autoSync }))}
            />
          </View>
          <Text className="text-xs text-muted-foreground">
            {`최근 ${settings?.syncDays || 30}일 커밋·병합 PR`}
            {draft.token && " · 토큰은 기기에만 저장"}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              className="min-h-11 flex-1 rounded-xl"
              disabled={busy || enteredCode || !draft.account.trim()}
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
          {real && !approved && (
            <Button
              variant="ghost"
              disabled={busy}
              accessibilityLabel="GitHub 실제 연결 해제"
              onPress={() => {
                setEditing(false);
                setDraft(draftOf(undefined));
                actions.disconnectReal();
              }}
            >
              연결 해제
            </Button>
          )}
        </View>
      )}
    </View>
  );
}
