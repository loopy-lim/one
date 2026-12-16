import { useState } from "react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldLabel,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@unikit-bridge/ui";
import { Text } from "@unikit-bridge/ui/primitives";
import { proposeWidget, widgetPrompt } from "@one/core-client/compiler";
import type { CompilerController } from "../useCompiler";
import type { Engine } from "../useEngine";

export function WidgetComposer({
  engine,
  compiler,
  go,
  sharePrompt,
}: {
  sharePrompt?: (message: string) => Promise<unknown>;
  engine: Engine;
  compiler: CompilerController;
  go: (tab: string) => void;
}) {
  const [mode, setMode] = useState("one");
  const [request, setRequest] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const sources = engine.snapshot?.sources ?? [];
  const connected = sources.some((m) => m.connected);
  const external = mode === "external";
  const settings = compiler.state?.ready ? compiler.state.settings : undefined;
  const prompt = connected && request.trim() ? widgetPrompt(sources, request) : "";
  const busy = engine.busy || compiler.running !== "idle";

  async function share() {
    try {
      if (sharePrompt) await sharePrompt(prompt);
      else {
        await navigator.clipboard.writeText(prompt);
        toast.success("안내문을 복사했습니다.");
      }
    } catch {
      toast.error("안내문을 직접 선택해 복사하세요.");
    }
  }

  function submit() {
    const input = external ? { reply } : settings && { prompt, settings };
    if (!input) return;
    setError("");
    void engine.run(
      () => proposeWidget(engine.client, input),
      (result) => {
        if (!result.accepted) return setError(result.errors.join(" · "));
        engine.setSnapshot(result.snapshot);
        setRequest("");
        setReply("");
        go("feed");
      },
    );
  }

  return (
    <Card className="border-border bg-card py-5">
      <CardHeader>
        <CardTitle className="text-base">AI로 위젯 만들기</CardTitle>
        <CardDescription>인박스에서 결과를 확인한 뒤 보드에 추가하세요.</CardDescription>
      </CardHeader>
      <CardContent className="gap-3">
        {!connected ? (
          <Button size="sm" onPress={() => go("lab")}>
            데이터 소스 연결하기
          </Button>
        ) : (
          <>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={mode}
              accessibilityLabel="위젯 생성 방식"
              onValueChange={(value) => {
                if (value) {
                  setMode(value);
                  setError("");
                }
              }}
            >
              <ToggleGroupItem value="one">One에서 생성</ToggleGroupItem>
              <ToggleGroupItem value="external">외부 AI에서 가져오기</ToggleGroupItem>
            </ToggleGroup>
            <Field>
              <FieldLabel>어떤 위젯을 만들까요?</FieldLabel>
              <Textarea
                accessibilityLabel="위젯 요청"
                value={request}
                editable={!busy}
                onChangeText={setRequest}
                placeholder="예: 지난 30일간 커밋을 달력으로 보여줘"
              />
            </Field>
            {external ? (
              <>
                <Text className="text-sm text-muted-foreground">
                  요청을 입력한 뒤 안내문을 Claude, ChatGPT, Gemini 등에 보내세요. 요청과 연결된
                  지표 목록이 포함되며 기록값은 제외됩니다.
                </Text>
                {prompt !== "" && (
                  <>
                    <Textarea
                      className="h-36"
                      accessibilityLabel="외부 AI 안내문"
                      value={prompt}
                      editable={false}
                    />
                    <Button size="sm" variant="outline" onPress={share}>
                      {sharePrompt ? "안내문 공유" : "안내문 복사"}
                    </Button>
                  </>
                )}
                <Field>
                  <FieldLabel>AI 응답</FieldLabel>
                  <Textarea
                    accessibilityLabel="AI 응답"
                    value={reply}
                    editable={!busy}
                    onChangeText={setReply}
                    placeholder="받은 JSON을 여기에 붙여넣으세요"
                  />
                </Field>
              </>
            ) : settings ? (
              <Text className="text-xs text-muted-foreground">
                {settings.model}에 요청과 연결된 지표 목록만 보냅니다.
              </Text>
            ) : (
              <Button variant="outline" size="sm" onPress={() => go("lab")}>
                성장 컴파일러 설정하기
              </Button>
            )}
            {!!error && <Text className="text-sm text-destructive">{error}</Text>}
            {(external || settings) && (
              <Button
                size="sm"
                disabled={busy || !(external ? reply.trim() : prompt)}
                onPress={submit}
              >
                {engine.busy ? "처리 중…" : external ? "검증하고 인박스에 추가" : "위젯 생성 요청"}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
