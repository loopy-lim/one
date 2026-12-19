import registrations from "./oauthRegistry.json";
import { desktopRedirect, mobileRedirect } from "./browserOAuth";
import { oauthTargets, parsePlan, publicClientId, readJson, type ApiPlan } from "./api";
import type { GithubDeps } from "./github";

export type ClientCache = {
  get(key: string): Promise<string | null>;
  put(key: string, id: string): Promise<void>;
};
export interface ClientRegistration {
  baseUrl: string;
  issuer: string;
  authorizationEndpoint?: string;
  deviceEndpoint?: string;
  verificationOrigin?: string;
  tokenEndpoint: string;
  redirectUri?: string;
  scopes: string[];
  clientId: string;
}
export const registry: readonly ClientRegistration[] = registrations;

interface Options extends GithubDeps {
  registry?: readonly ClientRegistration[];
  cache?: ClientCache;
  redirectUri?: string;
  confirmedTargets?: ReturnType<typeof oauthTargets>;
}
const deviceGrant = "urn:ietf:params:oauth:grant-type:device_code";
const unsupported = () =>
  new Error("이 서비스에서 One을 자동으로 등록할 수 없습니다. 서비스의 앱 등록이 필요합니다.");
const mismatch = () =>
  new Error("서비스가 공개한 인증 주소나 권한이 제안과 다릅니다. 공식 문서를 확인하세요.");
const origin = (address: string) => address.split("/").slice(0, 3).join("/");
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const supports = (list: unknown, item: string) => Array.isArray(list) && list.includes(item);
const supportsGrant = (grants: unknown, grant: string) =>
  grants === undefined ? grant === "authorization_code" : supports(grants, grant);
const supportsBrowser = (doc: Record<string, unknown>) =>
  supports(doc.code_challenge_methods_supported, "S256") &&
  supports(doc.response_types_supported, "code") &&
  supportsGrant(doc.grant_types_supported, "authorization_code");
function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("연결을 취소했습니다.");
}
function issuerOf(source: ApiPlan) {
  return source.oauth?.issuer ?? origin(oauthTargets(source).startUrl);
}
function registered(source: ApiPlan, options: Options) {
  const issuer = issuerOf(source);
  const scopes = source.oauth!.scope.split(" ");
  const targets = source.oauth?.tokenPath ? oauthTargets(source) : undefined;
  const candidates = (options.registry ?? registry).filter((entry) => {
    if (
      entry.issuer !== issuer ||
      entry.baseUrl !== source.baseUrl ||
      !publicClientId(entry.clientId) ||
      !Array.isArray(entry.scopes) ||
      !scopes.every((s) => entry.scopes.includes(s))
    )
      return false;
    if (targets && targets.tokenUrl !== entry.tokenEndpoint) return false;
    if (entry.deviceEndpoint)
      return (
        !entry.authorizationEndpoint &&
        !entry.redirectUri &&
        (!targets ||
          (!targets.browser &&
            entry.deviceEndpoint === targets.startUrl &&
            (entry.verificationOrigin ?? origin(entry.deviceEndpoint)) === targets.verification))
      );
    return (
      !!options.redirectUri &&
      entry.redirectUri === options.redirectUri &&
      !entry.deviceEndpoint &&
      !!entry.authorizationEndpoint &&
      (!targets || (targets.browser && entry.authorizationEndpoint === targets.startUrl))
    );
  });
  return candidates.find((entry) => entry.authorizationEndpoint) ?? candidates[0];
}
export function configuredClient(source: ApiPlan, options: Options = {}) {
  return registered(source, options)?.clientId;
}

async function metadata(issuer: string, options: Options) {
  const host = origin(issuer);
  const tenant = issuer.slice(host.length).replace(/\/$/, "");
  const urls = [
    host + "/.well-known/oauth-authorization-server" + tenant,
    host + tenant + "/.well-known/openid-configuration",
  ];
  for (const url of urls) {
    check(options.signal);
    let document: unknown;
    try {
      document = await readJson(url, { accept: "application/json" }, options);
    } catch {
      continue;
    }
    check(options.signal);
    if (!object(document) || document.issuer !== issuer || document.error) throw mismatch();
    return document;
  }
  check(options.signal);
  throw new Error(
    "서비스의 공개 로그인 정보를 읽지 못했습니다. 연결을 확인하고 다시 시도하거나 고급 설정을 사용하세요.",
  );
}
function validateMetadata(source: ApiPlan, document: Record<string, unknown>) {
  const targets = oauthTargets(source);
  const start = targets.browser
    ? document.authorization_endpoint
    : document.device_authorization_endpoint;
  const grant = targets.browser ? "authorization_code" : deviceGrant;
  if (
    start !== targets.startUrl ||
    document.token_endpoint !== targets.tokenUrl ||
    !supportsGrant(document.grant_types_supported, grant) ||
    !supports(document.token_endpoint_auth_methods_supported, "none") ||
    (targets.browser && !supportsBrowser(document)) ||
    (document.scopes_supported !== undefined &&
      !source.oauth!.scope.split(" ").every((scope) => supports(document.scopes_supported, scope)))
  )
    throw mismatch();
}

function withEndpoints(
  source: ApiPlan,
  options: Options,
  entry?: ClientRegistration,
  doc?: Record<string, unknown>,
) {
  const oauth = source.oauth!;
  const authorization = entry?.authorizationEndpoint ?? doc?.authorization_endpoint;
  const device = entry?.deviceEndpoint ?? doc?.device_authorization_endpoint;
  const token = entry?.tokenEndpoint ?? doc?.token_endpoint;
  const browser =
    !!options.redirectUri && typeof authorization === "string" && (!doc || supportsBrowser(doc));
  const start = browser ? authorization : device;
  if (typeof start !== "string" || typeof token !== "string") throw unsupported();
  const startOrigin = origin(start),
    startPath = start.slice(startOrigin.length),
    tokenOrigin = origin(token);
  const flow = browser
    ? { authorizationOrigin: startOrigin, authorizationPath: startPath }
    : {
        deviceOrigin: startOrigin,
        devicePath: startPath,
        verificationOrigin: entry?.verificationOrigin ?? startOrigin,
      };
  const resolved = parsePlan({
    ...source,
    oauth: { ...oauth, ...flow, tokenOrigin, tokenPath: token.slice(tokenOrigin.length) },
  });
  if (doc) validateMetadata(resolved, doc);
  check(options.signal);
  return resolved;
}

export function applyRegistry(plan: ApiPlan, options: Options = {}) {
  function resolve(source: ApiPlan) {
    if (!source.oauth?.issuer || source.oauth.tokenPath) return source;
    const entry = registered(source, options);
    return entry ? withEndpoints(source, options, entry) : source;
  }
  const root = resolve(plan);
  if (!root.combine) return root;
  return {
    ...root,
    combine: root.combine.map((step) => ({ ...step, source: resolve(step.source) })),
  };
}

export async function discoverOAuth(input: ApiPlan, options: Options = {}) {
  const source = parsePlan(input);
  if (!source.oauth?.issuer || source.oauth.tokenPath) throw mismatch();
  const entry = registered(source, options);
  const doc = entry ? undefined : await metadata(source.oauth.issuer, options);
  return withEndpoints(source, options, entry, doc);
}

async function register(source: ApiPlan, options: Options) {
  const targets = oauthTargets(source);
  const issuer = issuerOf(source);
  const doc = await metadata(issuer, options);
  validateMetadata(source, doc);
  const url = doc.registration_endpoint;
  if (typeof url !== "string") throw unsupported();
  const host = origin(issuer);
  if (
    !url.startsWith(host + "/") ||
    !/^\/[a-zA-Z0-9_-][a-zA-Z0-9_./~-]{0,400}$/.test(url.slice(host.length)) ||
    url.includes("..") ||
    url === targets.startUrl ||
    url === targets.tokenUrl
  )
    throw mismatch();
  const grant = targets.browser ? "authorization_code" : deviceGrant;
  const grants = [grant];
  if (
    Array.isArray(doc.grant_types_supported) &&
    doc.grant_types_supported.includes("refresh_token")
  )
    grants.push("refresh_token");
  const body = {
    client_name: "One",
    application_type:
      !targets.browser ||
      options.redirectUri === mobileRedirect ||
      options.redirectUri === desktopRedirect
        ? "native"
        : "web",
    token_endpoint_auth_method: "none",
    grant_types: grants,
    scope: source.oauth!.scope,
    ...(targets.browser
      ? { redirect_uris: [options.redirectUri], response_types: ["code"] }
      : { response_types: [] }),
  };
  check(options.signal);
  const response: unknown = await readJson(
    url,
    { accept: "application/json", "content-type": "application/json" },
    options,
    JSON.stringify(body),
  ).catch(() => {
    throw new Error(
      "One을 등록하지 못했습니다. 서비스의 앱 등록 정책을 확인하거나 다시 시도하세요.",
    );
  });
  check(options.signal);
  if (
    !object(response) ||
    response.error ||
    !publicClientId(response.client_id) ||
    response.client_secret !== undefined ||
    response.token_endpoint_auth_method !== "none" ||
    !supportsGrant(response.grant_types, grant)
  )
    throw unsupported();
  if (
    targets.browser &&
    response.redirect_uris !== undefined &&
    (!Array.isArray(response.redirect_uris) ||
      response.redirect_uris.length !== 1 ||
      response.redirect_uris[0] !== options.redirectUri)
  )
    throw mismatch();
  if (
    response.scope !== undefined &&
    (typeof response.scope !== "string" ||
      response.scope.split(" ").sort().join(" ") !==
        source.oauth!.scope.split(" ").sort().join(" "))
  )
    throw mismatch();
  return response.client_id;
}

const pending = new Set<string>();
export async function resolveClientId(input: ApiPlan, options: Options = {}) {
  const source = parsePlan(input);
  const targets = oauthTargets(source);
  if (targets.browser && !options.redirectUri) throw unsupported();
  if (targets.crossHost && JSON.stringify(options.confirmedTargets) !== JSON.stringify(targets))
    throw new Error("먼저 데이터와 인증 주소를 확인하세요.");
  check(options.signal);
  const builtIn = configuredClient(source, options);
  if (builtIn) return builtIn;
  const key = JSON.stringify([
    "v1",
    source.baseUrl,
    issuerOf(source),
    targets,
    targets.browser ? options.redirectUri : null,
    source.oauth!.scope.split(" ").sort(),
  ]);
  if (pending.has(key))
    throw new Error("같은 서비스의 등록을 진행 중입니다. 잠시 뒤 다시 시도하세요.");
  pending.add(key);
  try {
    const cached = await options.cache?.get(key).catch(() => null);
    check(options.signal);
    if (publicClientId(cached)) return cached;
    const id = await register(source, options);
    await options.cache?.put(key, id).catch(() => {});
    check(options.signal);
    return id;
  } finally {
    pending.delete(key);
  }
}
