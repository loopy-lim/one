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
import { Text, View } from "@unikit-bridge/ui/primitives";
import {
  addressPlaceholder,
  compilerDraftOf,
  describeRun,
  modeHint,
  sameCompilerDraft,
  type CompilerDraft,
  COMPILER_MODES,
} from "../compilerText";
import type { CompilerController } from "../useCompiler";

const plainInput = { autoCapitalize: "none", autoCorrect: false } as Record<string, unknown>;

function textOf(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

export function CompilerSettingsCard({ compiler }: { compiler: CompilerController }) {
  const { state, running } = compiler;
  const [draft, setDraft] = useState<CompilerDraft>();
  const [message, setMessage] = useState<string>();
  const [probing, setProbing] = useState(false);
  const savedKey = state ? `saved:${state.settings.updatedAt}` : undefined;
  useEffect(() => {
    if (!state) return;
    setDraft(compilerDraftOf(state.settings));
    setMessage(undefined);
  }, [savedKey]);
  const saved = state ? compilerDraftOf(state.settings) : undefined;
  const dirty = !!draft && !!saved && !sameCompilerDraft(draft, saved);
  const idle = running === "idle";

  function set<K extends keyof CompilerDraft>(key: K, value: CompilerDraft[K]) {
    setDraft((previous) => (previous ? { ...previous, [key]: value } : previous));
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
      toast.success(
        "컴파일러 설정을 저장했습니다.",
        next.ready ? undefined : { description: next.issues.join(" · ") },
      );
    } catch (cause) {
      toast.error("컴파일러 설정을 저장하지 못했습니다.", { description: textOf(cause) });
    }
  }

  async function check() {
    if (!draft || !state) return;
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

  return (
    <Card className="border-border bg-card py-5">
      <CardHeader>
        <CardTitle className="text-base">성장 컴파일러</CardTitle>
        <CardDescription>
          연결된 지표 요약을 모델로 보내 새 위젯이나 업그레이드를 제안받습니다. 원시 기록은
          보내지 않습니다.
        </CardDescription>
      </CardHeader>
      <CardContent className="gap-3">
        {!draft && <Text className="text-xs text-muted-foreground">컴파일러 설정을 불러오는 중…</Text>}
        {draft && (
          <>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={draft.mode}
              onValueChange={(mode) => mode && set("mode", mode)}
              accessibilityLabel="컴파일러 연결 방식"
            >
              {COMPILER_MODES.map(([mode, label]) => (
                <ToggleGroupItem key={mode} value={mode}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Text className="text-xs text-muted-foreground">{modeHint(draft.mode)}</Text>
            <Field>
              <FieldLabel>주소</FieldLabel>
              <Input
                {...plainInput}
                nativeID="compiler-address"
                accessibilityLabel="컴파일러 주소"
                value={draft.baseUrl}
                onChangeText={(baseUrl) => set("baseUrl", baseUrl)}
                inputMode="url"
                placeholder={addressPlaceholder(draft.mode)}
              />
            </Field>
            <Field>
              <FieldLabel>모델</FieldLabel>
              <Input
                {...plainInput}
                nativeID="compiler-model"
                accessibilityLabel="컴파일러 모델"
                value={draft.model}
                onChangeText={(model) => set("model", model)}
                placeholder="서버에 올라간 모델 이름"
              />
            </Field>
            <Field>
              <FieldLabel>{draft.mode === "byok" ? "API 키" : "API 키 (선택)"}</FieldLabel>
              <Input
                {...plainInput}
                nativeID="compiler-key"
                accessibilityLabel="컴파일러 API 키"
                value={draft.apiKey}
                onChangeText={(apiKey) => set("apiKey", apiKey)}
                secureTextEntry
                placeholder={draft.mode === "byok" ? "발급받은 키" : "인증이 없는 로컬 서버는 비워두세요"}
              />
            </Field>
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1 gap-0.5">
                <Text className="text-sm font-medium text-foreground">자동 성장</Text>
                <Text className="text-xs text-muted-foreground">
                  성장 사건이 생기면 컴파일러에 자동으로 요청합니다
                </Text>
              </View>
              <Switch
                accessibilityLabel="자동 성장"
                checked={draft.autoGrow}
                onCheckedChange={(autoGrow) => set("autoGrow", autoGrow)}
              />
            </View>
            <View className="flex-row flex-wrap gap-2">
              <Button size="sm" disabled={!dirty || !idle} onPress={save}>
                저장
              </Button>
              <Button size="sm" variant="outline" disabled={!idle || probing} onPress={check}>
                {probing ? "확인 중…" : "연결 확인"}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!idle || dirty || !state?.ready}
                onPress={grow}
              >
                지금 성장
              </Button>
            </View>
          </>
        )}
        {message && <Text className="text-xs text-foreground">{message}</Text>}
        {!idle && (
          <Badge variant="secondary">{running === "auto" ? "자동 성장 요청 중" : "컴파일 요청 중"}</Badge>
        )}
        {state?.lastRun && (
          <Text className="text-xs text-muted-foreground">{`마지막 요청 · ${describeRun(state.lastRun)}`}</Text>
        )}
        {state &&
          (state.ready
            ? state.settings.autoGrow && (
                <Text className="text-xs text-muted-foreground">{`자동 성장 켜짐 · 오늘 자동 요청 ${state.autoRunsToday}회`}</Text>
              )
            : state.issues.map((issue) => (
                <Text key={issue} className="text-xs text-muted-foreground">
                  {issue}
                </Text>
              )))}
        <Text className="text-xs text-muted-foreground">
          설정과 API 키는 이 기기의 앱 저장소에 보관됩니다.
        </Text>
      </CardContent>
    </Card>
  );
}
