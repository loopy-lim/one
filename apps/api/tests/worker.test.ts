import { describe, expect, test } from "bun:test";
import { createWorkerHandler } from "../src/index";
import { createMemoryQuotaStore, type Env } from "../src/entitlements";
import { verifyWebhookSignature } from "../src/billing";

const baseEnv: Env = {
  PUBLIC_MODEL_ID: "one-beta",
  UPSTREAM_BASE_URL: "https://upstream.example/v1",
  UPSTREAM_MODEL: "test-model",
  UPSTREAM_API_KEY: "sk-secret",
  BETA_DAILY_LIMIT: "2",
  BILLING_ENABLED: "false",
  ALLOWED_ORIGINS: "https://one.ll3.kr,tauri://localhost",
};

describe("one-api Cloudflare Worker", () => {
  test("serves health, model catalog, and CORS headers", async () => {
    const handle = createWorkerHandler({ quotaStore: createMemoryQuotaStore() });
    const health = await handle(
      new Request("https://api.one.ll3.kr/health", {
        headers: { origin: "https://one.ll3.kr" },
      }),
      baseEnv,
    );
    expect(health.status).toBe(200);
    expect(health.headers.get("access-control-allow-origin")).toBe("https://one.ll3.kr");
    expect(await health.json()).toMatchObject({ ok: true, plan: "free_beta", model: "one-beta" });

    const models = await handle(new Request("https://api.one.ll3.kr/v1/models"), baseEnv);
    expect(models.status).toBe(200);
    const list = (await models.json()) as { data: Array<{ id: string }> };
    expect(list.data.map((item) => item.id)).toEqual(["one-beta"]);
  });

  test("proxies chat completions with guardrail prompt and enforces daily free beta quota", async () => {
    let seenBody: Record<string, unknown> | undefined;
    const store = createMemoryQuotaStore();
    const handle = createWorkerHandler({
      quotaStore: store,
      now: () => new Date("2026-12-19T02:00:00Z"),
      fetch: (async (_input: string | URL | Request, init?: RequestInit) => {
        seenBody = JSON.parse(String(init?.body ?? "{}"));
        return Response.json({
          id: "up-1",
          choices: [
            {
              message: {
                role: "assistant",
                content: '{"title":"물 마시기","metric":"daily.water.liters","aggregation":"latest","days":7,"chart":"ring","goal":2}',
              },
            },
          ],
        });
      }) as typeof globalThis.fetch,
    });

    const makeReq = () =>
      new Request("https://api.one.ll3.kr/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.9",
        },
        body: JSON.stringify({
          model: "one-beta",
          messages: [{ role: "user", content: "물 마시기 2L 링 만들어줘" }],
        }),
      });

    const first = await handle(makeReq(), baseEnv);
    expect(first.status).toBe(200);
    expect(first.headers.get("x-one-beta-remaining")).toBe("1");
    expect(seenBody?.model).toBe("test-model");
    expect((seenBody?.messages as Array<{ role: string }>)[0]?.role).toBe("system");

    const second = await handle(makeReq(), baseEnv);
    expect(second.status).toBe(200);
    expect(second.headers.get("x-one-beta-remaining")).toBe("0");

    const third = await handle(makeReq(), baseEnv);
    expect(third.status).toBe(429);
    const err = (await third.json()) as { error: { code: string } };
    expect(err.error.code).toBe("beta_quota_exceeded");

    const me = await handle(
      new Request("https://api.one.ll3.kr/v1/me", {
        headers: { "cf-connecting-ip": "203.0.113.9" },
      }),
      baseEnv,
    );
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      plan: "free_beta",
      quota: { limit: 2, used: 2, remaining: 0 },
    });
  });

  test("rejects malformed chat requests without consuming quota", async () => {
    const store = createMemoryQuotaStore();
    const handle = createWorkerHandler({ quotaStore: store });
    const bad = await handle(
      new Request("https://api.one.ll3.kr/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" },
        body: JSON.stringify({ messages: [] }),
      }),
      baseEnv,
    );
    expect(bad.status).toBe(400);
    const me = await handle(
      new Request("https://api.one.ll3.kr/v1/me", {
        headers: { "cf-connecting-ip": "198.51.100.7" },
      }),
      baseEnv,
    );
    expect(await me.json()).toMatchObject({ quota: { used: 0 } });
  });

  test("gates billing webhooks during beta and verifies HMAC signatures when enabled", async () => {
    const handle = createWorkerHandler({ quotaStore: createMemoryQuotaStore() });
    const disabled = await handle(
      new Request("https://api.one.ll3.kr/v1/billing/webhook", {
        method: "POST",
        body: "{}",
      }),
      baseEnv,
    );
    expect(disabled.status).toBe(501);

    const secret = "whsec_test_secret";
    const payload = '{"event":"subscription.active"}';
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sigBytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
    const sigHex = [...new Uint8Array(sigBytes)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    expect(await verifyWebhookSignature(payload, `sha256=${sigHex}`, secret)).toBe(true);
    expect(await verifyWebhookSignature(payload, "sha256=deadbeef", secret)).toBe(false);

    const enabledEnv: Env = {
      ...baseEnv,
      BILLING_ENABLED: "true",
      BILLING_WEBHOOK_SECRET: secret,
    };
    const accepted = await handle(
      new Request("https://api.one.ll3.kr/v1/billing/webhook", {
        method: "POST",
        headers: { "x-one-signature": `sha256=${sigHex}` },
        body: payload,
      }),
      enabledEnv,
    );
    expect(accepted.status).toBe(202);
  });

  test("falls back to Cloudflare Workers AI when UPSTREAM_API_KEY is unset", async () => {
    const store = createMemoryQuotaStore();
    const handle = createWorkerHandler({ quotaStore: store });
    const aiEnv: Env = {
      PUBLIC_MODEL_ID: "one-beta",
      BETA_DAILY_LIMIT: "10",
      WORKERS_AI_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      AI: {
        async run(model) {
          expect(model).toBe("@cf/meta/llama-3.3-70b-instruct-fp8-fast");
          return {
            response: '{"title":"물 마시기","metric":"daily.water.liters","aggregation":"latest","days":7,"chart":"ring","goal":2}',
          };
        },
      },
    };
    const res = await handle(
      new Request("https://api.one.ll3.kr/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.42" },
        body: JSON.stringify({
          model: "one-beta",
          messages: [{ role: "user", content: "물 마시기 위젯" }],
        }),
      }),
      aiEnv,
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(json.choices[0]?.message.content).toContain("daily.water.liters");
  });
});
