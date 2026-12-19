import { useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Empty,
  EmptyDescription,
  EmptyTitle,
  Spinner,
  Textarea,
  toast,
} from "@unikit-bridge/ui";
import { ChevronDownIcon, ChevronUpIcon, Text, View } from "@unikit-bridge/ui/primitives";
import { ApiPermission, type ApiDraft } from "./ApiPermission";
import type { ApiProposal } from "@one/core-client/api";
import {
  MANAGED_AI_BASE_URL,
  MANAGED_AI_MODEL,
  requestChatCompletion,
} from "@one/core-client/compiler";
import type { HydratedArtifact, MetricCatalogItem } from "@one/core-client/contract";
import {
  designOf,
  detectThemeId,
  themedDesign,
  WIDGET_THEMES,
  type WidgetThemeId,
} from "@one/core-client/design";
import { ChartCircle, ChartSurface } from "@unikit-bridge/ui/chart";
import { A2UIRenderer } from "../renderer/A2UIRenderer";
import { CompilerSettingsCard } from "./CompilerSettings";
import type { CompilerController } from "../useCompiler";
import type { Engine } from "../useEngine";
import { chatPrompt, localReply, parseReply, recipeOf, type Turn } from "./widgetChat";

const EXAMPLE_BY_METRIC: Record<string, string> = {
  "daily.water.liters": "물 마시기 2L 목표 링",
  "daily.reading.minutes": "매일 독서 30분 링",
  "daily.focus.minutes": "최근 7일 집중 시간",
  "daily.coffee.cups": "오늘 커피 요약 카드",
  "daily.habit.done": "30일 습관 달력",
  "usage.api.cost.daily": "API 비용 한눈에 보기",
  "usage.ai.quota.remaining": "AI 한도 링으로 보기",
  "github.commits.daily": "최근 7일 커밋 요약",
  "github.prs.merged": "병합된 PR 모아보기",
  "health.steps.daily": "오늘 걸음 수 목표 링",
  "health.sleep.duration": "최근 7일 수면 시간",
};

function isLightHex(hex: string | undefined): boolean {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 140;
}

function buildSuggestions(
  sources: MetricCatalogItem[],
  item: HydratedArtifact | undefined,
): string[] {
  if (!item) {
    return sources
      .filter((s) => s.connected)
      .slice(0, 4)
      .map((s) => EXAMPLE_BY_METRIC[s.key] ?? `${s.displayName} 위젯 만들기`);
  }
  const current = recipeOf(item);
  if (!current) return ["최근 30일로 바꿔줘", "숫자 카드로 바꾸기"];
  const chips: string[] = [];
  if (current.chart === "stat" || current.chart === "ring") {
    if (!current.canvas) chips.push("프리셋 디자인 입히기");
    else if (isLightHex(current.canvas.background)) chips.push("어두운 테마로 바꾸기");
    else chips.push("밝은 테마로 바꾸기");
  }
  chips.push(current.days === 30 ? "최근 7일로 보기" : "최근 30일로 바꿔줘");
  if (current.chart === "stat") {
    if (
      current.metric === "usage.ai.quota.remaining" ||
      current.metric === "health.steps.daily" ||
      current.goal
    ) {
      chips.push("목표 링으로 바꾸기");
    } else {
      chips.push("활동 달력으로 보기");
    }
  } else {
    chips.push("숫자 카드로 바꾸기");
  }
  return chips;
}

export function WidgetComposer({
  active,
  engine,
  compiler,
  go,
  sharePrompt,
  openVerification,
  parentId,
}: {
  active: boolean;
  openVerification?: (url:string)=>Promise<unknown>;
  sharePrompt?: (message: string) => Promise<unknown>;
  engine: Engine;
  compiler: CompilerController;
  go: (tab: string, id?: string) => void;
  parentId?: string;
}) {
  const { snapshot, client } = engine;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState<{
    item: HydratedArtifact;
    recipeJson: string;
    api?: ApiDraft;
  }>();
  const [proposal, setProposal] = useState<ApiProposal>();
  const [request, setRequest] = useState("");
  const [external, setExternal] = useState(false);
  const [history, setHistory] = useState(false);
  const [configure, setConfigure] = useState(false);
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");

  const parent = snapshot?.pinned.find((x) => x.artifact.id === parentId);
  const item = draft?.item ?? parent;
  const sources = snapshot?.sources ?? [];
  const connected = sources.some((m) => m.connected);
  const settings = compiler.state?.ready ? compiler.state.settings : undefined;
  const busy = !!pending || engine.busy || compiler.running !== "idle";
  const text = request.trim();
  const goals = Object.fromEntries(
    (snapshot?.policies ?? [])
      .filter((p) => p.actionType === "goal_target" && Number(p.parameters.targetValue) > 0)
      .flatMap((p) => p.relatedMetricKeys.map((k) => [k, Number(p.parameters.targetValue)])),
  );
  const promptFor = (input: string) => chatPrompt(sources, item, turns, input);

  async function share() {
    if (!text) return;
    try {
      if (sharePrompt) await sharePrompt(promptFor(text));
      else {
        await navigator.clipboard.writeText(promptFor(text));
        toast.success("안내문을 복사했습니다.");
      }
    } catch {
      setError("공유하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  async function send(override?: string) {
    const promptText = (override ?? request).trim();
    if (busy || !promptText) return;
    setPending(promptText);
    setError("");
    try {
      const useLocal = !external && (!settings || /^배치\s*[:：]/.test(promptText));
      const result = external
        ? parseReply(reply)
        : useLocal
          ? localReply(sources, item, promptText, turns.at(-1), goals)
          : parseReply(
              await requestChatCompletion(settings!, [
                { role: "user", content: promptFor(promptText) },
              ]),
            );
      let answer = result.question ?? "";
      if ("proposal" in result && result.proposal) {
        if (parentId) throw new Error("새 연결은 새 위젯 대화에서 만들어 주세요.");
        setProposal(result.proposal);
        setDraft(undefined);
        answer = "연결할 주소와 권한을 확인해 주세요. 아직 요청하지 않았습니다.";
      } else if (result.recipeJson) {
        const recipeJson = result.recipeJson;
        const api = draft?.api ? { ...draft.api, recipeJson } : undefined;
        const preview = api
          ? await client.apiWidget({ ...api, apply: false })
          : await client.widgetChat({
              recipeJson,
              parentId: parentId ?? null,
              apply: false,
            });
        setDraft({ item: preview, recipeJson, api });
        answer = `${preview.artifact.title} · 최근 ${preview.artifact.queries[0]!.rangeDays}일 기준으로 미리보기를 만들었어요.`;
      }
      setHistory(false);
      setTurns((prev) => [...prev, { request: promptText, answer }]);
      if (!override) setRequest("");
      setReply("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending("");
    }
  }

  function tapExample(label: string) {
    if (busy) return;
    if (!settings && !external) {
      void send(label);
    } else {
      setRequest(label);
    }
  }

  function apply() {
    if (!draft) return;
    void engine.run(
      async () => {
        const saved = draft.api
          ? await client.apiWidget({ ...draft.api, apply: true })
          : await client.widgetChat({
              recipeJson: draft.recipeJson,
              parentId: parentId ?? null,
              apply: true,
            });
        return { saved, next: await client.getSnapshot({}) };
      },
      ({ saved, next }) => {
        engine.setSnapshot(next);
        go("pinned", saved.artifact.id);
        toast.success(
          parentId
            ? "수정했습니다. 위젯의 버전 기록에서 언제든 복원할 수 있어요."
            : "보드에 추가했습니다.",
        );
      },
    );
  }

  function finishProposal(answer: string) {
    setProposal(undefined);
    setTurns((prev) => prev.map((turn, i) => (i === prev.length - 1 ? { ...turn, answer } : turn)));
  }

  async function applyThemePreset(themeId: WidgetThemeId | "plain") {
    const currentRecipe = item ? recipeOf(item) : undefined;
    if (busy || !currentRecipe || !["stat", "ring"].includes(currentRecipe.chart)) return;
    setPending("스타일 적용 중…");
    setError("");
    try {
      const nextRecipe = {
        ...currentRecipe,
        canvas:
          themeId === "plain"
            ? undefined
            : themedDesign(themeId, currentRecipe.chart === "ring"),
        layout: themeId === "plain" ? currentRecipe.layout : undefined,
      };
      const recipeJson = JSON.stringify(nextRecipe);
      const api = draft?.api ? { ...draft.api, recipeJson } : undefined;
      const preview = api
        ? await client.apiWidget({ ...api, apply: false })
        : await client.widgetChat({
            recipeJson,
            parentId: parentId ?? null,
            apply: false,
          });
      setDraft({ item: preview, recipeJson, api });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending("");
    }
  }

  async function enableBetaAi() {
    if (busy) return;
    try {
      await compiler.save({
        mode: "managed",
        baseUrl: MANAGED_AI_BASE_URL,
        apiKey: "",
        model: MANAGED_AI_MODEL,
        autoGrow: false,
      });
      toast.success("One 무료 베타 AI를 연결했습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function resetComposer() {
    setProposal(undefined);
    setDraft(undefined);
    setTurns([]);
    setRequest("");
    setReply("");
    setError("");
    go("chat");
  }

  if (parentId && !parent) {
    return (
      <Empty className="border border-solid border-border bg-card">
        <EmptyTitle>원본 위젯이 변경되었어요</EmptyTitle>
        <EmptyDescription>보드에서 최신 카드를 다시 열어 수정해 주세요.</EmptyDescription>
        <Button onPress={() => go("pinned")}>보드로 돌아가기</Button>
      </Empty>
    );
  }

  const suggestions = buildSuggestions(sources, item);
  const isCanvas = item ? Boolean(designOf(item)) : false;
  const visibleTurns = history ? turns : turns.slice(-2);

  return (
    <View className="w-full max-w-2xl self-center gap-4 py-1">
      <View className="gap-2">
        <View className="flex-row items-center justify-between gap-2">
          <Text
            accessibilityRole="heading"
            className="min-w-0 flex-1 text-xl font-semibold tracking-tight text-foreground"
          >
            {parent ? `${parent.artifact.title} 수정` : "위젯 만들기"}
          </Text>
          {(turns.length > 0 || draft || parent) && (
            <Button variant="ghost" size="sm" disabled={busy} onPress={resetComposer}>
              새 대화
            </Button>
          )}
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <Badge variant={settings && !external ? "secondary" : "outline"}>
            {external
              ? "외부 AI 직접 연결"
              : settings
                ? `${
                    settings.mode === "managed"
                      ? "One 베타 AI"
                      : settings.mode === "byok"
                        ? "클라우드 AI"
                        : "개인 서버 AI"
                  } · ${settings.model}`
                : "기기 프리셋 · 외부 전송 없음"}
          </Badge>
          {!settings && !external && (
            <>
              <Button size="sm" variant="secondary" disabled={busy} onPress={() => void enableBetaAi()}>
                무료 베타 AI 켜기
              </Button>
              <Button variant="ghost" size="sm" onPress={() => setConfigure(!configure)}>
                {configure ? "AI 설정 접기" : "직접 연결"}
                {configure ? (
                  <ChevronUpIcon className="size-4 text-foreground" />
                ) : (
                  <ChevronDownIcon className="size-4 text-foreground" />
                )}
              </Button>
            </>
          )}
        </View>
      </View>

      {proposal ? (
        active &&
        snapshot && (
          <ApiPermission
            engine={engine}
            snapshot={snapshot}
            ai={settings}
            proposal={proposal}
            openVerification={openVerification}
            external={external}
            onPreview={(item, api) => {
              setDraft({ item, recipeJson: api.recipeJson, api });
              finishProposal(
                "조회한 숫자로 미리보기를 만들었습니다. 보드에 추가하기 전에는 저장되지 않습니다.",
              );
            }}
            cancel={() => finishProposal("연결하지 않았습니다.")}
          />
        )
      ) : (
        <>
          {!turns.length && !item && (
            <View className="gap-1.5 rounded-2xl border border-border bg-card px-4 py-3.5">
              <Text className="text-sm font-medium text-foreground">
                어떤 정보를 어떻게 보고 싶으신가요?
              </Text>
              <Text className="text-xs text-muted-foreground">
                {settings || external
                  ? "필요한 데이터가 없으면 AI가 연결을 제안합니다. 인증은 별도 보안 입력창에서 진행하세요."
                  : connected
                    ? "기기 예시로 시작하거나 AI를 연결해 새 API를 요청하세요."
                    : "AI를 연결하거나 외부 AI를 선택하면 데이터 연결부터 대화로 시작할 수 있어요."}
              </Text>
            </View>
          )}

          {item && (
            <View className="w-full max-w-lg self-center gap-3">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-row items-center gap-2">
                  <Badge variant={draft ? "default" : "secondary"}>
                    {draft ? "미리보기" : "현재 위젯"}
                  </Badge>
                  <Text className="text-sm font-semibold text-foreground">
                    {item.artifact.title}
                  </Text>
                </View>
                <Text className="text-xs text-muted-foreground">
                  {`최근 ${item.artifact.queries[0]?.rangeDays ?? 7}일`}
                </Text>
              </View>
              {isCanvas ? (
                <A2UIRenderer item={item} />
              ) : (
                <Card className="border-border bg-card py-4">
                  <CardContent>
                    <A2UIRenderer item={item} />
                  </CardContent>
                </Card>
              )}
              {(() => {
                const currentRecipe = recipeOf(item);
                const activeTheme = detectThemeId(designOf(item));
                if (!currentRecipe || !["stat", "ring"].includes(currentRecipe.chart)) return null;
                return (
                  <View className="gap-1.5">
                    <Text className="px-1 text-xs text-muted-foreground">위젯 스타일 테마</Text>
                    <View className="flex-row flex-wrap gap-1.5">
                      {WIDGET_THEMES.map((theme) => (
                        <Button
                          key={theme.id}
                          size="sm"
                          variant={activeTheme === theme.id ? "default" : "outline"}
                          disabled={busy}
                          onPress={() => void applyThemePreset(theme.id)}
                        >
                          <ChartSurface width={10} height={10}>
                            <ChartCircle cx={5} cy={5} r={4.5} fill={theme.accent} />
                          </ChartSurface>
                          {theme.label}
                        </Button>
                      ))}
                      <Button
                        size="sm"
                        variant={!isCanvas ? "default" : "ghost"}
                        disabled={busy}
                        onPress={() => void applyThemePreset("plain")}
                      >
                        기본 카드
                      </Button>
                    </View>
                  </View>
                );
              })()}
              {draft && (
                <View className="flex-row flex-wrap gap-2">
                  <Button size="sm" disabled={busy} onPress={apply}>
                    {draft.api ? "연결 저장 후 보드에 추가" : parent ? "수정 적용" : "보드에 추가"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onPress={() => {
                      setDraft(undefined);
                      setTurns([]);
                      setError("");
                      setRequest("");
                      setReply("");
                    }}
                  >
                    초안 버리기
                  </Button>
                </View>
              )}
            </View>
          )}

          {turns.length > 2 && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onPress={() => setHistory(!history)}
            >
              {history ? "이전 대화 접기" : `이전 대화 ${turns.length - 2}개 보기`}
            </Button>
          )}

          {visibleTurns.map((t, i) => (
            <View key={i} className="gap-2.5">
              <View className="max-w-md self-end rounded-2xl bg-primary px-4 py-2.5">
                <Text className="text-sm text-primary-foreground">{t.request}</Text>
              </View>
              <View className="max-w-md self-start gap-2 rounded-2xl border border-border bg-card px-4 py-2.5">
                <Text className="text-sm text-foreground">{t.answer}</Text>
                {!settings && !external && t.answer.includes("AI를 연결") && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="self-start"
                    onPress={() => setConfigure(true)}
                  >
                    AI 연결 설정 열기
                  </Button>
                )}
              </View>
            </View>
          ))}

          {!!pending && (
            <View className="gap-2.5">
              <View className="max-w-md self-end rounded-2xl bg-primary px-4 py-2.5">
                <Text className="text-sm text-primary-foreground">{pending}</Text>
              </View>
              <View className="flex-row items-center gap-2 self-start rounded-2xl border border-border bg-card px-4 py-2.5">
                <Spinner />
                <Text className="text-sm text-muted-foreground">
                  {settings ? "AI가 디자인을 구상하는 중…" : "미리보기 만드는 중…"}
                </Text>
              </View>
            </View>
          )}

          {suggestions.length > 0 && (
            <View className="gap-1.5">
              <Text className="px-1 text-xs text-muted-foreground">
                {!settings && !external ? "한 번 눌러 바로 미리보기" : "눌러서 요청 채우기"}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {suggestions.map((label) => (
                  <Button
                    key={label}
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onPress={() => tapExample(label)}
                  >
                    {label}
                  </Button>
                ))}
              </View>
            </View>
          )}

          <View className="gap-3 rounded-2xl border border-border bg-card p-4">
            <Text className="text-xs text-muted-foreground">
              대화에 키나 비밀번호를 입력하지 마세요. 인증이 필요하면 보안 입력창이 열립니다.
            </Text>
            <Textarea
              className="h-20"
              accessibilityLabel="위젯 대화"
              value={request}
              onChangeText={setRequest}
              maxLength={1000}
              placeholder={
                item
                  ? settings
                    ? "예: 숫자를 왼쪽에 크게 두고 오른쪽에 은은한 막대를 넣어줘"
                    : "예: 제목을 '이번 주 커밋'으로, 최근 30일로 바꿔줘"
                  : settings
                    ? "예: API 비용을 어두운 대시보드 카드로 디자인해 줘"
                    : "예: 최근 7일 커밋을 링이나 숫자 카드로 보여줘"
              }
            />
            {external && (
              <View className="gap-2.5 rounded-xl border border-border bg-muted p-3">
                <Text className="text-xs text-muted-foreground">
                  1. 요청을 적은 뒤 안내문을 외부 AI에 전달하세요. 2. 받은 JSON 응답을 아래에
                  붙여넣으세요.
                </Text>
                <Button size="sm" variant="outline" disabled={busy || !text} onPress={share}>
                  {sharePrompt ? "외부 AI에 안내문 공유" : "외부 AI용 안내문 복사"}
                </Button>
                <Textarea
                  accessibilityLabel="외부 AI 응답"
                  value={reply}
                  onChangeText={setReply}
                  placeholder="외부 AI가 답한 JSON을 붙여넣으세요"
                />
              </View>
            )}
            {!!error && <Text className="text-sm text-destructive">{error}</Text>}
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <View className="flex-row flex-wrap items-center gap-1">
                {!external && (
                  <Button size="sm" variant="ghost" onPress={() => setConfigure(!configure)}>
                    {configure ? "설정 접기" : settings ? "AI 설정" : "AI 연결"}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onPress={() => {
                    setExternal(!external);
                    setReply("");
                    setError("");
                  }}
                >
                  {external ? "직접 입력으로" : "외부 AI 복사"}
                </Button>
              </View>
              <Button
                size="sm"
                disabled={busy || !text || (external && !reply.trim())}
                onPress={() => void send()}
              >
                {external ? "응답 적용" : "보내기"}
              </Button>
            </View>
          </View>
        </>
      )}

      {active && configure && !external && (
        <CompilerSettingsCard compiler={compiler} snapshot={snapshot} />
      )}
    </View>
  );
}
