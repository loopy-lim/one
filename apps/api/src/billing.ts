import type { Env } from "./entitlements";

const encoder = new TextEncoder();

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyWebhookSignature(
  payload: string,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (!signatureHeader || !secret) return false;
  const cleanSig = signatureHeader.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanSig)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return timingSafeEqual(toHex(digest), cleanSig);
}

export async function handleBillingWebhook(
  request: Request,
  env: Env,
  headers: HeadersInit,
): Promise<Response> {
  if (env.BILLING_ENABLED !== "true") {
    return Response.json(
      {
        error: {
          code: "billing_disabled",
          message: "현재 무료 공개 베타 기간입니다. 결제는 추후 활성화됩니다.",
        },
      },
      { status: 501, headers },
    );
  }
  const secret = env.BILLING_WEBHOOK_SECRET ?? "";
  const body = await request.text();
  const signature =
    request.headers.get("x-one-signature") ?? request.headers.get("x-signature");
  const valid = await verifyWebhookSignature(body, signature, secret);
  if (!valid) {
    return Response.json(
      { error: { code: "invalid_signature", message: "웹훅 서명이 올바르지 않습니다." } },
      { status: 401, headers },
    );
  }
  return Response.json({ received: true }, { status: 202, headers });
}
