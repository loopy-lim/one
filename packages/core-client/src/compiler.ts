import type {
  AppSnapshot,
  CompilerPayload,
  CompilerRunTrigger,
  CompilerSettings,
  CompilerState,
  MetricCatalogItem,
  OneEngineClient,
  RecordCompilerRunInput,
} from "./contract";

import { apiScope, bearer } from "./security";

export type CompilerFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface CompilerDeps {
  fetch?: CompilerFetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export const COMPILER_TIMEOUT_MS = 120_000;
export const MANAGED_AI_BASE_URL = "https://api.one.ll3.kr/v1";
export const MANAGED_AI_MODEL = "one-beta";
const MAX_ATTEMPTS = 2;
const JSON_MODE_REJECTED = new Set([400, 422]);
const HYDRATED_FIELDS = [
  "currentValue",
  "previousValue",
  "deltaPct",
  "targetValue",
  "baselineValue",
  "zScore",
  "pearsonR",
  "timeSeries",
  "groupedSeries",
  "dailyCounts",
  "pairedSeries",
  "summary",
  "suggestedActions",
  "knownDimensions",
] as const;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: unknown } | null } | null>;
  error?: { message?: string } | null;
}

function compilerRoot(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  const match = /^(https?:\/\/[^/?#]+)([^?#]*)/i.exec(trimmed);
  const path = match?.[2] ?? "";
  return path && path !== "/" ? trimmed : `${trimmed}/v1`;
}

export function compilerEndpoint(baseUrl: string): string {
  return `${compilerRoot(baseUrl)}/chat/completions`;
}

export function compilerModelsEndpoint(baseUrl: string): string {
  return `${compilerRoot(baseUrl)}/models`;
}

export function buildCompilerMessages(payload: CompilerPayload): ChatMessage[] {
  const metrics = payload.connectedMetrics
    .map((metric) =>
      metric.dimensions.length
        ? `${metric.metricKey} (dimensions: ${metric.dimensions.join(", ")})`
        : `${metric.metricKey}`,
    )
    .join("\n");
  const system = [
    "You are the growth compiler for \"One\", a personal data dashboard with a pinned board of widgets.",
    "You receive aggregated metric summaries (never raw records) and the current board state.",
    "Answer with exactly ONE widget proposal as a single JSON object. No markdown, no code fences, no explanation.",
    "",
    "Artifact JSON shape:",
    "{\"title\": string, \"rationale\": string, \"status\": \"proposed\" or \"patch_pending\", \"target\": \"app_autofeed\",",
    " \"parentArtifactId\": string (only for patch_pending), \"queries\": [...], \"view\": {...}, \"alerts\": [], \"autoAddPolicy\": \"manual\"}",
    "queries: 1-2 items of {\"id\": \"q1\", \"metricKey\": string, \"aggregation\": \"sum\"|\"avg\"|\"latest\"|\"max\"|\"min\", \"rangeDays\": 1-365, \"groupBy\"?: string}",
    "view: {\"id\": \"root\", \"component\": string, \"props\": {string: string}, \"dataBindings\": {string: string}, \"children\": []}",
    "A binding value is \"$queries.<queryId>\" or \"$queries.<queryId>.<field>\" where field is one of:",
    `  ${HYDRATED_FIELDS.join(", ")}`,
    "",
    "Primitive recipes (bindings shown as name -> value):",
    "- MetricStatCard: primary, trend -> deltaPct, series -> timeSeries. props: title, unit.",
    "- ProgressRing: primary, target -> targetValue, series -> timeSeries. props: label, unit, targetValue.",
    "- TrendAgainstBaseline: primary, baseline -> baselineValue, series -> timeSeries. props: title, unit. Use rangeDays >= 14.",
    "- PeriodComparisonBar: primary, series -> groupedSeries, knownDimensions -> knownDimensions. The query needs groupBy. props: title, unit.",
    "- ActivityHeatmap: primary, dailyCounts -> dailyCounts. Use rangeDays 30. props: title, unit.",
    "- CorrelationScatter: primary (q1), secondary (q2), points -> q1.pairedSeries, pearsonR -> q1.pearsonR. Two queries on two different metrics with the same rangeDays >= 14. props: title, xLabel, yLabel.",
    "- ActionAlertBanner: primary, actions -> suggestedActions. props: title, unit.",
    "",
    "Rules:",
    "- Write title (16 characters or fewer) and rationale (one sentence) in Korean.",
    "- props may only use: title, unit, label, targetValue, xLabel, yLabel.",
    "- target \"os_widget\" is allowed only when component is one of osWidgetPrimitives; otherwise use \"app_autofeed\".",
    "- Never invent metric keys, numbers or artifact ids.",
    "- Do not repeat anything listed in activeArtifacts, pendingArtifacts or dismissedArtifacts (same component and same metric keys).",
    "- Upgrade path: when an active MetricStatCard's metric has sampleDays >= 14 and that artifact has no pending patch, propose a patch_pending TrendAgainstBaseline with parentArtifactId set to that artifact's id and the same metric.",
    "- Otherwise propose a view that is genuinely different from what exists.",
    "",
    `Allowed components: ${payload.allowedPrimitives.join(", ")}`,
    `OS widget components: ${payload.osWidgetPrimitives.join(", ")}`,
    "Metric keys:",
    metrics,
  ].join("\n");
  return [
    { role: "system", content: system },
    {
      role: "user",
      content: `Today is ${payload.today}. Board state and metric summaries as JSON:\n${JSON.stringify(payload)}`,
    },
  ];
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((part) =>
        typeof part === "string" ? part : (part as { text?: string } | null)?.text ?? "",
      )
      .join("");
  return "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseCompilerArtifact(content: unknown): string {
  const trimmed = contentText(content).trim();
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("모델 응답에 JSON 객체가 없습니다");
  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced.slice(start, end + 1));
  } catch (error) {
    throw new Error(
      `모델 응답을 JSON으로 해석하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!isRecord(parsed)) throw new Error("모델 응답이 JSON 객체가 아닙니다");
  const wrapped = parsed.artifact;
  const artifact =
    !("view" in parsed) && isRecord(wrapped) && "view" in wrapped ? wrapped : parsed;
  return JSON.stringify(artifact);
}

export function widgetPrompt(sources: MetricCatalogItem[], request: string): string {
  const metrics = sources.filter((m) => m.connected).map(({ key, displayName, unit, defaultAggregation }) =>
    ({ key, displayName, unit, defaultAggregation }),
  );
  return [
    "One 위젯을 만들어 주세요. 대화 지침에 따라 질문, API 연결 제안, 또는 위젯 레시피 중 JSON 객체 하나만 답하세요. 위젯 레시피 예시:",
    JSON.stringify({ title: "최근 일주일", metric: metrics[0]?.key ?? "$api", aggregation: metrics[0]?.defaultAggregation ?? "latest", days: 7, chart: "stat" }),
    "title은 1~40자, metric은 연결된 key, aggregation은 sum/avg/latest/max/min, days는 1~365 정수입니다.",
    "chart는 stat(요약), stats(여러 지표 묶음), calendar(활동 달력), ring(목표), trend(추세), scatter(상관관계) 중 하나입니다.",
    '서로 다른 값 2~4개를 한 위젯에 함께 표시하면 chart:"stats", metric은 첫 key, extraMetrics는 나머지 key 배열입니다. 같은 days를 사용하며 추가 지표는 각각 defaultAggregation으로 계산합니다. 직접 만든 activity 기록, canvas, layout, condition, goal, compare는 묶음에 넣지 마세요.',
    "ring에만 goal(양의 정수)을 추가하세요. trend와 scatter는 14일 이상, scatter에만 compare(다른 지표 key)를 추가하세요.",
    `연결된 지표: ${JSON.stringify(metrics)}`,
    `요청: ${request.trim()}`,
  ].join("\n");
}

export async function proposeWidget(client: OneEngineClient, input: { prompt: string; settings: CompilerSettings } | { reply: string }, deps: CompilerDeps = {}) {
  const reply = "reply" in input ? input.reply : await requestChatCompletion(
    input.settings, [{ role: "user", content: input.prompt }], deps,
  );
  if (reply.length > 8192) throw new Error("위젯 JSON은 8,192자 이내로 입력하세요.");
  const oneWidgetV1 = JSON.parse(parseCompilerArtifact(reply));
  return client.submitCompiledArtifact({ artifactJson: JSON.stringify({ oneWidgetV1 }) });
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const UNREACHABLE = /network request failed|failed to fetch|load failed|networkerror/i;

const UNREACHABLE_HINT =
  "주소와 포트가 맞고 서버가 켜져 있으며, 휴대폰과 같은 네트워크(Wi-Fi·VPN)인지 확인하세요";

export function describeUnreachable(cause: unknown): string {
  const message = describeError(cause);
  return UNREACHABLE.test(message) ? `네트워크 오류 (${message})` : message;
}

export async function requestChatCompletion(
  settings: CompilerSettings,
  messages: ChatMessage[],
  deps: CompilerDeps = {},
): Promise<string> {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const endpoint = compilerEndpoint(settings.baseUrl);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (settings.mode === "managed") headers["x-one-client"] = "one-beta";
  if (settings.apiKey) headers.authorization = await bearer(apiScope(settings.baseUrl), settings.apiKey);
  const body = (jsonMode: boolean) =>
    JSON.stringify({
      model: settings.model,
      messages,
      temperature: 0.2,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? COMPILER_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  if (deps.signal?.aborted) controller.abort();
  else deps.signal?.addEventListener("abort", forwardAbort);
  try {
    let response: Response;
    try {
      if (controller.signal.aborted) throw new Error("aborted");
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers,
        redirect: "error",
        body: body(true),
        signal: controller.signal,
      });
      if (!response.ok && JSON_MODE_REJECTED.has(response.status))
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers,
          redirect: "error",
          body: body(false),
          signal: controller.signal,
        });
    } catch (error) {
      if (deps.signal?.aborted) throw new Error("요청을 취소했습니다");
      if (controller.signal.aborted)
        throw new Error(
          "요청 시간을 초과했습니다 · 첫 요청은 모델을 불러오느라 오래 걸릴 수 있으니 잠시 후 다시 시도하세요",
        );
      throw new Error(
        `모델 서버에 연결하지 못했습니다: ${describeUnreachable(error)} · ${UNREACHABLE_HINT}`,
      );
    }
    if (!response.ok) {
      if (response.status === 429 && settings.mode === "managed")
        throw new Error(
          "오늘의 무료 베타 AI 한도에 도달했습니다. 내일 다시 시도하거나 설정에서 개인 API 키를 연결해 주세요.",
        );
      throw new Error(`모델 서버 오류 HTTP ${response.status}`);
    }
    const payload = (await response.json()) as ChatCompletionResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (content == null)
      throw new Error(payload.error?.message ?? "모델 응답에 내용이 없습니다");
    return contentText(content);
  } finally {
    clearTimeout(timer);
    if (deps.signal && !deps.signal.aborted)
      deps.signal.removeEventListener("abort", forwardAbort);
  }
}

export async function compilerModels(
  settings: Pick<CompilerSettings, "baseUrl" | "apiKey" | "mode">,
  deps: CompilerDeps = {},
): Promise<string[]> {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const headers: Record<string, string> = {};
  if (settings.mode === "managed") headers["x-one-client"] = "one-beta";
  if (settings.apiKey) headers.authorization = await bearer(apiScope(settings.baseUrl), settings.apiKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 15_000);
  const cancel = () => controller.abort();
  if (deps.signal?.aborted) cancel();
  else deps.signal?.addEventListener("abort", cancel);
  try {
    let response: Response;
    try {
      response = await fetchImpl(compilerModelsEndpoint(settings.baseUrl), {
        method: "GET",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw new Error("연결 시간을 초과했습니다");
      throw new Error(
        `서버에 연결하지 못했습니다: ${describeUnreachable(error)} · ${UNREACHABLE_HINT}`,
      );
    }
    if (!response.ok)
      throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json().catch(() => null);
    if (!isRecord(body) || !Array.isArray(body.data)) return [];
    const ids = new Set<string>();
    for (const row of body.data) {
      if (!isRecord(row) || typeof row.id !== "string") continue;
      const { id } = row;
      if (
        id && id.length <= 256 && id === id.trim() &&
        !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(id)
      ) ids.add(id);
    }
    return [...ids];
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener("abort", cancel);
  }
}

export async function probeCompiler(settings: CompilerSettings, deps: CompilerDeps = {}) {
  const models = await compilerModels(settings, deps);
  return models.length ? `서버가 응답했습니다 · 모델 ${models.length}개` : "서버가 응답했습니다";
}

export function growthEventKey(snapshot: AppSnapshot): string {
  const ids = snapshot.lastTriggers.flatMap((trigger) =>
    trigger.fired ? trigger.proposedArtifactIds : [],
  );
  return [...new Set(ids)].sort().join(",");
}

export type CompilerGrowthResult =
  | {
      outcome: "accepted";
      detail: string;
      retried: boolean;
      state: CompilerState;
      snapshot: AppSnapshot;
    }
  | { outcome: "rejected"; detail: string; errors: string[]; state: CompilerState; snapshot: AppSnapshot }
  | { outcome: "failed"; detail: string; state: CompilerState; snapshot?: AppSnapshot };

function artifactTitle(artifactJson: string): string {
  try {
    const title = (JSON.parse(artifactJson) as { title?: unknown }).title;
    return typeof title === "string" && title.trim() ? title.trim() : "(제목 없음)";
  } catch {
    return "(제목 없음)";
  }
}

async function record(
  client: OneEngineClient,
  input: RecordCompilerRunInput,
  fallback: CompilerState,
): Promise<CompilerState> {
  try {
    return await client.recordCompilerRun(input);
  } catch {
    return fallback;
  }
}

export async function runCompilerGrowth(
  client: OneEngineClient,
  trigger: CompilerRunTrigger,
  deps: CompilerDeps = {},
): Promise<CompilerGrowthResult> {
  const state = await client.getCompilerState({});
  if (!state.ready)
    return {
      outcome: "failed",
      detail: `컴파일러 설정이 완료되지 않았습니다: ${state.issues.join(" · ")}`,
      state,
    };
  const payload = await client.getCompilerPayload({});
  if (!payload.connectedMetrics.length)
    return { outcome: "failed", detail: "연결된 지표가 없어 컴파일할 내용이 없습니다", state };
  const messages = buildCompilerMessages(payload);
  const failed = async (detail: string, snapshot?: AppSnapshot): Promise<CompilerGrowthResult> => ({
    outcome: "failed",
    detail,
    snapshot,
    state: await record(client, { trigger, outcome: "failed", detail }, state),
  });
  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const artifactJson = parseCompilerArtifact(
        await requestChatCompletion(state.settings, messages, deps),
      );
      const output = await client.submitCompiledArtifact({ artifactJson });
      const detail = artifactTitle(artifactJson);
      if (output.accepted) {
        return {
          outcome: "accepted",
          detail,
          retried: output.retried,
          snapshot: output.snapshot,
          state: await record(client, { trigger, outcome: "accepted", detail }, state),
        };
      }
      if (attempt < MAX_ATTEMPTS) {
        messages.push(
          { role: "assistant", content: artifactJson },
          {
            role: "user",
            content: `The engine rejected that artifact: ${output.errors.join("; ")}. Return one corrected JSON object only.`,
          },
        );
        continue;
      }
      const errors = output.errors.join(" · ");
      return {
        outcome: "rejected",
        detail,
        errors: output.errors,
        snapshot: output.snapshot,
        state: await record(
          client,
          { trigger, outcome: "rejected", detail: errors },
          state,
        ),
      };
    }
  } catch (error) {
    return failed(describeError(error));
  }
  return failed("컴파일을 마치지 못했습니다");
}
