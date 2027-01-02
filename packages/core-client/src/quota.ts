import type { ApiConnectionRecord, OneEngineClient } from "./contract";
import type { GithubDeps } from "./github";
import { bearer, isProtected, sealForPreview } from "./security";

export type QuotaQuery =
  { auth: "google" } | { auth: "codex" } | { auth: "relay"; baseUrl: string; key: string };
export type QuotaOption = {
  field: string;
  planJson: string;
  title: string;
  label: string;
  value: number;
  resetAt?: number;
  capturedAt?: number;
  credential: string;
};

type Request = (
  url: string,
  headers: Record<string, string>,
  deps: GithubDeps,
  body?: string,
) => Promise<unknown>;
const google = "https://cloudcode-pa.googleapis.com";
const quotaPath = "/v1internal:retrieveUserQuota";
const relayPath = "/v1/claude/quota";
const invalid = () => new Error("저장된 한도 연결을 확인하세요.");
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const bucket = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
const windows = new Map([
  ["five_hour", "5시간"],
  ["seven_day", "주간"],
]);

function modelLabel(model: string, type?: string) {
  const label = model.replace(/^gemini-/i, "").replaceAll("-", " ");
  return type ? `${label} · ${type === "REQUESTS" ? "요청" : type}` : label;
}

export function codexPlan(binding: string, seconds: 18000 | 604800) {
  if (
    typeof binding !== "string" ||
    !/^[a-f0-9-]{36}$/i.test(binding) ||
    (seconds !== 18000 && seconds !== 604800)
  )
    throw invalid();
  return {
    name: seconds === 18000 ? "Codex 5시간 잔여 한도" : "Codex 주간 잔여 한도",
    unit: "%",
    baseUrl: "https://chatgpt.com/backend-api",
    path: "/wham/usage",
    auth: "codex" as const,
    binding,
    field: seconds === 18000 ? "fiveHour.used" : "weekly.used",
    reduce: "single" as const,
    scale: -1,
    offset: 100,
    intervalMinutes: 120,
    headers: {},
  };
}

function quotaPlan(
  source:
    | { auth: "google"; binding: string }
    | { auth: "codex"; binding: string }
    | { auth: "relay"; origin: string },
  field: string,
) {
  if (source.auth === "codex")
    return codexPlan(source.binding, field === "fiveHour.used" ? 18000 : 604800);
  const base = { unit: "%", field, reduce: "single", intervalMinutes: 120, headers: {} };
  if (source.auth === "google") {
    const [model, type, extra] = field.split(":");
    if (
      !/^[a-zA-Z0-9_-]{43}$/.test(source.binding) ||
      !model ||
      !bucket.test(model) ||
      extra !== undefined ||
      (type !== undefined && !bucket.test(type))
    )
      throw invalid();
    return {
      ...base,
      auth: source.auth,
      binding: source.binding,
      baseUrl: google,
      path: quotaPath,
      name: `Gemini ${modelLabel(model, type)}`.slice(0, 40),
      scale: 100,
      offset: 0,
    };
  }
  const label = windows.get(field);
  if (!label) throw invalid();
  return {
    ...base,
    auth: source.auth,
    baseUrl: source.origin,
    path: relayPath,
    name: `Claude ${label} 잔여 한도`,
    scale: -1,
    offset: 100,
  };
}

type Plan = ReturnType<typeof quotaPlan>;
function relayCredential(inputs: string | undefined) {
  const keys: unknown = JSON.parse(inputs ?? "null");
  if (
    !Array.isArray(keys) ||
    keys.length !== 1 ||
    typeof keys[0] !== "string" ||
    !isProtected(keys[0])
  )
    throw invalid();
  return keys[0];
}

export function savedQuotaPlan(
  raw: Record<string, unknown>,
  record: ApiConnectionRecord,
  validOrigin: (value: unknown) => value is string,
) {
  if (
    record.credentialScope ||
    typeof raw.field !== "string" ||
    typeof raw.name !== "string" ||
    !raw.name.trim() ||
    [...raw.name].length > 40
  )
    throw invalid();
  let plan: Plan;
  if (
    (raw.auth === "google" || raw.auth === "codex") &&
    typeof raw.binding === "string" &&
    !record.sealedInputs
  ) {
    plan = quotaPlan({ auth: raw.auth, binding: raw.binding }, raw.field);
  } else if (raw.auth === "relay" && validOrigin(raw.baseUrl)) {
    relayCredential(record.sealedInputs);
    plan = quotaPlan({ auth: "relay", origin: raw.baseUrl }, raw.field);
  } else throw invalid();
  if (
    !object(raw.headers) ||
    Object.keys(raw.headers).length ||
    Object.keys(raw).some((key) => !Object.hasOwn(plan, key)) ||
    Object.entries(plan).some(
      ([key, value]) => key !== "name" && key !== "headers" && raw[key] !== value,
    )
  )
    throw invalid();
  return { ...plan, name: raw.name };
}

export function freshCapture(seconds: unknown, now = Date.now()): seconds is number {
  return (
    typeof seconds === "number" &&
    Number.isSafeInteger(seconds) &&
    seconds * 1000 <= now + 60000 &&
    now - seconds * 1000 <= 7200000
  );
}

function series(
  source: Parameters<typeof quotaPlan>[0],
  data: unknown,
  now: number,
  credential: string,
) {
  const rows: QuotaOption[] = [];
  const seen = new Set<string>();
  function add(field: string, label: string, raw: unknown, resetAt?: number, capturedAt?: number) {
    if (typeof raw !== "number" || !Number.isFinite(raw)) return;
    if (
      resetAt !== undefined &&
      (!Number.isFinite(resetAt) || resetAt * 1000 <= now || resetAt > 253402300799)
    )
      return;
    const plan = quotaPlan(source, field);
    const value = raw * plan.scale + plan.offset;
    if (value < 0 || value > 100) return;
    if (seen.has(field)) throw new Error("같은 한도 항목이 여러 개여서 구분할 수 없어요.");
    seen.add(field);
    rows.push({
      field,
      label,
      title: plan.name,
      planJson: JSON.stringify(plan),
      credential,
      value,
      resetAt,
      capturedAt,
    });
  }
  if (object(data) && source.auth === "codex" && Array.isArray(data.windows)) {
    if (source.binding !== data.binding) throw new Error("로그인이 변경됐습니다. 다시 연결하세요.");
    for (const row of data.windows) {
      if (!object(row) || (row.seconds !== 18000 && row.seconds !== 604800)) continue;
      const short = row.seconds === 18000;
      add(
        short ? "fiveHour.used" : "weekly.used",
        short ? "5시간" : "주간",
        row.used,
        typeof row.resetAt === "number" ? row.resetAt : undefined,
      );
    }
  } else if (object(data) && source.auth === "google" && Array.isArray(data.buckets)) {
    if (data.buckets.length > 256) throw invalid();
    for (const row of data.buckets) {
      if (!object(row) || typeof row.modelId !== "string" || !bucket.test(row.modelId)) continue;
      const type = row.tokenType ?? "";
      if (typeof type !== "string" || (type && !bucket.test(type))) continue;
      const id = row.modelId + (type ? `:${type}` : "");
      add(
        id,
        modelLabel(row.modelId, type),
        row.remainingFraction,
        typeof row.resetTime === "string" ? Date.parse(row.resetTime) / 1000 : undefined,
      );
    }
  } else if (object(data) && source.auth === "relay" && object(data.rate_limits)) {
    if (!freshCapture(data.captured_at, now))
      throw new Error(
        "Claude Code 기록이 오래됐어요. Claude Code에서 새 응답을 받은 뒤 다시 조회하세요.",
      );
    for (const [field, label] of windows) {
      const row = data.rate_limits[field];
      if (object(row) && typeof row.resets_at === "number")
        add(field, label, row.used_percentage, row.resets_at, data.captured_at);
    }
  }
  if (!rows.length)
    throw new Error("현재 유효한 한도 정보가 없습니다. 계정과 초기화 시각을 확인하세요.");
  return rows;
}

export async function queryQuota(
  client: OneEngineClient,
  query: QuotaQuery | Plan,
  inputs: string | undefined,
  deps: GithubDeps,
  request: Request,
  validOrigin: (value: unknown) => value is string,
): Promise<QuotaOption[]> {
  const interactive = !("field" in query);
  const now = () => deps.now?.getTime() ?? Date.now();
  const check = () => {
    if (deps.signal?.aborted) throw new Error("조회가 취소됐습니다.");
  };
  check();
  if (query.auth === "codex") {
    if (!client.codexQuota) throw new Error("이 기기에서는 Codex 한도 조회를 지원하지 않습니다.");
    const data = await client.codexQuota(interactive ? "" : query.binding);
    check();
    return series(
      { auth: "codex", binding: interactive ? data.binding : query.binding },
      data,
      now(),
      "",
    );
  }
  if (query.auth === "relay") {
    const origin = interactive ? query.baseUrl.trim().replace(/\/$/, "") : query.baseUrl;
    if (!validOrigin(origin))
      throw new Error("개인 서버의 HTTPS 주소만 입력하세요. 경로나 쿼리는 제외하세요.");
    const url = origin + relayPath;
    if (interactive && !/^oneq_[A-Za-z0-9_-]{43}$/.test(query.key.trim()))
      throw new Error("Claude 토큰이 아니라 한도 공유용 One 키를 입력하세요.");
    const sealed = interactive ? await sealForPreview(url, query.key) : relayCredential(inputs);
    const authorization = await bearer(url, sealed);
    check();
    const data = await request(url, { accept: "application/json", authorization }, deps);
    check();
    return series({ auth: "relay", origin }, data, now(), JSON.stringify([sealed]));
  }
  if (!client.googleAccess) throw new Error("Google 계정 연결은 Android에서 지원합니다.");
  const { access, binding } = await client.googleAccess(interactive);
  if (
    !access ||
    !/^[a-zA-Z0-9_-]{43}$/.test(binding) ||
    (!interactive && query.binding !== binding)
  )
    throw new Error("Google 계정이 다릅니다. 구독 한도를 다시 연결하세요.");
  async function post(path: string, body: Record<string, unknown>) {
    check();
    const result = await request(
      google + path,
      {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `Bearer ${access}`,
      },
      deps,
      JSON.stringify(body),
    );
    check();
    return result;
  }
  const info = await post("/v1internal:loadCodeAssist", {
    metadata: {
      ideType: "IDE_UNSPECIFIED",
      platform: "PLATFORM_UNSPECIFIED",
      pluginType: "GEMINI",
    },
  });
  const project = object(info) && info.cloudaicompanionProject;
  if (typeof project !== "string" || !/^[a-z][a-z0-9-]{4,62}[a-z0-9]$/.test(project))
    throw new Error(
      "기존 Gemini Code Assist 프로젝트를 찾지 못했어요. Gemini CLI에서 사용 중인 계정을 확인하세요.",
    );
  return series({ auth: "google", binding }, await post(quotaPath, { project }), now(), "");
}
