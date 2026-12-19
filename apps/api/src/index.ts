import { handleBillingWebhook } from "./billing";
import {
  consumeQuota,
  createKvQuotaStore,
  createMemoryQuotaStore,
  peekQuota,
  resolveEntitlement,
  type Env,
  type QuotaStore,
} from "./entitlements";

export interface WorkerDeps {
  fetch?: typeof globalThis.fetch;
  quotaStore?: QuotaStore;
  now?: () => Date;
}

const MAX_BODY_BYTES = 32_768;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_COMPLETION_TOKENS = 1200;

const SYSTEM_GUARDRAIL = [
  "You are the built-in widget designer for One (https://one.ll3.kr).",
  "Always return exactly ONE valid JSON object matching One's widget recipe, API connection proposal, growth artifact, or clarification question schema.",
  "Never ask for API keys, tokens, passwords, or secrets in chat.",
  "Never output markdown fences or unrelated general-purpose chat outside the One widget JSON contract.",
].join(" ");

const fallbackMemoryStore = createMemoryQuotaStore();

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed = (env.ALLOWED_ORIGINS ?? "https://one.ll3.kr")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const allowOrigin =
    origin && (allowed.includes("*") || allowed.includes(origin)) ? origin : allowed[0] ?? "*";
  return {
    "access-control-allow-origin": allowOrigin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization, x-one-client",
    "access-control-expose-headers":
      "x-one-plan, x-one-beta-limit, x-one-beta-remaining, x-one-beta-reset",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
    vary: "Origin",
  };
}

interface IncomingMessage {
  role?: unknown;
  content?: unknown;
}

interface IncomingChatRequest {
  model?: unknown;
  messages?: unknown;
  temperature?: unknown;
  response_format?: unknown;
}

function validateMessages(raw: unknown): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) {
    throw new Error("messages must be an array of 1 to 12 items");
  }
  return raw.map((item) => {
    const entry = item as IncomingMessage;
    if (
      entry?.role !== "system" &&
      entry?.role !== "user" &&
      entry?.role !== "assistant"
    ) {
      throw new Error("invalid message role");
    }
    if (typeof entry.content !== "string" || !entry.content.trim()) {
      throw new Error("message content must be a non-empty string");
    }
    if (entry.content.length > MAX_MESSAGE_CHARS) {
      throw new Error("message content exceeds size limit");
    }
    return { role: entry.role, content: entry.content };
  });
}

function upstreamEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  return clean.endsWith("/chat/completions") ? clean : `${clean}/chat/completions`;
}

export function createWorkerHandler(deps: WorkerDeps = {}) {
  return async function handleRequest(request: Request, env: Env): Promise<Response> {
    const headers = corsHeaders(request, env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const publicModel = env.PUBLIC_MODEL_ID?.trim() || "one-beta";
    const store =
      deps.quotaStore ??
      (env.RATE_LIMIT_KV ? createKvQuotaStore(env.RATE_LIMIT_KV) : fallbackMemoryStore);
    const now = deps.now ? deps.now() : new Date();

    if (request.method === "GET" && (path === "/health" || path === "/")) {
      return Response.json(
        {
          ok: true,
          service: "one-api",
          plan: "free_beta",
          model: publicModel,
          billingEnabled: env.BILLING_ENABLED === "true",
        },
        { headers },
      );
    }

    if (request.method === "GET" && path === "/v1/models") {
      return Response.json(
        {
          object: "list",
          data: [
            {
              id: publicModel,
              object: "model",
              owned_by: "one",
            },
          ],
        },
        { headers },
      );
    }

    if (request.method === "GET" && path === "/v1/me") {
      const entitlement = resolveEntitlement(request, env);
      const quota = await peekQuota(store, entitlement, now);
      return Response.json(
        {
          plan: entitlement.plan,
          billingEnabled: entitlement.billingEnabled,
          quota: {
            limit: quota.limit,
            used: quota.used,
            remaining: quota.remaining,
            resetAt: quota.resetAt,
          },
        },
        {
          headers: {
            ...headers,
            "x-one-plan": entitlement.plan,
            "x-one-beta-limit": String(quota.limit),
            "x-one-beta-remaining": String(quota.remaining),
            "x-one-beta-reset": quota.resetAt,
          },
        },
      );
    }

    if (request.method === "POST" && path === "/v1/billing/webhook") {
      return handleBillingWebhook(request, env, headers);
    }

    if (request.method === "POST" && path === "/v1/chat/completions") {
      const contentLength = Number(request.headers.get("content-length") ?? 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        return Response.json(
          { error: { message: "요청 크기가 제한을 초과했습니다." } },
          { status: 413, headers },
        );
      }
      const rawText = await request.text();
      if (rawText.length > MAX_BODY_BYTES) {
        return Response.json(
          { error: { message: "요청 크기가 제한을 초과했습니다." } },
          { status: 413, headers },
        );
      }

      let parsed: IncomingChatRequest;
      let messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
      try {
        parsed = JSON.parse(rawText) as IncomingChatRequest;
        messages = validateMessages(parsed.messages);
      } catch (error) {
        return Response.json(
          {
            error: {
              message: error instanceof Error ? error.message : "잘못된 JSON 요청입니다.",
            },
          },
          { status: 400, headers },
        );
      }

      const entitlement = resolveEntitlement(request, env);
      const quota = await consumeQuota(store, entitlement, now);
      const quotaHeaders = {
        ...headers,
        "x-one-plan": entitlement.plan,
        "x-one-beta-limit": String(quota.limit),
        "x-one-beta-remaining": String(quota.remaining),
        "x-one-beta-reset": quota.resetAt,
      };
      if (!quota.allowed) {
        return Response.json(
          {
            error: {
              code: "beta_quota_exceeded",
              message:
                "오늘의 무료 베타 AI 한도에 도달했습니다. 내일 다시 시도하거나 설정에서 개인 API 키를 연결해 주세요.",
            },
          },
          { status: 429, headers: quotaHeaders },
        );
      }

      const apiKey = env.UPSTREAM_API_KEY?.trim();
      const baseUrl = env.UPSTREAM_BASE_URL?.trim();
      const upstreamModel = env.UPSTREAM_MODEL?.trim();
      const temperature =
        typeof parsed.temperature === "number" &&
        Number.isFinite(parsed.temperature) &&
        parsed.temperature >= 0 &&
        parsed.temperature <= 1
          ? parsed.temperature
          : 0.2;
      const fullMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
        { role: "system", content: SYSTEM_GUARDRAIL },
        ...messages,
      ];

      if (!apiKey && env.AI) {
        try {
          const cfModel =
            env.WORKERS_AI_MODEL?.trim() || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
          const aiResult = await env.AI.run(cfModel, {
            messages: fullMessages,
            temperature,
            max_tokens: MAX_COMPLETION_TOKENS,
          });
          const rawContent =
            aiResult.choices?.[0]?.message?.content ?? aiResult.response;
          const content =
            typeof rawContent === "string"
              ? rawContent
              : rawContent != null
                ? JSON.stringify(rawContent)
                : "";
          if (!content) {
            return Response.json(
              { error: { message: "베타 AI 응답이 비어 있습니다." } },
              { status: 502, headers: quotaHeaders },
            );
          }
          return Response.json(
            {
              id: "one-beta-cf-ai",
              object: "chat.completion",
              model: publicModel,
              choices: [
                {
                  index: 0,
                  message: { role: "assistant", content },
                  finish_reason: "stop",
                },
              ],
            },
            { status: 200, headers: quotaHeaders },
          );
        } catch {
          return Response.json(
            { error: { message: "베타 AI 호출에 실패했습니다. 잠시 후 다시 시도해 주세요." } },
            { status: 502, headers: quotaHeaders },
          );
        }
      }

      if (!apiKey || !baseUrl || !upstreamModel) {
        return Response.json(
          {
            error: {
              code: "upstream_unconfigured",
              message: "베타 AI 업스트림 설정이 아직 완료되지 않았습니다.",
            },
          },
          { status: 503, headers: quotaHeaders },
        );
      }

      const fetchImpl = deps.fetch ?? globalThis.fetch;
      const upstreamBody = {
        model: upstreamModel,
        messages: fullMessages,
        temperature,
        max_tokens: MAX_COMPLETION_TOKENS,
        ...(parsed.response_format ? { response_format: parsed.response_format } : {}),
      };

      let upstreamResponse: Response;
      try {
        upstreamResponse = await fetchImpl(upstreamEndpoint(baseUrl), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiKey}`,
            "http-referer": "https://one.ll3.kr",
            "x-title": "One Widgets Beta",
          },
          body: JSON.stringify(upstreamBody),
        });
      } catch {
        return Response.json(
          { error: { message: "업스트림 AI 서버에 연결하지 못했습니다." } },
          { status: 502, headers: quotaHeaders },
        );
      }

      if (!upstreamResponse.ok) {
        return Response.json(
          { error: { message: `업스트림 AI 오류 (HTTP ${upstreamResponse.status})` } },
          { status: upstreamResponse.status >= 500 ? 502 : upstreamResponse.status, headers: quotaHeaders },
        );
      }

      const data = (await upstreamResponse.json()) as {
        id?: string;
        choices?: Array<{ message?: { role?: string; content?: unknown } }>;
      };
      return Response.json(
        {
          id: data.id ?? "one-beta-chat",
          object: "chat.completion",
          model: publicModel,
          choices: data.choices ?? [],
        },
        { status: 200, headers: quotaHeaders },
      );
    }

    return Response.json(
      { error: { message: "Not found" } },
      { status: 404, headers },
    );
  };
}

export default {
  fetch: createWorkerHandler(),
};
