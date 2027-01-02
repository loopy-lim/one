import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Button, submitOnEnter } from "../primitives/Controls";
import { OneIcon } from "../primitives/OneIcon";
import { Reveal } from "../primitives/Reveal";
import { Card, CardContent, Spinner, Textarea, toast } from "@unikit-bridge/ui";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ScrollView,
  Text,
  TextInput,
  View,
} from "@unikit-bridge/ui/primitives";
import { ChartCircle, ChartSurface } from "@unikit-bridge/ui/chart";
import { activityOf, compatibleData } from "@one/core-client/activity";
import { creationError } from "./creationError";
import { compilerModels, requestChatCompletion } from "@one/core-client/compiler";
import { compilerDraftOf } from "../compilerText";
import { ModelPicker } from "./ModelPicker";
import { ApiFinder, type AiDiscovery } from "./ApiFinder";
import { apiSearchQuery, metricProposal, suggestedMetric } from "@one/core-client/apiDirectory";
import type { ApiProposal } from "@one/core-client/api";
import type { HydratedArtifact } from "@one/core-client/contract";
import {
  designOf,
  detectThemeId,
  themedDesign,
  WIDGET_THEMES,
  type WidgetThemeId,
} from "@one/core-client/design";
import {
  defaultTool,
  toolColors,
  toolDesign,
  toolKinds,
  toolNames,
  toolOf,
  type Tool,
} from "@one/core-client/toolDesign";
import { A2UIRenderer } from "../renderer/A2UIRenderer";
import type { CompilerController } from "../useCompiler";
import type { Engine } from "../useEngine";
import { RecipeEditor, type EditForm } from "./RecipeEditor";
import { ManualBuilder, type ManualForm } from "./ManualBuilder";
import { manualRecipe } from "./manualRecipe";
import { MetricGridBuilder, type GridForm } from "./MetricGridBuilder";
import { ActivityActions } from "./ActivityActions";
import { ApiPermission, type ApiDraft } from "./ApiPermission";
import { CodexModelPicker, useCodex } from "./CodexConnection";
import {
  apiDiscoveryPrompt,
  chatPrompt,
  isSimpleMetricRequest,
  localReply,
  parseReply,
  previewMetric,
  recipeOf,
  type Turn,
} from "./widgetChat";
import { setupDestination, subscriptionProvider } from "./setup";
import { chatSelection, widgetSet } from "./chatSelection";

const quickStarts = [
  ["할 일 목록", "list", "check"],
  ["메모", "text", "design"],
  ["횟수 세기", "number", "plus"],
  ["타이머", "timer", "focus"],
] as const;

interface Draft {
  item: HydratedArtifact;
  recipeJson: string;
  api?: ApiDraft;
}

export function WidgetComposer({
  onFooterHeight,
  isDesktop,
  back,
  subscribeBack,
  active,
  engine,
  compiler,
  go,
  sharePrompt,
  openVerification,
  parentId,
  designFirst,
}: {
  onFooterHeight: (height: number) => void;
  active: boolean;
  isDesktop: boolean;
  back?: () => boolean;
  subscribeBack?: (handler: () => boolean) => () => void;
  designFirst?: boolean;
  openVerification?: (url: string) => Promise<unknown>;
  sharePrompt?: (message: string) => Promise<unknown>;
  engine: Engine;
  compiler: CompilerController;
  go: (tab: string, id?: string, request?: string) => void;
  parentId?: string;
}) {
  const { snapshot, client } = engine;
  const visible = useRef(active);
  useEffect(() => {
    visible.current = active;
    return () => {
      visible.current = false;
    };
  }, [active]);
  const [returnTo, setReturnTo] = useState<"studio" | "chat">();
  const [savedId, setSavedId] = useState<string>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const composerInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [upcoming, setUpcoming] = useState<Draft[]>([]);
  const [batchSize, setBatchSize] = useState(0);
  const [examples, setExamples] = useState(false);
  const manualForm = useRef<ManualForm>(undefined);
  const gridForm = useRef<GridForm>(undefined);
  const gridEdit = useRef<GridForm>(undefined);
  const recipeEdit = useRef<EditForm>(undefined);
  function clearEdits() {
    gridEdit.current = undefined;
    recipeEdit.current = undefined;
  }
  const [proposal, setProposal] = useState<ApiProposal>();
  const [request, setRequest] = useState("");
  const [reply, setReply] = useState("");
  const [external, setExternal] = useState(false);
  const [configure, setConfigure] = useState(false);
  const [editing, setEditing] = useState(false);
  const [manual, setManual] = useState<false | "record" | "grid" | "api">(false);
  const [finderQuery, setFinderQuery] = useState("");
  const [serverSelected, setServerSelected] = useState(false);
  const [savingModel, setSavingModel] = useState(false);
  const [offline, setOffline] = useState<false | "manual" | "user">(false);
  const [styles, setStyles] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [talking, setTalking] = useState(!!parentId && !designFirst);
  const [pending, setPending] = useState("");
  const sending = useRef(false);
  const [error, setError] = useState("");
  const parent = snapshot?.pinned.find((x) => x.artifact.id === parentId);
  const item = draft?.item ?? parent;
  const recipe = item && recipeOf(item);
  const sources = snapshot?.sources ?? [];
  const record = recipe?.activity;
  const tool = item && toolOf(item);
  const choices = toolKinds(record);
  const studio = !!item && !talking && !proposal;
  const recordKey = draft && record ? (JSON.parse(draft.recipeJson).metric as string) : undefined;
  const matching =
    !parent && record && snapshot
      ? snapshot.pinned.filter((saved, index, all) => {
          const data = activityOf(saved);
          return (
            data &&
            compatibleData(data, record) &&
            all.findIndex(
              (i) => i.artifact.queries[0]?.metricKey === saved.artifact.queries[0]?.metricKey,
            ) === index
          );
        })
      : [];
  const login = useCodex();
  const server = compiler.state?.ready ? compiler.state.settings : undefined;
  const serverLabel =
    server?.mode === "managed"
      ? "One 베타 AI"
      : server?.mode === "byok"
        ? "클라우드 AI"
        : "개인 서버";
  const preferServer = serverSelected && !!server;
  const codex = login?.status === "ready" && !offline && !preferServer ? login.bridge : undefined;
  const settings = !offline && !codex ? server : undefined;
  const authBusy = !offline && !preferServer && login && !["ready", "off"].includes(login.status);
  const busy =
    !!pending || savingModel || !!login?.savingModel || engine.busy || compiler.running !== "idle";
  const text = request.trim();
  const creating = !item && !external;
  const apiUrl = creating ? text.match(/https?:\/\/[^\s]+/i)?.[0] : undefined;
  const suggestion = creating && !apiUrl ? suggestedMetric(text) : undefined;
  const searchQuery = creating ? apiSearchQuery(text) : undefined;
  const setup = creating && !apiUrl && !suggestion ? setupDestination(text) : undefined;
  const explore = !!apiUrl || !!suggestion || (!setup && searchQuery !== undefined);
  const selection = !external && !record && !draft?.api ? chatSelection(text) : undefined;
  const simple =
    (creating && isSimpleMetricRequest(text, turns)) ||
    (!!item && (!!selection || (!!recipe?.extraMetrics && !external && !draft?.api)));
  const serverSession = useMemo(
    () => Symbol("compiler"),
    [server?.mode, server?.baseUrl, server?.apiKey],
  );
  const audience = external
    ? "external"
    : codex
      ? `codex:${login?.session}`
      : settings
        ? serverSession
        : undefined;
  const promptFor = (input: string) =>
    chatPrompt(
      sources,
      item,
      turns
        .filter((t) => audience && t.source === audience)
        .map(({ request, answer }) => ({ request, answer })),
      input,
    );
  async function askAiForApi(query: string): Promise<AiDiscovery> {
    const prompt = apiDiscoveryPrompt(sources, query);
    const reply = codex
      ? await codex.generate(prompt)
      : await requestChatCompletion(settings!, [{ role: "user", content: prompt }]);
    const result = parseReply(reply);
    if (result.proposal) return { kind: "proposal", proposal: result.proposal };
    if (result.findApi) return { kind: "findApi", query: result.findApi };
    if (result.question) return { kind: "question", message: result.question };
    return {
      kind: "question",
      message: "연결할 주소를 찾지 못했어요. 서비스의 영문 이름을 공개 목록에서 검색해 보세요.",
    };
  }
  const goals = Object.fromEntries(
    (snapshot?.policies ?? [])
      .filter((p) => p.actionType === "goal_target" && Number(p.parameters.targetValue) > 0)
      .flatMap((p) => p.relatedMetricKeys.map((k) => [k, Number(p.parameters.targetValue)])),
  );

  function reset() {
    sending.current = false;
    setOffline((mode) => (mode === "user" ? mode : false));
    setDiscarding(false);
    setReturnTo(undefined);
    setTalking(false);
    setTurns([]);
    setDraft(undefined);
    setUpcoming([]);
    setBatchSize(0);
    setExamples(false);
    manualForm.current = undefined;
    gridForm.current = undefined;
    clearEdits();
    setProposal(undefined);
    setRequest("");
    setReply("");
    setConfigure(false);
    setStyles(false);
    setExternal(false);
    setError("");
  }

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

  async function prepare(recipeJson: string, sharedKey?: string): Promise<Draft> {
    const parsed = JSON.parse(recipeJson);
    if (parsed.activity && !draft?.api) {
      if (
        !item &&
        !parsed.canvas &&
        !parsed.layout &&
        ["stat", "ring"].includes(parsed.chart) &&
        Array.isArray(parsed.activity.actions)
      ) {
        const kind = toolKinds(parsed.activity)[0];
        if (kind) parsed.canvas = toolDesign(defaultTool(kind));
      }
      parsed.metric = parent?.artifact.queries[0]?.metricKey ?? sharedKey ?? recordKey ?? "$new";
      recipeJson = JSON.stringify(parsed);
    } else if (
      !parent &&
      [parsed.metric, parsed.compare].some(
        (k) => typeof k === "string" && k.startsWith("activity-"),
      )
    ) {
      throw new Error("새 기록의 버튼과 단위를 지정한 뒤 공유 여부를 선택해 주세요.");
    }
    const api = draft?.api && { ...draft.api, recipeJson };
    const result = api
      ? await client.apiWidget({ ...api, apply: false })
      : await client.widgetChat({ recipeJson, parentId: parentId ?? null, apply: false });
    return { item: result, recipeJson, api };
  }

  async function preview(recipeJson: string, sharedKey?: string) {
    const next = await prepare(recipeJson, sharedKey);
    clearEdits();
    setDraft(next);
    return next.item;
  }

  async function previewBatch(json: string, additional: string[] = []) {
    const rest: Draft[] = [];
    for (const recipe of additional) rest.push(await prepare(recipe));
    const first = await preview(json);
    if (rest.length) {
      setUpcoming(rest);
      setBatchSize(rest.length + 1);
    }
    return first;
  }

  async function previewManual(json: string, additional?: string[]) {
    await previewBatch(json, additional);
    setManual(false);
    setRequest("");
    setError("");
    setConfigure(false);
    setTurns([]);
    setTalking(false);
    setOffline((mode) => mode || "manual");
  }

  async function quickStart([title, kind]: (typeof quickStarts)[number]) {
    if (busy || sending.current) return;
    sending.current = true;
    setPending(title);
    setError("");
    try {
      await previewManual(
        JSON.stringify(manualRecipe(title, kind, "", "", [{ label: "", amount: "1" }])),
      );
    } catch (cause) {
      setError(creationError(cause));
    } finally {
      sending.current = false;
      setPending("");
    }
  }

  function openFinder(query: string) {
    setFinderQuery(apiSearchQuery(query) ?? query);
    setManual("api");
  }
  function offerMetric(proposal: ApiProposal) {
    setManual(false);
    setError("");
    setRequest("");
    setProposal(proposal);
    setTurns((prev) => [
      ...prev,
      {
        request: text || proposal.plan.name,
        answer: `${proposal.publisher}에서 조회할 수 있어요. 주소와 항목을 확인해 주세요.`,
      },
    ]);
  }
  async function send() {
    const input = text;
    if (sending.current || busy || !input || (external && !reply.trim())) return;
    if (suggestion) return offerMetric(metricProposal(suggestion));
    if (explore) return openFinder(input);
    if (authBusy) return;
    if (setup) {
      setRequest("");
      go(
        "lab",
        setup.page,
        setup.page === "subscriptions" ? subscriptionProvider(input) : undefined,
      );
      return;
    }
    sending.current = true;
    setConfigure(false);
    setStyles(false);
    setPending(input);
    setRequest("");
    setError("");
    let completed = false;
    try {
      let local = localReply(sources, item, input, turns.at(-1), goals);
      if ((creating || selection) && (simple || (!codex && !settings)) && local.connectSource) {
        if (
          local.connectSource === "daily" &&
          !sources.some((s) => s.source === "daily" && s.sampleCount > 0)
        ) {
          const next = await client.connectSource({ source: "daily", seedDays: 0 });
          engine.setSnapshot(next);
          local = localReply(next.sources, item, input, turns.at(-1), goals);
        }
        if (local.connectSource) {
          if (visible.current)
            go("lab", local.connectSource, selection || widgetSet(input) ? "selection" : input);
          return;
        }
      }
      let result: ReturnType<typeof parseReply> = local;
      if (external) result = parseReply(reply);
      else if (!simple && codex) result = parseReply(await codex.generate(promptFor(input)));
      else if (!simple && settings && !/^배치\s*[:：]/.test(input)) {
        const messages = [{ role: "user" as const, content: promptFor(input) }];
        result = parseReply(await requestChatCompletion(settings, messages));
      }
      if (!visible.current) return;
      let answer = result.question ?? "";
      if (result.findApi) {
        if (item || upcoming.length) throw new Error("새 연결은 새 대화에서 만들어 주세요.");
        openFinder(result.findApi);
        return;
      }
      if (result.proposal) {
        if (parentId || upcoming.length) throw new Error("새 연결은 새 대화에서 만들어 주세요.");
        setProposal(result.proposal);
        setDraft(undefined);
        answer = "연결할 주소와 권한을 확인해 주세요. 아직 요청하지 않았습니다.";
      } else if (result.recipeJson) {
        const output = JSON.parse(result.recipeJson);
        const metricKeys = [
          output.metric,
          ...(Array.isArray(output.extraMetrics) ? output.extraMetrics : []),
        ];
        const missing = sources.find((s) => !s.connected && metricKeys.includes(s.key));
        if (result !== local && !item && missing && !output.activity) {
          go("lab", missing.source, input);
          return;
        }
        if (recipe?.activity && !output.activity) output.activity = recipe.activity;
        if (
          recipe?.condition &&
          result !== local &&
          !output.condition &&
          !/(?:알림|강조|조건)\s*(?:삭제|해제|취소|꺼|없애)/.test(input)
        )
          output.condition = recipe.condition;
        const additional = result === local ? local.additional : undefined;
        if (
          parent &&
          (additional?.length ||
            (selection &&
              (metricKeys.length !== parent.artifact.queries.length ||
                metricKeys.some((key, i) => key !== parent.artifact.queries[i]?.metricKey))))
        ) {
          setError("보드에 저장한 위젯의 지표는 바꿀 수 없어요. 새 위젯으로 만들어 주세요.");
          return;
        }
        if (additional?.length && upcoming.length) {
          setError("지금 검토 중인 위젯을 먼저 추가하거나 건너뛰어 주세요.");
          return;
        }
        const generatedMetric = creating && result !== local && !output.activity;
        const { item: created, basic } = generatedMetric
          ? await previewMetric(output, preview)
          : { item: await previewBatch(JSON.stringify(output), additional), basic: false };
        if (basic) toast.info("AI 디자인을 적용할 수 없어 같은 지표를 기본 카드로 보여드려요.");
        setTalking(!external);
        answer = `${created.artifact.title} · 미리보기`;
      }
      setTurns((prev) => [
        ...prev,
        { request: input, answer, source: result === local ? undefined : audience },
      ]);
      completed = true;
      setReply("");
    } catch (cause) {
      if (codex && !external && !simple) await login?.check();
      setError(creationError(cause, external));
    } finally {
      if (!completed) {
        sending.current = false;
        setRequest((current) => current || request);
      }
      setPending("");
    }
  }

  useEffect(() => {
    if (!pending && request) sending.current = false;
  }, [pending, request]);

  function advance() {
    const [next, ...rest] = upcoming;
    if (!next) return;
    reset();
    setDraft(next);
    setUpcoming(rest);
    setBatchSize(batchSize);
    setOffline(offline);
    setTalking(talking);
  }

  function apply() {
    if (!draft || busy) return;
    setError("");
    void engine.run(
      async () => {
        let id = savedId;
        try {
          if (!id) {
            const saved = draft.api
              ? await client.apiWidget({ ...draft.api, apply: true })
              : await client.widgetChat({
                  recipeJson: draft.recipeJson,
                  parentId: parentId ?? null,
                  apply: true,
                });
            id = saved.artifact.id;
          }
          return { id, next: await client.getSnapshot({}) };
        } catch {
          return { id, next: undefined };
        }
      },
      ({ id, next }) => {
        if (!next) {
          if (id) setSavedId(id);
          else setError("위젯을 저장하지 못했어요. 초안은 그대로 있으니 다시 시도해 주세요.");
          return;
        }
        setSavedId(undefined);
        engine.setSnapshot(next);
        if (upcoming.length) advance();
        else if (visible.current) go("pinned", id);
        else reset();
      },
    );
  }

  async function theme(id?: WidgetThemeId | Tool) {
    if (!recipe || busy) return;
    setPending("디자인 변경");
    setError("");
    try {
      await preview(
        JSON.stringify({
          ...recipe,
          layout: undefined,
          canvas:
            typeof id === "object"
              ? toolDesign(id)
              : id
                ? themedDesign(id, recipe.chart === "ring")
                : undefined,
        }),
      );
    } catch (cause) {
      setError(creationError(cause));
    } finally {
      setPending("");
    }
  }

  const contentHeight = useRef(0);
  async function selectRecord(key: string) {
    if (!draft || busy) return;
    setPending("기록 확인 중");
    setError("");
    try {
      await preview(draft.recipeJson, key);
    } catch (cause) {
      setError(creationError(cause));
    } finally {
      setPending("");
    }
  }
  function cancelProposal() {
    setRequest(turns.at(-1)?.request ?? request);
    setProposal(undefined);
    setTurns((prev) => prev.slice(0, -1));
  }
  function goBack() {
    if (savedId) return back?.() ?? false;
    if (discarding) setDiscarding(false);
    else if (editing) setEditing(false);
    else if (manual) setManual(false);
    else if (configure) setConfigure(false);
    else if (styles && studio) setStyles(false);
    else if (examples && !draft && !turns.length) setExamples(false);
    else if (proposal) cancelProposal();
    else if (returnTo) {
      setTalking(returnTo === "chat");
      setReturnTo(undefined);
    } else if (draft) setDiscarding(true);
    else if (parentId && !designFirst && !talking) setTalking(true);
    else return back?.() ?? false;
    return true;
  }
  useEffect(
    () => (active && manual !== "api" ? subscribeBack?.(goBack) : undefined),
    [
      active,
      subscribeBack,
      back,
      editing,
      manual,
      configure,
      examples,
      styles,
      studio,
      proposal,
      talking,
      draft,
      returnTo,
      savedId,
      parentId,
      designFirst,
      turns,
      discarding,
    ],
  );
  useEffect(() => {
    if (active && (manual || editing)) onFooterHeight?.(0);
  }, [active, manual, editing, onFooterHeight]);
  if (parentId && !parent) return <Button onPress={() => go("pinned")}>보드로 돌아가기</Button>;
  if (savedId)
    return (
      <View className="w-full max-w-lg gap-3 self-center p-3">
        <Text accessibilityRole="alert" className="text-sm text-foreground">
          위젯은 저장했지만 보드를 불러오지 못했어요.
        </Text>
        <Button disabled={busy} onPress={apply}>
          보드 다시 불러오기
        </Button>
      </View>
    );
  const activeTheme = item && detectThemeId(designOf(item));
  const latest = turns.at(-1);
  if (manual === "api")
    return active ? (
      <ApiFinder
        query={finderQuery}
        aiAsk={codex || settings ? askAiForApi : undefined}
        onProposal={offerMetric}
        engine={engine}
        initial={apiUrl ?? ""}
        subscribeBack={subscribeBack}
        close={() => setManual(false)}
        onPreview={(item, api) => {
          reset();
          setManual(false);
          setOffline((mode) => mode || "manual");
          setDraft({ item, api, recipeJson: api.recipeJson });
        }}
      />
    ) : null;
  if (manual === "grid" || (editing && recipe?.extraMetrics))
    return (
      <MetricGridBuilder
        form={manual ? gridForm : gridEdit}
        sources={sources}
        recipe={recipe}
        locked={!!parent}
        openSource={(source) => go("lab", source, "grid")}
        close={() => {
          setManual(false);
          setEditing(false);
        }}
        preview={async (json, additional) => {
          if (manual) await previewManual(json, additional);
          else await preview(json);
          setError("");
        }}
      />
    );
  if (manual)
    return (
      <ManualBuilder
        form={manualForm}
        initial={text.length <= 40 ? text : ""}
        close={() => setManual(false)}
        create={previewManual}
      />
    );
  if (editing && recipe)
    return (
      <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
        <View className="w-full max-w-lg self-center gap-3 px-3 pb-3 pt-1">
          <View className="flex-row items-center">
            <Button
              variant="ghost"
              size="icon"
              accessibilityLabel="편집으로 돌아가기"
              onPress={goBack}
            >
              <ArrowLeftIcon className="size-5 text-foreground" />
            </Button>
            <Text className="text-lg font-semibold text-foreground">직접 수정</Text>
          </View>
          <Text className="text-sm text-muted-foreground">
            AI에 보내지 않습니다. 미리보기 후 저장하세요.
          </Text>
          <RecipeEditor
            form={recipeEdit}
            renameRecord={!parent && recordKey === "$new"}
            recipe={recipe}
            preview={preview}
            close={() => setEditing(false)}
          />
        </View>
      </ScrollView>
    );
  const empty = !turns.length && !item && !pending && !external && !configure && !proposal;
  const reviewing = !discarding && (studio || (draft && !configure && !proposal && !external));
  const aiLabel = codex ? "Codex" : !settings ? "AI 연결" : serverLabel;
  const more = !pending && !settings && !codex && latest && !item && !external && !proposal;
  const saveLabel = draft?.api
    ? "연결하고 추가"
    : parent
      ? "수정 적용"
      : upcoming.length
        ? "추가하고 다음"
        : "보드에 추가";
  const messages = pending && !studio ? [...turns, { request: pending, answer: "" }] : turns;
  const exampleRequests = [
    "독서 30분",
    "기타 연습 타이머",
    "물과 독서 같이 보여줘",
    "메모, 타이머 따로 만들어줘",
  ];
  const model = !external && !authBusy ? (codex ? login?.model : settings?.model) : undefined;
  const modeLabel = external ? "외부 AI" : offline ? "기기 모드" : authBusy ? "연결 확인" : aiLabel;
  async function saveModel(model: string) {
    if (!settings || busy) return;
    setSavingModel(true);
    try {
      await compiler.save({ ...compilerDraftOf(settings), model });
      setConfigure(false);
    } finally {
      setSavingModel(false);
    }
  }
  const sendHint = simple
    ? "기기에서 미리보기"
    : `${external ? "외부 AI 공유" : `${aiLabel}에 전송`} · 비밀번호와 키는 제외하세요.`;
  const submitProps = isDesktop
    ? { rows: 1, onKeyDown: external ? undefined : submitOnEnter(send) }
    : external
      ? {}
      : {
          submitBehavior: "submit",
          returnKeyType: "send",
          onSubmitEditing: () => void send(),
        };
  const scrollToLatest = () => {
    if (
      !studio &&
      !authBusy &&
      !configure &&
      !proposal &&
      !external &&
      (turns.length || pending || error)
    )
      scroll.current?.scrollTo({ y: contentHeight.current, animated: false });
  };
  return (
    <View className="w-full max-w-2xl min-h-0 flex-1 self-center bg-background web:md:max-h-192 web:md:my-auto">
      <View className="flex-row items-center justify-between gap-1 px-2 py-1">
        <Button size="icon" variant="ghost" accessibilityLabel="뒤로" onPress={goBack}>
          <ArrowLeftIcon className="size-5 text-foreground" />
        </Button>
        <Text
          accessibilityRole="heading"
          className="min-w-0 flex-1 text-lg font-semibold text-foreground"
        >
          {batchSize > 1
            ? `${batchSize - upcoming.length} / ${batchSize}`
            : studio
              ? parent
                ? "위젯 편집"
                : "미리보기"
              : parent
                ? "대화로 수정"
                : "만들기"}
        </Text>
        {reviewing && upcoming.length > 0 && (
          <Button variant="ghost" size="sm" disabled={busy} onPress={advance}>
            건너뛰기
          </Button>
        )}
        {studio && recipe && (
          <Button
            accessibilityLabel="직접 수정"
            size="sm"
            variant="ghost"
            disabled={busy}
            onPress={() => setEditing(true)}
          >
            <OneIcon name="design" tone="foreground" />
            직접 수정
          </Button>
        )}
        {!studio && !item && (turns.length > 0 || external) && (
          <Button
            size="icon"
            accessibilityLabel="새 대화"
            variant="ghost"
            disabled={busy}
            onPress={reset}
          >
            <OneIcon name="plus" tone="foreground" />
          </Button>
        )}
        {!proposal && !studio && !upcoming.length && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            className="max-w-48 shrink rounded-full bg-muted px-3"
            aria-expanded={configure}
            accessibilityLabel={configure ? "닫기" : model ? `모델 변경: ${model}` : modeLabel}
            onPress={() => {
              if (!configure) scroll.current?.scrollTo({ y: 0, animated: false });
              setConfigure(!configure);
            }}
          >
            {configure ? (
              "닫기"
            ) : model ? (
              <Text
                numberOfLines={1}
                className="min-w-0 shrink text-sm font-medium text-foreground web:truncate"
              >
                {model}
              </Text>
            ) : (
              modeLabel
            )}
            {!configure && <ChevronDownIcon className="size-4 text-muted-foreground" />}
          </Button>
        )}
      </View>
      <ScrollView
        key={studio ? "studio" : "conversation"}
        ref={scroll}
        className="min-h-0 flex-1"
        keyboardShouldPersistTaps="handled"
        {...(!isDesktop && { onLayout: scrollToLatest })}
        onContentSizeChange={(_, height) => {
          contentHeight.current = height;
          scrollToLatest();
        }}
      >
        <View className={empty ? "gap-3 px-3 pb-3 pt-1 web:md:pt-12" : "gap-3 px-3 pb-3 pt-1"}>
          {!studio && item && !draft && !proposal && !configure && (
            <View className="w-full max-w-lg gap-2 self-center">
              <View className="flex-row items-center gap-2">
                <Text className="min-w-0 flex-1 text-base font-semibold text-foreground">
                  {item.artifact.title}
                </Text>
                {!returnTo && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onPress={() => setTalking(false)}
                  >
                    편집
                  </Button>
                )}
              </View>
              <View className="w-full max-w-sm self-center" pointerEvents="none">
                <A2UIRenderer item={item} osWidget />
              </View>
              <Text className="text-sm text-muted-foreground">
                무엇을 바꿀까요? 제목이나 원하는 모양을 알려 주세요.
              </Text>
            </View>
          )}
          {!studio && active && authBusy && !proposal && login.status !== "loading" && (
            <Button variant="outline" onPress={() => go("lab", "codex")}>
              ChatGPT 연결 확인
            </Button>
          )}
          {!studio && active && configure && (
            <View className="w-full max-w-lg gap-2 self-center pt-2">
              {!!model && (
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="text-base font-semibold text-foreground">{aiLabel} 모델</Text>
                  {server && login?.status === "ready" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onPress={() => setServerSelected(!!codex)}
                    >
                      {codex ? `${serverLabel} 사용` : "Codex 사용"}
                    </Button>
                  )}
                </View>
              )}
              {model && codex && login && (
                <CodexModelPicker
                  key={login.session}
                  login={login}
                  busy={busy}
                  close={() => setConfigure(false)}
                />
              )}
              {model && settings && (
                <ModelPicker
                  key={`${settings.baseUrl}:${settings.updatedAt}`}
                  current={model}
                  busy={busy}
                  load={(signal) => compilerModels(settings, { signal })}
                  choose={saveModel}
                />
              )}
              {model && settings?.autoGrow && (
                <Text className="text-xs text-muted-foreground">
                  선택한 모델은 자동 위젯 제안에도 사용해요.
                </Text>
              )}
              {authBusy && server && (
                <Button variant="outline" disabled={busy} onPress={() => setServerSelected(true)}>
                  {serverLabel} 사용
                </Button>
              )}
              <Text className="border-t border-border pt-3 text-sm font-semibold text-foreground">
                대화 방식
              </Text>
              <Button
                variant="ghost"
                className="justify-start"
                disabled={busy}
                onPress={() => {
                  setExternal(!external);
                  setConfigure(false);
                  setReply("");
                  setError("");
                }}
              >
                {external ? "앱에서 대화" : "외부 AI 복사"}
              </Button>
              {(login?.status === "ready" || server || authBusy) && (
                <Button
                  variant="ghost"
                  className="justify-start"
                  disabled={busy}
                  onPress={() => {
                    setOffline(offline ? false : "user");
                    setConfigure(false);
                    setExternal(false);
                  }}
                >
                  {offline ? "연결한 AI 사용" : "AI 없이 기기에서 만들기"}
                </Button>
              )}
              {login && (
                <Button
                  variant="ghost"
                  className="justify-start"
                  disabled={busy}
                  onPress={() => {
                    setConfigure(false);
                    go("lab", "codex");
                  }}
                >
                  ChatGPT 설정
                </Button>
              )}
              <Button
                variant="ghost"
                className="justify-start"
                disabled={busy}
                onPress={() => {
                  setConfigure(false);
                  go("lab", "ai");
                }}
              >
                베타 AI 및 서버 설정
              </Button>
            </View>
          )}
          {empty && (
            <View className="gap-2 pt-4">
              <Text className="text-2xl font-semibold tracking-tight text-foreground">
                어떤 위젯을 만들까요?
              </Text>
              <Text className="pb-2 text-sm text-muted-foreground">
                원하는 정보나 서비스 이름을 적어 보세요.
              </Text>
              <Button
                variant="outline"
                className="justify-start gap-3 rounded-xl px-3 py-3"
                disabled={busy}
                accessibilityLabel="API 연결"
                onPress={() => openFinder(text)}
              >
                <OneIcon name="metric" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-sm font-semibold text-foreground">API 연결</Text>
                  <Text className="text-xs text-muted-foreground">
                    서비스 이름으로 주소 찾기 · 직접 입력
                  </Text>
                </View>
                <ArrowRightIcon className="size-4 text-muted-foreground" />
              </Button>
              <View className="gap-1">
                <View className="-mx-1 flex-row flex-wrap">
                  {quickStarts.map((option) => (
                    <View key={option[1]} className="w-1/2 p-1">
                      <Button
                        className="justify-start rounded-xl px-3"
                        variant="secondary"
                        disabled={busy || !!text}
                        onPress={() => void quickStart(option)}
                      >
                        <OneIcon name={option[2]} />
                        {option[0]}
                      </Button>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          )}
          {empty && (
            <View className="flex-row flex-wrap gap-2">
              <Button
                variant="outline"
                className="grow rounded-xl"
                disabled={busy}
                onPress={() => setManual("record")}
              >
                AI 없이 직접 만들기
              </Button>
              <Button
                variant="outline"
                className="grow rounded-xl"
                disabled={busy}
                onPress={() => setManual("grid")}
              >
                여러 지표 묶기
              </Button>
            </View>
          )}
          {empty && !authBusy && (
            <View className="gap-1">
              <Button
                size="sm"
                variant="ghost"
                className="self-start"
                disabled={!!text && !examples}
                aria-expanded={examples}
                onPress={() => setExamples(!examples)}
              >
                {examples ? "문장 예시 접기" : "문장 예시 보기"}
              </Button>
              {examples && (
                <Reveal className="flex-row flex-wrap gap-2">
                  {exampleRequests.map((example) => (
                    <Button
                      key={example}
                      size="sm"
                      variant="outline"
                      className="rounded-xl px-2"
                      disabled={!!text}
                      onPress={() => {
                        setExamples(false);
                        setRequest(example);
                        composerInput.current?.focus();
                      }}
                    >
                      {example}
                    </Button>
                  ))}
                </Reveal>
              )}
            </View>
          )}
          {!studio &&
            !configure &&
            messages.map((turn, index) => (
              <View key={index} className="gap-2">
                <Reveal
                  trigger={index === messages.length - 1}
                  className="max-w-md self-end rounded-2xl bg-primary px-3 py-2"
                >
                  <Text className="text-sm text-primary-foreground">{turn.request}</Text>
                </Reveal>
                {!!turn.answer &&
                  !(draft && turn === latest && turn.answer.endsWith(" · 미리보기")) && (
                    <Reveal
                      trigger={index === messages.length - 1}
                      className="max-w-md self-start rounded-2xl bg-muted px-3 py-2"
                    >
                      <Text className="text-sm text-foreground">{turn.answer}</Text>
                    </Reveal>
                  )}
              </View>
            ))}
          {!studio && !configure && creating && !proposal && !pending && latest && (
            <Button
              size="sm"
              className="self-start"
              variant="outline"
              onPress={() => openFinder(latest.request)}
            >
              API 주소 찾기
            </Button>
          )}
          {!studio && !configure && more && (
            <View className="flex-row flex-wrap gap-2">
              <Button size="sm" variant="outline" onPress={() => setConfigure(true)}>
                AI 연결
              </Button>
              <Button
                size="sm"
                variant="outline"
                onPress={() => setRequest(`${latest.request} 직접 기록 `)}
              >
                직접 기록
              </Button>
            </View>
          )}
          {pending && (studio || !draft) && (
            <View className="flex-row items-center justify-end gap-2">
              <Spinner />
              <Text className="text-sm text-muted-foreground">
                {studio ? pending : "미리보기 준비 중…"}
              </Text>
            </View>
          )}
          {proposal && active && snapshot && (
            <ApiPermission
              engine={engine}
              snapshot={snapshot}
              ai={settings}
              proposal={proposal}
              openVerification={openVerification}
              external={external}
              onPreview={(item, api) => {
                setDraft({ item, recipeJson: api.recipeJson, api });
                setTalking(false);
                setProposal(undefined);
              }}
              cancel={cancelProposal}
            />
          )}
          {item && (studio || (draft && !configure && !proposal && !external)) && (
            <Reveal
              trigger={draft?.recipeJson ?? item.artifact.id}
              className="w-full max-w-lg self-center gap-2"
            >
              {!!upcoming.length && (
                <Text className="text-sm text-muted-foreground">
                  {`다음: ${upcoming.map((next) => next.item.artifact.title).join(" · ")}`}
                </Text>
              )}
              {!tool && (
                <Text className="text-base font-semibold text-foreground">
                  {item.artifact.title}
                </Text>
              )}
              {studio && !!matching.length && (
                <View className="gap-2">
                  <Text className="text-xs font-medium text-muted-foreground">
                    같은 이름의 기록이 있어요
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={busy}
                      variant={recordKey === "$new" ? "default" : "outline"}
                      onPress={() => void selectRecord("$new")}
                    >
                      새 기록
                    </Button>
                    {matching.map((saved, i) => {
                      const key = saved.artifact.queries[0]!.metricKey;
                      return (
                        <Button
                          key={key}
                          size="sm"
                          disabled={busy}
                          variant={recordKey === key ? "default" : "outline"}
                          onPress={() => void selectRecord(key)}
                        >{`${matching.length > 1 ? `${i + 1}. ` : ""}${saved.artifact.title} · ${saved.hydratedQueries.q1?.currentValue ?? 0}${record?.unit} 공유`}</Button>
                      );
                    })}
                  </View>
                </View>
              )}
              {record ? (
                <ActivityActions
                  key={
                    tool
                      ? JSON.stringify([
                          parentId,
                          recordKey ?? parent?.artifact.queries[0]?.metricKey,
                          record,
                          recipe?.goal,
                        ])
                      : (draft?.recipeJson ?? item.artifact.id)
                  }
                  item={item}
                  engine={engine}
                  trial={{
                    recipeJson: draft?.recipeJson ?? JSON.stringify(recipe),
                    parentId: parentId ?? "",
                  }}
                />
              ) : (
                <Card className="border-border bg-card py-3">
                  <CardContent className="gap-2 px-3">
                    <A2UIRenderer item={item} />
                  </CardContent>
                </Card>
              )}
              {studio && !!choices.length && recipe && ["stat", "ring"].includes(recipe.chart) && (
                <View className="gap-2">
                  {(choices.length > 1 || !tool) && (
                    <View className="flex-row flex-wrap gap-2">
                      {choices.map((kind) => (
                        <Button
                          className="grow rounded-xl"
                          key={kind}
                          disabled={busy}
                          variant={tool?.kind === kind ? "default" : "outline"}
                          onPress={() => {
                            if (tool?.kind !== kind) void theme(defaultTool(kind));
                          }}
                        >
                          {toolNames[kind]}
                        </Button>
                      ))}
                    </View>
                  )}
                  {tool && (
                    <View className="flex-row flex-wrap items-center justify-between">
                      <Text className="text-sm font-medium text-foreground">색상</Text>
                      <View className="flex-row flex-wrap">
                        {toolColors.map((p, i) => (
                          <Button
                            key={p.name}
                            size="icon"
                            variant="ghost"
                            className="rounded-full"
                            accessibilityLabel={`${toolNames[tool.kind]} ${p.name}`}
                            aria-pressed={tool.color === i}
                            disabled={busy}
                            onPress={() => void theme({ ...tool, color: i })}
                          >
                            <View
                              className={
                                tool.color === i
                                  ? "rounded-full border-2 border-foreground p-0.5"
                                  : "p-1"
                              }
                            >
                              <View
                                className="size-6 rounded-full"
                                style={{ backgroundColor: p[tool.kind] }}
                              />
                            </View>
                          </Button>
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              )}
              {studio && recipe && ["stat", "ring"].includes(recipe.chart) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-xl"
                  aria-expanded={styles}
                  onPress={() => setStyles(!styles)}
                >
                  {styles ? "디자인 접기" : choices.length ? "다른 디자인" : "디자인 선택"}
                </Button>
              )}
              {studio && styles && (
                <View className="flex-row flex-wrap gap-2">
                  {record && !tool && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onPress={() =>
                        void preview(
                          JSON.stringify({
                            ...recipe,
                            activity: {
                              ...record,
                              position: record.position === "top" ? "bottom" : "top",
                            },
                          }),
                        ).catch((e) => setError(creationError(e)))
                      }
                    >
                      {record.position === "top" ? "버튼 아래로" : "버튼 위로"}
                    </Button>
                  )}
                  {WIDGET_THEMES.map((t) => (
                    <Button
                      key={t.id}
                      size="sm"
                      className="h-11 rounded-xl"
                      variant={activeTheme === t.id ? "default" : "outline"}
                      disabled={busy}
                      onPress={() => void theme(t.id)}
                    >
                      <ChartSurface width={10} height={10}>
                        <ChartCircle cx={5} cy={5} r={4.5} fill={t.accent} />
                      </ChartSurface>
                      {t.label}
                    </Button>
                  ))}
                  <Button variant="ghost" disabled={busy} onPress={() => void theme()}>
                    기본 카드
                  </Button>
                </View>
              )}
              {studio && !parent && !discarding && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onPress={() => setDiscarding(true)}
                >
                  초안 버리기
                </Button>
              )}
            </Reveal>
          )}
          {external && !proposal && !studio && !configure && (
            <View className="gap-2">
              <Text className="text-sm text-muted-foreground">
                아래에 요청을 적고 안내문을 공유하세요. ChatGPT 앱에서 로그인한 뒤 받은 JSON을
                여기에 붙여넣으세요. 요청과 최근 대화, 위젯 설정, 지표 이름이 포함됩니다.
              </Text>
              <Button variant="outline" disabled={busy || !text} onPress={share}>
                {sharePrompt ? "외부 AI에 안내문 공유" : "외부 AI용 안내문 복사"}
              </Button>
              <Textarea
                className="h-20"
                accessibilityLabel="외부 AI 응답"
                value={reply}
                onChangeText={(value) => {
                  setReply(value);
                  setError("");
                }}
                placeholder="응답 JSON 붙여넣기"
              />
              <Button
                variant="ghost"
                onPress={() => {
                  setExternal(false);
                  setReply("");
                }}
              >
                앱에서 대화
              </Button>
            </View>
          )}
        </View>
      </ScrollView>
      <View
        onLayout={({ height }) => {
          if (active) onFooterHeight(height);
        }}
      >
        {!!error && (
          <Text accessibilityRole="alert" className="px-4 py-2 text-sm text-destructive">
            {error}
          </Text>
        )}
        {discarding && (
          <Reveal className="gap-2 bg-muted p-3">
            <Text className="text-sm text-foreground">
              {upcoming.length
                ? `남은 초안 ${upcoming.length + 1}개와 대화를 지울까요?`
                : "저장하지 않은 변경과 대화를 지울까요?"}
            </Text>
            <View className="flex-row gap-2">
              <Button className="grow" variant="outline" onPress={() => setDiscarding(false)}>
                계속 편집
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onPress={() => {
                  reset();
                  if (parent) back?.();
                }}
              >
                버리기
              </Button>
            </View>
          </Reveal>
        )}
        {reviewing && (
          <View className="w-full flex-row flex-wrap items-center gap-2 self-center border-t border-border px-3 pb-1 pt-2">
            <Button
              variant="outline"
              className="grow rounded-xl"
              disabled={busy}
              onPress={() => {
                setReturnTo(returnTo ? undefined : studio ? "studio" : "chat");
                setTalking(studio);
                setConfigure(false);
                setError("");
              }}
            >
              {studio ? "대화로 수정" : "위젯 편집"}
            </Button>
            <Button className="grow rounded-xl" disabled={busy || !draft} onPress={apply}>
              {pending ? "수정 중…" : saveLabel}
            </Button>
          </View>
        )}
        {!proposal && !studio && !discarding && !configure && (
          <View className="gap-1 px-3 pb-2 pt-1">
            {(explore || ((settings || codex || external) && !authBusy)) && (
              <Text className="px-2 text-xs text-muted-foreground">
                {explore
                  ? suggestion
                    ? `${suggestion.provider} · 주소를 확인한 뒤 조회해요.`
                    : apiUrl
                      ? "주소를 확인한 뒤 조회해요. AI에 보내지 않아요."
                      : "서비스 이름으로 API 주소를 찾아요."
                  : setup
                    ? "설정만 열고 AI에는 보내지 않아요."
                    : sendHint}
              </Text>
            )}
            <View className="flex-row items-end gap-1 rounded-3xl bg-muted p-1 web:transition-shadow web:duration-150 web:motion-reduce:transition-none web:focus-within:ring-1 web:focus-within:ring-ring">
              <TextInput
                {...submitProps}
                ref={composerInput}
                multiline
                className="min-h-9 max-h-24 min-w-0 flex-1 bg-transparent px-2.5 py-2 font-sans text-base leading-5 text-foreground placeholder:text-muted-foreground web:field-sizing-content web:resize-none web:outline-none"
                accessibilityLabel="위젯 및 설정 요청"
                value={request}
                onChangeText={(value) => {
                  setRequest(value);
                  setError("");
                }}
                maxLength={1000}
                placeholder={
                  item
                    ? recipe?.extraMetrics
                      ? "예: 최근 30일로 바꿔줘"
                      : "어떻게 바꿀까요?"
                    : "예: 오늘 원달러 환율 알려줘"
                }
              />
              <Button
                size="sm"
                className="min-w-9 rounded-full px-2"
                disabled={busy || (!explore && !!authBusy) || !text || (external && !reply.trim())}
                accessibilityLabel={
                  explore
                    ? apiUrl
                      ? "API 연결 열기"
                      : "API 찾기"
                    : setup
                      ? "설정 열기"
                      : external
                        ? "응답 적용"
                        : "보내기"
                }
                onPress={() => void send()}
              >
                {explore ? (
                  apiUrl ? (
                    "API 연결"
                  ) : (
                    "API 찾기"
                  )
                ) : setup ? (
                  "설정 열기"
                ) : external ? (
                  "응답 적용"
                ) : (
                  <ArrowRightIcon className="size-5 text-primary-foreground" />
                )}
              </Button>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
