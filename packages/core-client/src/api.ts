import type { ApiConnectionRecord, AppSnapshot, OneEngineClient } from "./contract";
import { bearer, isProtected, nativeJson, sealForPreview } from "./security";
import { browserCode, type BrowserOAuth } from "./browserOAuth";
import type { GithubDeps } from "./github";
import { queryQuota, savedQuotaPlan, type QuotaQuery, type QuotaOption } from "./quota";
export { codexPlan, freshCapture, type QuotaOption, type QuotaQuery } from "./quota";

export interface ApiPlan {
  name: string;
  unit: string;
  baseUrl: string;
  path: string;
  auth: "none" | "bearer" | "x-api-key" | "oauth";
  oauth?: {
    deviceOrigin?: string;
    tokenOrigin?: string;
    verificationOrigin?: string;
    devicePath?: string;
    authorizationPath?: string;
    authorizationOrigin?: string;
    tokenPath?: string;
    issuer?: string;
    scope: string;
  };
  pagination?: { param: string; next: string; maxPages: number; start?: number };
  combine?: { op: "add" | "subtract" | "multiply" | "divide"; source: ApiPlan }[];
  field: string;
  reduce: "single" | "sum" | "avg" | "min" | "max";
  scale: number;
  offset: number;
  intervalMinutes: number;
  headers: Record<string, string>;
}
export interface ApiProposal {
  publisher?: string;
  plan: ApiPlan;
  recipeJson: string;
}
const invalid = () =>
  new Error(
    "API 요청 형식이 올바르지 않습니다. 공개 HTTPS 주소, 인증 방식과 숫자 경로를 확인하세요.",
  );
const forbidden = new Set(["__proto__", "constructor", "prototype"]);
const plain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const allowed = new Set([
  "name",
  "unit",
  "baseUrl",
  "path",
  "auth",
  "field",
  "reduce",
  "scale",
  "offset",
  "intervalMinutes",
  "headers",
  "oauth",
  "pagination",
  "combine",
]);
const origin = (baseUrl: string) => baseUrl.split("/").slice(0, 3).join("/");
function publicOrigin(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 261 &&
    /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value) &&
    !/\.(?:localhost|internal|local|lan|home|onion|arpa)$/.test(value)
  );
}
export function oauthTargets(plan: Pick<ApiPlan, "baseUrl" | "oauth">) {
  const oauth = plan.oauth;
  if (!oauth?.tokenPath || !(oauth.authorizationPath || oauth.devicePath)) throw invalid();
  const api = origin(plan.baseUrl);
  const start = oauth.authorizationOrigin ?? oauth.deviceOrigin ?? api;
  const token = oauth.tokenOrigin ?? start;
  const verification = oauth.verificationOrigin ?? start;
  if (![api, start, token, verification].every(publicOrigin)) throw invalid();
  const startUrl = start + (oauth.authorizationPath ?? oauth.devicePath);
  const tokenUrl = token + oauth.tokenPath;
  if (startUrl === tokenUrl) throw invalid();
  return {
    api,
    startUrl,
    browser: !!oauth.authorizationPath,
    tokenUrl,
    verification,
    crossHost: [start, token, verification].some((target) => target !== api),
  };
}

export function parsePlan(input: unknown, nested = false): ApiPlan {
  if (!plain(input) || Object.keys(input).some((key) => !allowed.has(key))) throw invalid();
  const {
    name,
    unit = "",
    baseUrl,
    path,
    auth,
    field,
    reduce = "single",
    scale = 1,
    offset = 0,
    intervalMinutes = 0,
    headers = {},
    oauth,
    pagination,
    combine,
  } = input;
  if (nested && (combine !== undefined || intervalMinutes !== 0)) throw invalid();
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 40 ||
    typeof unit !== "string" ||
    unit.length > 16 ||
    /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name + unit) ||
    typeof baseUrl !== "string" ||
    baseUrl.length > 256 ||
    typeof path !== "string" ||
    path.length > 1024 ||
    !/^https:\/\/(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}(?:\/[a-zA-Z0-9_~-][a-zA-Z0-9_.~-]*)*$/.test(
      baseUrl,
    ) ||
    /\.(?:localhost|internal|local|lan|home|onion|arpa)$/.test(baseUrl.split("/")[2]!) ||
    !/^\/(?!\/)[a-zA-Z0-9_./:@~-]*(?:\?[a-zA-Z0-9_.,:~=&+%\[\]-]+)?$/.test(path) ||
    /(?:^|\/)\.{1,2}(?:\/|\?|$)/.test(path) ||
    path
      .split("?")[1]
      ?.split("&")
      .some((pair) => {
        const key = pair.split("=")[0]!;
        return (
          key.includes("%") ||
          /(?:key|token|secret|password|auth|signature|credential|authorization|passwd|accessid|sig)$/i.test(
            key.replace(/\]+$/, ""),
          )
        );
      }) ||
    /%(?:0[ad]|25|26|3d)/i.test(path) ||
    (auth !== "none" && auth !== "bearer" && auth !== "x-api-key" && auth !== "oauth") ||
    typeof field !== "string" ||
    field.length > 180 ||
    field.split(".").some((part) => forbidden.has(part) || !/^(?:[A-Za-z0-9_-]+|\*)$/.test(part)) ||
    (reduce !== "single" &&
      reduce !== "sum" &&
      reduce !== "avg" &&
      reduce !== "min" &&
      reduce !== "max") ||
    typeof scale !== "number" ||
    !Number.isFinite(scale) ||
    typeof offset !== "number" ||
    !Number.isFinite(offset) ||
    typeof intervalMinutes !== "number" ||
    ![0, 120, 360, 1440].includes(intervalMinutes) ||
    !plain(headers) ||
    Object.keys(headers).length > 3 ||
    Object.entries(headers).some(
      ([k, v]) =>
        !/^[a-z][a-z0-9-]{0,32}-version$/.test(k) ||
        typeof v !== "string" ||
        !/^[a-zA-Z0-9._-]{1,32}$/.test(v),
    )
  )
    throw invalid();
  const extra: Pick<ApiPlan, "oauth" | "pagination" | "combine"> = {};
  if (auth === "oauth") {
    if (
      !plain(oauth) ||
      Object.keys(oauth).some(
        (key) =>
          ![
            "issuer",
            "devicePath",
            "authorizationPath",
            "authorizationOrigin",
            "tokenPath",
            "scope",
            "deviceOrigin",
            "tokenOrigin",
            "verificationOrigin",
          ].includes(key),
      )
    )
      throw invalid();
    const {
      issuer,
      devicePath,
      tokenPath,
      scope,
      deviceOrigin,
      tokenOrigin,
      verificationOrigin,
      authorizationPath,
      authorizationOrigin,
    } = oauth;
    const endpoint = (s: unknown): s is string =>
      typeof s === "string" &&
      /^\/[a-zA-Z0-9_-][a-zA-Z0-9_./~-]{0,240}$/.test(s) &&
      !s.includes("..");
    if (
      typeof scope !== "string" ||
      !/^[a-zA-Z0-9_:.\/-]+(?: [a-zA-Z0-9_:.\/-]+)*$/.test(scope) ||
      scope.length > 256
    )
      throw invalid();
    if (
      issuer !== undefined &&
      (typeof issuer !== "string" ||
        !publicOrigin(origin(issuer)) ||
        (issuer !== origin(issuer) &&
          issuer !== origin(issuer) + "/" &&
          !endpoint(issuer.slice(origin(issuer).length))))
    )
      throw invalid();
    if (issuer && Object.keys(oauth).length === 2) {
      extra.oauth = { issuer, scope };
    } else {
      if (
        (authorizationPath === undefined
          ? !endpoint(devicePath) || authorizationOrigin !== undefined
          : !endpoint(authorizationPath) ||
            devicePath !== undefined ||
            deviceOrigin !== undefined ||
            verificationOrigin !== undefined) ||
        (authorizationOrigin !== undefined && !publicOrigin(authorizationOrigin)) ||
        !endpoint(tokenPath) ||
        (deviceOrigin !== undefined && !publicOrigin(deviceOrigin)) ||
        (tokenOrigin !== undefined && !publicOrigin(tokenOrigin)) ||
        (verificationOrigin !== undefined && !publicOrigin(verificationOrigin))
      )
        throw invalid();
      const flow = endpoint(authorizationPath)
        ? { authorizationPath, authorizationOrigin }
        : endpoint(devicePath)
          ? { devicePath }
          : undefined;
      if (!flow) throw invalid();
      extra.oauth = {
        ...flow,
        tokenPath,
        scope,
        deviceOrigin,
        tokenOrigin,
        verificationOrigin,
        issuer,
      };
      const targets = oauthTargets({ baseUrl, oauth: extra.oauth });
      if (issuer && origin(issuer) !== origin(targets.startUrl)) throw invalid();
    }
  } else if (oauth !== undefined) throw invalid();
  if (pagination !== undefined) {
    if (
      !plain(pagination) ||
      Object.keys(pagination).some((k) => !["param", "next", "maxPages", "start"].includes(k))
    )
      throw invalid();
    const { param, next, maxPages, start } = pagination;
    if (
      typeof param !== "string" ||
      !/^[A-Za-z_][A-Za-z0-9_-]{0,48}$/.test(param) ||
      path
        .split(/[?&]/)
        .slice(1)
        .some((part) => part.split("=")[0] === param) ||
      typeof next !== "string" ||
      next.length > 160 ||
      next.split(".").some((k) => forbidden.has(k) || !/^[A-Za-z0-9_-]+$/.test(k)) ||
      typeof maxPages !== "number" ||
      !Number.isInteger(maxPages) ||
      maxPages < 2 ||
      maxPages > 10 ||
      (start !== undefined && start !== 0 && start !== 1) ||
      reduce === "single"
    )
      throw invalid();
    extra.pagination = { param, next, maxPages, ...(start === undefined ? {} : { start }) };
  }
  if (combine !== undefined) {
    if (!Array.isArray(combine) || !combine.length || combine.length > 3) throw invalid();
    extra.combine = combine.map((step) => {
      if (!plain(step) || Object.keys(step).length !== 2) throw invalid();
      const { op, source } = step;
      if (op !== "add" && op !== "subtract" && op !== "multiply" && op !== "divide")
        throw invalid();
      return { op, source: parsePlan(source, true) };
    });
  }
  return {
    name: name.trim(),
    unit,
    baseUrl,
    path,
    auth,
    field,
    reduce,
    scale,
    offset,
    intervalMinutes,
    headers: headers as Record<string, string>,
    ...extra,
  };
}

function numbers(plan: ApiPlan, data: unknown) {
  let items = [data];
  for (const part of plan.field.split(".")) {
    items = items.flatMap((item) => {
      if (part === "*" && item && typeof item === "object") return Object.values(item);
      if (item && typeof item === "object" && Object.hasOwn(item, part))
        return [(item as Record<string, unknown>)[part]];
      throw new Error(
        "응답에 요청한 숫자 경로가 없습니다. AI에게 항목을 다시 확인해 달라고 요청하세요.",
      );
    });
    if (items.length > 10000) throw new Error("집계할 항목이 너무 많습니다.");
  }
  const values = items.map((v) =>
    typeof v === "string" && /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v)
      ? Number(v)
      : typeof v === "number"
        ? v
        : NaN,
  );
  return values;
}
export function extractReading(plan: ApiPlan, data: unknown) {
  return aggregate(plan, numbers(plan, data));
}
function aggregate(plan: ApiPlan, values: number[]) {
  if (
    !values.length ||
    !values.every(Number.isFinite) ||
    (plan.reduce === "single" && values.length !== 1)
  )
    throw new Error("응답에서 유효한 숫자를 찾지 못했습니다.");
  const sum = values.reduce((a, b) => a + b, 0);
  const result =
    plan.reduce === "min"
      ? Math.min(...values)
      : plan.reduce === "max"
        ? Math.max(...values)
        : plan.reduce === "avg"
          ? sum / values.length
          : sum;
  const value = result * plan.scale + plan.offset;
  if (!Number.isFinite(value) || Math.abs(value) > 1e15)
    throw new Error("계산 결과가 범위를 벗어났습니다.");
  return value;
}

export async function readJson(
  url: string,
  headers: Record<string, string>,
  deps: GithubDeps,
  form = "",
) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 15000);
  deps.signal?.addEventListener("abort", cancel);
  try {
    if (deps.signal?.aborted) throw new Error();
    const native = !deps.fetch && nativeJson(url, headers, form);
    if (native) return JSON.parse(await native);
    const response = await (deps.fetch ?? globalThis.fetch)(url, {
      method: form ? "POST" : "GET",
      ...(form ? { body: form } : {}),
      headers,
      signal: controller.signal,
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
    if (
      (!response.ok &&
        !(
          headers["content-type"] === "application/x-www-form-urlencoded" && response.status === 400
        )) ||
      response.redirected ||
      !response.body
    )
      throw new Error();
    const stream = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "",
      count = 0;
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      count += value.byteLength;
      if (count > 1048576) {
        await stream.cancel();
        throw new Error();
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new Error("API를 읽지 못했습니다. 주소, 인증 권한, JSON 응답을 확인하세요.");
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener("abort", cancel);
  }
}

type OAuthDeps = GithubDeps & {
  wait?: (millis: number) => Promise<void>;
  confirmedTargets?: ReturnType<typeof oauthTargets>;
};
const grantBinding = (plan: ApiPlan) =>
  JSON.stringify(
    plan.oauth?.authorizationPath || oauthTargets(plan).crossHost
      ? [plan.baseUrl, plan.path, plan.oauth]
      : [plan.baseUrl, plan.oauth],
  );
const grantScope = (plan: ApiPlan) => plan.baseUrl + "/.one-oauth";
const grantError = () =>
  new Error("OAuth 승인을 확인할 수 없습니다. 서비스 주소와 권한을 확인하고 다시 인증하세요.");
async function oauthPost(
  plan: ApiPlan,
  target: "startUrl" | "tokenUrl",
  fields: Record<string, string>,
  deps: GithubDeps,
) {
  const form = Object.entries(fields)
    .map(([key, value]) => key + "=" + encodeURIComponent(value))
    .join("&");
  const data: unknown = await readJson(
    oauthTargets(plan)[target],
    { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    deps,
    form,
  );
  if (deps.signal?.aborted || !plain(data)) throw grantError();
  return data;
}
function tokenString(value: unknown): value is string {
  return typeof value === "string" && /^[!-~]{1,8192}$/.test(value);
}
async function sealGrant(
  plan: ApiPlan,
  clientId: string,
  data: Record<string, unknown>,
  previous = "",
) {
  const {
    access_token: access,
    refresh_token: refresh = previous,
    expires_in: ttl,
    token_type: type,
    scope,
  } = data;
  if (
    data.error ||
    !tokenString(access) ||
    typeof type !== "string" ||
    type.toLowerCase() !== "bearer" ||
    (refresh !== "" && !tokenString(refresh)) ||
    (ttl !== undefined && (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl <= 0)) ||
    (scope !== undefined &&
      (typeof scope !== "string" ||
        scope.split(" ").some((s) => !plan.oauth!.scope.split(" ").includes(s))))
  )
    throw grantError();
  const expires = typeof ttl === "number" ? Date.now() + ttl * 1000 : 0;
  const sealed = await sealForPreview(
    grantScope(plan),
    JSON.stringify({ binding: grantBinding(plan), access, refresh, clientId, expires }),
  );
  return { access, sealed };
}
async function usableGrant(plan: ApiPlan, sealed: string, deps: GithubDeps) {
  const grant = JSON.parse((await bearer(grantScope(plan), sealed)).slice(7));
  if (grant.binding !== grantBinding(plan) || !tokenString(grant.access)) throw grantError();
  if (!grant.expires || grant.expires > Date.now() + 5000) return { access: grant.access, sealed };
  if (!tokenString(grant.refresh)) throw grantError();
  const data = await oauthPost(
    plan,
    "tokenUrl",
    { grant_type: "refresh_token", client_id: grant.clientId, refresh_token: grant.refresh },
    deps,
  );
  return sealGrant(plan, grant.clientId, data, grant.refresh);
}
function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(grantError());
    const stop = () => {
      clearTimeout(timer);
      reject(grantError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}
export const publicClientId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(value);
function approvedLogin(input: ApiPlan, clientId: string, deps: OAuthDeps) {
  const plan = parsePlan(input);
  if (!plan.oauth || !publicClientId(clientId)) throw grantError();
  const targets = oauthTargets(plan);
  if (targets.crossHost && JSON.stringify(deps.confirmedTargets) !== JSON.stringify(targets))
    throw new Error("먼저 데이터와 인증 주소를 확인하세요.");
  return { plan, oauth: plan.oauth, targets };
}
export async function authorizeBrowser(
  input: ApiPlan,
  clientId: string,
  browser: BrowserOAuth,
  deps: OAuthDeps = {},
) {
  const { plan, oauth, targets } = approvedLogin(input, clientId, deps);
  if (!targets.browser) throw grantError();
  const fields = await browserCode(browser, targets.startUrl, clientId, oauth.scope, deps.signal);
  const data = await oauthPost(plan, "tokenUrl", fields, deps);
  return (await sealGrant(plan, clientId, data)).sealed;
}
export async function authorizeDevice(
  input: ApiPlan,
  clientId: string,
  show: (challenge: { url: string; code: string }) => void,
  deps: OAuthDeps = {},
) {
  const { plan, oauth, targets } = approvedLogin(input, clientId, deps);
  if (targets.browser) throw grantError();
  const challenge = await oauthPost(
    plan,
    "startUrl",
    { client_id: clientId, scope: oauth.scope },
    deps,
  );
  const {
    verification_uri: url = challenge.verification_url,
    user_code: code,
    device_code: device,
    expires_in: ttl,
    interval = 5,
  } = challenge;
  if (
    !tokenString(device) ||
    typeof code !== "string" ||
    !/^[A-Za-z0-9 -]{1,40}$/.test(code) ||
    typeof url !== "string" ||
    origin(url) !== targets.verification ||
    url.length > 1024 ||
    !/^https:\/\/[a-z0-9.-]+(?:\/(?!\/)[a-zA-Z0-9_./~-]*)?$/.test(url) ||
    /\/\.{1,2}(?:\/|$)/.test(url) ||
    typeof ttl !== "number" ||
    !Number.isFinite(ttl) ||
    ttl <= 0 ||
    typeof interval !== "number" ||
    !Number.isInteger(interval) ||
    interval < 1 ||
    interval > 300
  )
    throw grantError();
  const expires = Date.now() + Math.min(ttl, 900) * 1000;
  let delay = interval * 1000;
  show({ url, code });
  while (Date.now() + delay < expires) {
    if (deps.wait) await deps.wait(delay);
    else await pause(delay, deps.signal);
    if (Date.now() >= expires || deps.signal?.aborted) break;
    const data = await oauthPost(
      plan,
      "tokenUrl",
      {
        client_id: clientId,
        device_code: device,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      },
      deps,
    );
    if (data.error === "slow_down") {
      delay += 5000;
      continue;
    }
    if (data.error === "authorization_pending") continue;
    if (data.error === "access_denied") throw new Error("서비스에서 승인을 거절했습니다.");
    return (await sealGrant(plan, clientId, data)).sealed;
  }
  throw new Error("인증 시간이 만료되었습니다. 다시 시도하세요.");
}

export const planSources = (plan: ApiPlan) => [
  plan,
  ...(plan.combine ?? []).map((step) => step.source),
];
const bundled = (plan: ApiPlan) => !!(plan.combine || plan.oauth);
export function packInputs(plan: ApiPlan, keys: string[]) {
  return bundled(plan) ? JSON.stringify(keys) : (keys[0] ?? "");
}

export async function apiHeaders(plan: ApiPlan, key: string) {
  const headers: Record<string, string> = { accept: "application/json", ...plan.headers };
  if (plan.auth === "bearer" || plan.auth === "x-api-key") {
    if (!isProtected(key)) throw invalid();
    const authorization = await bearer(plan.baseUrl, key);
    if (plan.auth === "bearer") headers.authorization = authorization;
    else headers["x-api-key"] = authorization.slice(7);
  }
  return headers;
}

async function readPages(plan: ApiPlan, headers: Record<string, string>, deps: GithubDeps) {
  const page = plan.pagination;
  let cursor = page?.start?.toString();
  const seen = new Set<string>();
  const values: number[] = [];
  for (let index = 0; index < (page?.maxPages ?? 1); index++) {
    let url = plan.baseUrl + plan.path;
    if (page && cursor !== undefined) {
      if (seen.has(cursor)) throw new Error("페이지가 반복되어 조회를 중단했습니다.");
      seen.add(cursor);
      url += (plan.path.includes("?") ? "&" : "?") + page.param + "=" + encodeURIComponent(cursor);
    }
    const data: unknown = await readJson(url, headers, deps);
    if (deps.signal?.aborted) throw new Error("조회 취소");
    const batch = numbers(plan, data);
    if (values.length + batch.length > 10000 || !batch.every(Number.isFinite))
      throw new Error("페이지의 숫자 또는 항목 수를 확인하세요.");
    values.push(...batch);
    if (!page) return aggregate(plan, values);
    let next: unknown = data;
    for (const key of page.next.split(".")) {
      if (next == null) break;
      if (!plain(next)) throw new Error("페이지 경로를 확인하세요.");
      next = Object.hasOwn(next, key) ? next[key] : undefined;
    }
    if (next === null || next === undefined || next === "" || next === false)
      return aggregate(plan, values);
    if (page.start !== undefined) {
      if (next !== true) throw new Error("다음 페이지 여부가 불명확합니다.");
      cursor = String(page.start + index + 1);
    } else {
      if (
        (typeof next !== "string" && !(typeof next === "number" && Number.isSafeInteger(next))) ||
        String(next).length > 1024
      )
        throw new Error("페이지 커서를 확인하세요.");
      cursor = String(next);
    }
  }
  throw new Error("승인한 페이지 한도를 넘었습니다. 일부 결과는 저장하지 않습니다.");
}

export async function executePlan(
  input: unknown,
  credential: string,
  deps: GithubDeps = {},
  onRotation?: (keys: string[]) => Promise<void> | void,
) {
  const plan = parsePlan(input);
  const sources = planSources(plan);
  const keys: unknown = bundled(plan) ? JSON.parse(credential) : [credential];
  if (
    !Array.isArray(keys) ||
    keys.length !== sources.length ||
    sources.some((source, i) => (source.auth === "none" ? !!keys[i] : !isProtected(keys[i])))
  )
    throw new Error("API별 인증을 확인하세요.");
  let value = 0;
  for (const [index, source] of sources.entries()) {
    const headers = await apiHeaders(source, keys[index]);
    if (source.auth === "oauth") {
      const grant = await usableGrant(source, keys[index], deps);
      headers.authorization = "Bearer " + grant.access;
      if (keys[index] !== grant.sealed) {
        keys[index] = grant.sealed;
        await onRotation?.([...keys]);
      }
    }
    const amount = await readPages(source, headers, deps);
    const op = plan.combine?.[index - 1]?.op;
    value =
      op === "add"
        ? value + amount
        : op === "subtract"
          ? value - amount
          : op === "multiply"
            ? value * amount
            : op === "divide"
              ? value / amount
              : amount;
    if (!Number.isFinite(value) || Math.abs(value) > 1e15)
      throw new Error("API 계산식과 분모를 확인하세요.");
  }
  return { value, credential: packInputs(plan, keys) };
}

export async function queryApi(input: unknown, credential: string, deps: GithubDeps = {}) {
  return (await executePlan(input, credential, deps)).value;
}

export type ApiBatch = Map<string, Promise<QuotaOption[]>>;

export function previewQuota(client: OneEngineClient, query: QuotaQuery, deps: GithubDeps = {}) {
  return queryQuota(client, query, undefined, deps, readJson, publicOrigin);
}

export function storedPlan(record: ApiConnectionRecord) {
  const raw: unknown = JSON.parse(record.planJson);
  if (plain(raw) && (raw.auth === "google" || raw.auth === "relay" || raw.auth === "codex"))
    return savedQuotaPlan(raw, record, publicOrigin);
  return parsePlan(raw);
}

export function due(record: ApiConnectionRecord, now = new Date()) {
  const plan = storedPlan(record);
  return (
    plan.intervalMinutes > 0 &&
    now.getTime() - Date.parse(record.lastSync) >= plan.intervalMinutes * 60000
  );
}

export async function collectApi(
  client: OneEngineClient,
  snapshot: AppSnapshot,
  metricKey: string,
  deps: GithubDeps = {},
  batch?: ApiBatch,
) {
  const record = snapshot.apiConnections[metricKey];
  if (!record) throw new Error("연결이 해제됐습니다.");
  const plan = storedPlan(record);
  if (plan.auth === "google" || plan.auth === "relay" || plan.auth === "codex") {
    const key = JSON.stringify([
      plan.auth,
      plan.baseUrl,
      plan.auth === "relay" ? record.sealedInputs : plan.binding,
    ]);
    const request =
      batch?.get(key) ??
      queryQuota(client, plan, record.sealedInputs, deps, readJson, publicOrigin);
    batch?.set(key, request);
    const row = (await request).find((entry) => entry.field === plan.field);
    if (deps.signal?.aborted) throw new Error("동기화가 취소됐습니다.");
    if (!row) throw new Error("이전에 선택한 한도 항목이 없습니다.");
    return { metricKey, lastSync: record.lastSync, value: row.value, disconnect: false };
  }
  if (record.credentialScope !== (bundled(plan) || plan.auth === "none" ? "" : plan.baseUrl))
    throw invalid();
  let previousInputs = record.sealedInputs ?? "";
  if (planSources(plan).some((source) => source.oauth)) {
    const current = (await client.getSnapshot({})).apiConnections[metricKey];
    if (!current || current.lastSync !== record.lastSync)
      throw new Error("연결 상태가 변경되었습니다.");
    previousInputs = current.sealedInputs ?? "";
  }
  const { value } = await executePlan(
    plan,
    bundled(plan) ? previousInputs : (snapshot.credentials[record.credentialScope] ?? ""),
    deps,
    async (keys) => {
      const sealedInputs = packInputs(plan, keys);
      await client.apiReading({
        metricKey,
        lastSync: record.lastSync,
        disconnect: false,
        value: 0,
        previousInputs,
        sealedInputs,
      });
      previousInputs = sealedInputs;
    },
  );
  if (deps.signal?.aborted) throw new Error("동기화가 취소됐습니다.");
  return {
    metricKey,
    lastSync: record.lastSync,
    value,
    disconnect: false,
  };
}

export async function refreshApi(
  client: OneEngineClient,
  snapshot: AppSnapshot,
  metricKey: string,
  deps: GithubDeps = {},
  batch?: ApiBatch,
) {
  return client.apiReading(await collectApi(client, snapshot, metricKey, deps, batch));
}
