import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldLabel,
  Input,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@unikit-bridge/ui";
import { ChevronDownIcon, ChevronUpIcon, Text, View } from "@unikit-bridge/ui/primitives";
import {
  addressPlaceholder,
  compilerDraftOf,
  describeRun,
  modeHint,
  sameCompilerDraft,
  type CompilerDraft,
  COMPILER_MODES,
} from "../compilerText";
import { CredentialField } from "./Security";
import { MANAGED_AI_BASE_URL, MANAGED_AI_MODEL } from "@one/core-client/compiler";
import type { AppSnapshot } from "@one/core-client/contract";
import { apiScope, OPENROUTER } from "@one/core-client/security";
import type { CompilerController } from "../useCompiler";

const providers = [
  { name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini" },
  { name: "OpenRouter", baseUrl: OPENROUTER, model: "openai/gpt-4.1-mini" },
];

const plainInput = { autoCapitalize: "none", autoCorrect: false } as Record<string, unknown>;

function textOf(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

export function CompilerSettingsCard({
  compiler,
  snapshot,
}: {
  compiler: CompilerController;
  snapshot?: AppSnapshot;
}) {
  const { state, running } = compiler;
  const [draft, setDraft] = useState<CompilerDraft>();
  const [message, setMessage] = useState<string>();
  const [probing, setProbing] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [customManagedUrl, setCustomManagedUrl] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const provider = draft?.mode === "byok" && providers.find((p) => p.baseUrl === draft.baseUrl);
  const isManaged = draft?.mode === "managed";
  const savedKey = state ? `saved:${state.settings.updatedAt}` : undefined;

  useEffect(() => {
    if (!state) return;
    setDraft(compilerDraftOf(state.settings));
    setMessage(undefined);
  }, [savedKey]);

  const saved = state ? compilerDraftOf(state.settings) : undefined;
  const dirty = !!draft && !!saved && !sameCompilerDraft(draft, saved);
  const idle = running === "idle";
  const canSave =
    !!draft &&
    dirty &&
    idle &&
    !probing &&
    !!draft.baseUrl.trim() &&
    !!draft.model.trim() &&
    (draft.mode !== "byok" || !!draft.apiKey.trim());

  function set<K extends keyof CompilerDraft>(key: K, value: CompilerDraft[K]) {
    setMessage(undefined);
    setDraft((previous) =>
      previous
        ? {
            ...previous,
            [key]: value,
            ...(key === "baseUrl" && previous.baseUrl !== value ? { apiKey: "" } : {}),
          }
        : previous,
    );
  }

  async function save() {
    if (!draft) return;
    try {
      const next = await compiler.save({
        mode: draft.mode,
        baseUrl: draft.baseUrl,
        apiKey: draft.apiKey,
        model: draft.model,
        autoGrow: draft.autoGrow,
      });
      setDraft(compilerDraftOf(next.settings));
      toast.success(
        "AI 연결 설정을 저장했습니다.",
        next.ready ? undefined : { description: next.issues.join(" · ") },
      );
    } catch (cause) {
      toast.error("설정을 저장하지 못했습니다.", { description: textOf(cause) });
    }
  }

  async function check() {
    if (!draft || !state) return;
    if (!draft.baseUrl.trim()) {
      setMessage("먼저 서버 주소를 입력해 주세요.");
      return;
    }
    setProbing(true);
    try {
      setMessage(await compiler.probe({ ...state.settings, ...draft }));
    } catch (cause) {
      setMessage(`연결 실패 · ${textOf(cause)}`);
    } finally {
      setProbing(false);
    }
  }

  async function grow() {
    try {
      await compiler.grow();
    } catch (cause) {
      toast.error(textOf(cause));
    }
  }

  const missingHint =
    draft && dirty
      ? !draft.baseUrl.trim()
        ? "서버 주소를 입력하세요."
        : !draft.model.trim()
          ? "모델 이름을 입력하세요."
          : draft.mode === "byok" && !draft.apiKey.trim()
            ? "API 키를 입력하세요."
            : undefined
      : undefined;

  return (
    <Card className="border-border bg-card py-5">
      <CardHeader className="gap-2">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">AI 연결</CardTitle>
          <Badge variant={state?.ready ? "secondary" : "outline"}>
            {state?.ready
              ? `${
                  state.settings.mode === "managed"
                    ? "One 베타 AI"
                    : state.settings.mode === "byok"
                      ? "클라우드"
                      : "개인 서버"
                } · 연결됨`
              : "미연결 · 기기 프리셋"}
          </Badge>
        </View>
        <CardDescription>
          연결한 AI 모델과 대화하며 위젯을 자유롭게 디자인할 수 있습니다. 연결하지 않아도 기기 내
          프리셋으로 기본 위젯은 바로 만들 수 있어요.
        </CardDescription>
      </CardHeader>
      <CardContent className="gap-3.5">
        {!draft && (
          <Text className="text-xs text-muted-foreground">AI 연결 정보를 불러오는 중…</Text>
        )}
        {draft && (
          <>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={draft.mode}
              onValueChange={(mode) => {
                if (!mode || mode === draft.mode) return;
                setMessage(undefined);
                setCustomManagedUrl(false);
                setDraft(
                  mode === saved?.mode
                    ? saved
                    : mode === "managed"
                      ? {
                          mode,
                          baseUrl: MANAGED_AI_BASE_URL,
                          apiKey: "",
                          model: MANAGED_AI_MODEL,
                          autoGrow: false,
                        }
                      : { mode, baseUrl: "", apiKey: "", model: "", autoGrow: false },
                );
              }}
              accessibilityLabel="AI 연결 방식"
            >
              {COMPILER_MODES.map(([mode, label]) => (
                <ToggleGroupItem key={mode} value={mode}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {draft.mode === "byok" && (
              <View className="flex-row flex-wrap gap-2">
                {providers.map((p) => (
                  <Button
                    key={p.name}
                    variant={provider === p ? "default" : "outline"}
                    size="sm"
                    onPress={() => {
                      if (provider === p) return;
                      setMessage(undefined);
                      setDraft({
                        ...draft,
                        baseUrl: p.baseUrl,
                        model: p.model,
                        apiKey: "",
                        autoGrow: false,
                      });
                    }}
                  >
                    {p.name}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant={!provider ? "default" : "outline"}
                  onPress={() => {
                    if (provider) {
                      setMessage(undefined);
                      setDraft({ ...draft, baseUrl: "", model: "", apiKey: "", autoGrow: false });
                    }
                  }}
                >
                  직접 입력
                </Button>
              </View>
            )}
            <Text className="text-xs text-muted-foreground">
              {provider ? `${provider.name} (${provider.baseUrl})` : modeHint(draft.mode)}
            </Text>
            {isManaged && (
              <View className="gap-2 rounded-xl border border-border bg-muted p-3.5">
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="text-sm font-medium text-foreground">
                    One 무료 공개 베타 AI
                  </Text>
                  <Badge variant="secondary">키 불필요</Badge>
                </View>
                <Text className="text-xs text-muted-foreground">
                  일일 무료 한도 내에서 대화로 위젯을 만들고 꾸밀 수 있습니다.
                </Text>
                <Button
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  onPress={() => setCustomManagedUrl(!customManagedUrl)}
                >
                  {customManagedUrl ? "기본 베타 서버 사용" : "베타 서버 주소 직접 지정"}
                </Button>
              </View>
            )}
            {(!provider && (!isManaged || customManagedUrl)) && (
              <Field>
                <FieldLabel>서버 주소</FieldLabel>
                <Input
                  {...plainInput}
                  nativeID="compiler-address"
                  accessibilityLabel="서버 주소"
                  value={draft.baseUrl}
                  onChangeText={(baseUrl) => set("baseUrl", baseUrl)}
                  inputMode="url"
                  placeholder={addressPlaceholder(draft.mode)}
                />
              </Field>
            )}
            {(!isManaged || customManagedUrl) && (
              <Field>
                <FieldLabel>모델 이름</FieldLabel>
                <Input
                  {...plainInput}
                  nativeID="compiler-model"
                  accessibilityLabel="모델 이름"
                  value={draft.model}
                  onChangeText={(model) => set("model", model)}
                  placeholder={
                    draft.mode === "byok"
                      ? "예: gpt-4.1-mini"
                      : draft.mode === "managed"
                        ? "예: one-beta"
                        : "예: qwen2.5-7b-instruct"
                  }
                />
              </Field>
            )}
            {!isManaged && (
              <CredentialField
                optional={draft.mode !== "byok"}
                label={draft.mode === "byok" ? "API 키" : "API 키 (선택)"}
                value={draft.apiKey}
                available={
                  snapshot?.credentials[apiScope(draft.baseUrl)] ??
                  (apiScope(draft.baseUrl) === OPENROUTER
                    ? snapshot?.sourceSettings.find((s) => s.source === "usage")?.token
                    : undefined)
                }
                saved={saved?.baseUrl === draft.baseUrl ? saved?.apiKey : undefined}
                onChange={(value) => set("apiKey", value)}
                placeholder={
                  draft.mode === "byok" ? "발급받은 API 키" : "인증이 없는 로컬 서버는 비워두세요"
                }
              />
            )}
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onPress={() => setAdvanced(!advanced)}
            >
              {advanced
                ? "자동 제안 설정 접기"
                : `위젯 자동 제안 · ${draft.autoGrow ? "켜짐" : "꺼짐"}`}
              {advanced ? (
                <ChevronUpIcon className="size-4 text-foreground" />
              ) : (
                <ChevronDownIcon className="size-4 text-foreground" />
              )}
            </Button>
            {advanced && (
              <View className="gap-3 rounded-xl border border-border bg-muted p-3.5">
                <View className="flex-row items-center justify-between gap-3">
                  <View className="flex-1 gap-0.5">
                    <Text className="text-sm font-medium text-foreground">위젯 자동 제안</Text>
                    <Text className="text-xs text-muted-foreground">
                      새 기록이 쌓이면 연결된 AI에 지표 요약을 보내 인박스용 제안을 받습니다.
                      클라우드 API 사용 시 요금이 발생할 수 있어요.
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="위젯 자동 제안"
                    checked={draft.autoGrow}
                    onCheckedChange={(autoGrow) => set("autoGrow", autoGrow)}
                  />
                </View>
                <Button
                  size="sm"
                  variant="secondary"
                  className="self-start"
                  disabled={!idle || dirty || !state?.ready}
                  onPress={grow}
                >
                  지금 제안받아 보기
                </Button>
              </View>
            )}
            <View className="flex-row flex-wrap items-center gap-2">
              <Button size="sm" disabled={!canSave} onPress={save}>
                {!dirty && state?.ready ? "저장됨" : "저장"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!idle || probing || !draft.baseUrl.trim()}
                onPress={check}
              >
                {probing ? "확인 중…" : "연결 확인"}
              </Button>
            </View>
            {missingHint && <Text className="text-xs text-muted-foreground">{missingHint}</Text>}
          </>
        )}
        {state?.ready &&
          (confirmRemoval ? (
            <View className="gap-2 rounded-xl border border-border bg-muted p-3">
              <Text className="text-sm text-foreground">
                이 기기에서 AI 서버 주소와 키를 지우고 기기 프리셋 모드로 전환할까요?
              </Text>
              <View className="flex-row gap-2">
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={!idle || probing}
                  onPress={async () => {
                    try {
                      await compiler.save({
                        mode: "local",
                        baseUrl: "",
                        apiKey: "",
                        model: "",
                        autoGrow: false,
                      });
                      setConfirmRemoval(false);
                      toast.success("AI 연결을 해제했습니다.");
                    } catch (e) {
                      toast.error(textOf(e));
                    }
                  }}
                >
                  연결 해제
                </Button>
                <Button size="sm" variant="outline" onPress={() => setConfirmRemoval(false)}>
                  취소
                </Button>
              </View>
            </View>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              disabled={!idle || probing}
              onPress={() => setConfirmRemoval(true)}
            >
              연결 정보 지우기
            </Button>
          ))}
        {message && <Text className="text-xs font-medium text-foreground">{message}</Text>}
        {!idle && (
          <Badge variant="secondary">
            {running === "auto" ? "자동 제안 생성 중" : "AI 요청 중"}
          </Badge>
        )}
        {state?.lastRun && (
          <Text className="text-xs text-muted-foreground">{`마지막 요청 · ${describeRun(state.lastRun)}`}</Text>
        )}
        {state &&
          (state.ready
            ? state.settings.autoGrow && (
                <Text className="text-xs text-muted-foreground">{`위젯 자동 제안 켜짐 · 오늘 자동 요청 ${state.autoRunsToday}회`}</Text>
              )
            : !!state.settings.baseUrl &&
              !dirty &&
              state.issues.map((issue) => (
                <Text key={issue} className="text-xs text-destructive">
                  {issue}
                </Text>
              )))}
        <Text className="text-xs text-muted-foreground">
          API 키는 암호화해 저장하며 지정한 HTTPS 서버에만 보냅니다. HTTP 서버는 키 없이 연결하세요.
        </Text>
      </CardContent>
    </Card>
  );
}
