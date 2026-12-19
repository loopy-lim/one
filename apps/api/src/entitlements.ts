export interface KvNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface WorkersAiLike {
  run(
    model: string,
    inputs: {
      messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
      temperature?: number;
      max_tokens?: number;
    },
  ): Promise<{ response?: unknown; choices?: Array<{ message?: { content?: unknown } }> }>;
}

export interface Env {
  PUBLIC_MODEL_ID?: string;
  UPSTREAM_BASE_URL?: string;
  UPSTREAM_MODEL?: string;
  UPSTREAM_API_KEY?: string;
  WORKERS_AI_MODEL?: string;
  BETA_DAILY_LIMIT?: string;
  BILLING_ENABLED?: string;
  BILLING_WEBHOOK_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_KV?: KvNamespaceLike;
  AI?: WorkersAiLike;
}

export type PlanTier = "free_beta" | "pro_monthly" | "pro_yearly" | "lifetime";

export interface Entitlement {
  subject: string;
  plan: PlanTier;
  dailyLimit: number;
  billingEnabled: boolean;
}

export interface QuotaCheck {
  allowed: boolean;
  limit: number;
  used: number;
  remaining: number;
  resetAt: string;
}

export function utcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function nextUtcMidnightIso(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return next.toISOString();
}

export function resolveEntitlement(request: Request, env: Env): Entitlement {
  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "anonymous";
  const parsedLimit = Number(env.BETA_DAILY_LIMIT ?? 30);
  const dailyLimit =
    Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 30;
  return {
    subject: `ip:${ip}`,
    plan: "free_beta",
    dailyLimit,
    billingEnabled: env.BILLING_ENABLED === "true",
  };
}

export interface QuotaStore {
  get(key: string): Promise<number>;
  increment(key: string, ttlSeconds: number): Promise<number>;
}

export function createMemoryQuotaStore(): QuotaStore {
  const counts = new Map<string, number>();
  return {
    async get(key) {
      return counts.get(key) ?? 0;
    },
    async increment(key) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
  };
}

export function createKvQuotaStore(kv: KvNamespaceLike): QuotaStore {
  return {
    async get(key) {
      const raw = await kv.get(key);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    },
    async increment(key, ttlSeconds) {
      const current = await this.get(key);
      const next = current + 1;
      await kv.put(key, String(next), { expirationTtl: ttlSeconds });
      return next;
    },
  };
}

export async function consumeQuota(
  store: QuotaStore,
  entitlement: Entitlement,
  now = new Date(),
): Promise<QuotaCheck> {
  const key = `one:quota:${utcDayKey(now)}:${entitlement.subject}`;
  const current = await store.get(key);
  const resetAt = nextUtcMidnightIso(now);
  if (current >= entitlement.dailyLimit) {
    return {
      allowed: false,
      limit: entitlement.dailyLimit,
      used: current,
      remaining: 0,
      resetAt,
    };
  }
  const used = await store.increment(key, 60 * 60 * 36);
  return {
    allowed: used <= entitlement.dailyLimit,
    limit: entitlement.dailyLimit,
    used,
    remaining: Math.max(0, entitlement.dailyLimit - used),
    resetAt,
  };
}

export async function peekQuota(
  store: QuotaStore,
  entitlement: Entitlement,
  now = new Date(),
): Promise<QuotaCheck> {
  const key = `one:quota:${utcDayKey(now)}:${entitlement.subject}`;
  const used = await store.get(key);
  return {
    allowed: used < entitlement.dailyLimit,
    limit: entitlement.dailyLimit,
    used,
    remaining: Math.max(0, entitlement.dailyLimit - used),
    resetAt: nextUtcMidnightIso(now),
  };
}
