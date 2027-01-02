import { parsePlan, readJson, type ApiProposal } from "./api";
import { apiAddress, serverBase } from "./discovery";
import type { GithubDeps } from "./github";
import metrics from "./publicMetrics.json";

const directory = "https://api.apis.guru/v2";
const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, "");
type Metric = (typeof metrics)[number];

export function apiSearchQuery(input: string) {
  const action =
    /(openapi|api|json)(?:를|도|을)?\s*(?:(?:주소|문서)(?:를|도)?\s*)?(?:(?:직접|알아서|자동으로|대신|좀)\s*)*(?:찾아(?:서\s*연결해)?|찾기|가져오기|(?:검색|연결|조회)(?:해|하기)?)(?:\s*(?:줘|주세요|줄래))?[.!?。？！]*$/i.exec(
      input.trimEnd(),
    );
  if (!action) return;
  const start = input.slice(0, action.index);
  return (/[a-z0-9-]$/i.test(start) ? start + action[1] : start).trim();
}

export function publicMetrics(search: string) {
  const query = normalize(search);
  return metrics.filter(({ name, provider, aliases }) =>
    [name, provider, ...aliases].some(
      (key) => normalize(key).includes(query) || query.includes(normalize(key)),
    ),
  );
}

export function suggestedMetric(text: string) {
  const query = normalize(text).replace(/[.!?。？！]+$/, "");
  const bare = query
    .replace(/^(?:오늘의?|현재|지금|최신)/, "")
    .replace(
      /(?:을|를|이|가)?(?:위젯(?:으로)?)?(?:얼마야|얼마인가요|보여|알려|만들어|조회해|가져와|연결해)?(?:줘|주세요|줄래)?$/,
      "",
    );
  return metrics.find(({ name, aliases }) =>
    [name, ...aliases].some((key) => normalize(key) === bare),
  );
}

export function metricProposal(metric: Metric): ApiProposal {
  const { name, unit, field, scale, url } = metric;
  const plan = parsePlan({ ...apiAddress(url), name, unit, field, scale, auth: "none" });
  return {
    plan,
    recipeJson: JSON.stringify({
      title: name,
      metric: "$api",
      aggregation: "latest",
      days: 7,
      chart: "stat",
    }),
    publisher: metric.provider,
  };
}

export type DirectoryEntry =
  | { kind: "provider"; provider: string }
  | { kind: "spec"; provider: string; title: string; url: string }
  | { kind: "operation"; provider: string; title: string; url: string; parameters: string[] };

type Operation = Extract<DirectoryEntry, { kind: "operation" }>;
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function label(value: unknown) {
  return typeof value === "string" && !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(value)
    ? value.slice(0, 100)
    : "";
}
function domain(value: unknown): value is string {
  return (
    typeof value === "string" && /^[a-z0-9.-]+$/.test(value) && !!apiAddress(`https://${value}`)
  );
}
function specUrl(provider: string, url: unknown): url is string {
  const prefix = `${directory}/specs/${provider}/`;
  return (
    typeof url === "string" &&
    url.startsWith(prefix) &&
    /^(?:[a-zA-Z0-9._~-]+\/)+openapi\.json$/.test(url.slice(prefix.length)) &&
    !!apiAddress(url)
  );
}
function matchesProvider(url: string, provider: string) {
  const host = apiAddress(url)?.baseUrl.slice(8);
  return host === provider || !!host?.endsWith("." + provider);
}

export function parameterValue(entry: Operation, name: string, value: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 120) return;
  if (entry.url.split("?")[0]!.includes(`{${name}}`))
    return /^[A-Za-z0-9_~-][A-Za-z0-9_.~-]*$/.test(value) ? value : undefined;
  if (/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069%&=#]/.test(value)) return;
  try {
    return encodeURIComponent(value)
      .replaceAll("%2C", ",")
      .replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16));
  } catch {
    return;
  }
}

export function operationUrl(entry: Operation, values: Record<string, string>) {
  let url = entry.url;
  for (const name of entry.parameters) {
    if (!Object.hasOwn(values, name)) return;
    const value = parameterValue(entry, name, values[name]!);
    if (!value) return;
    url = url.replaceAll(`{${name}}`, value);
  }
  return matchesProvider(url, entry.provider) ? url : undefined;
}

function localObject(document: Record<string, unknown>, value: unknown) {
  for (let depth = 0; depth < 8 && object(value); depth++) {
    if (!("$ref" in value)) return value;
    const ref = value.$ref;
    if (typeof ref !== "string" || !ref.startsWith("#/") || ref.length > 512) return;
    let pointer: string;
    try {
      pointer = decodeURIComponent(ref.slice(2));
    } catch {
      return;
    }
    value = document;
    for (const part of pointer.split("/")) {
      const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
      if (!object(value) || !Object.hasOwn(value, key)) return;
      value = value[key];
    }
  }
}

function securityPolicy(document: Record<string, unknown>) {
  const components = object(document.components) ? document.components : {};
  const schemes = object(components.securitySchemes) ? components.securitySchemes : {};
  const supported = new Map<string, boolean>();
  const credentialNames = new Set<string>();
  for (const [id, definition] of Object.entries(schemes)) {
    const scheme = localObject(document, definition);
    if (!scheme) continue;
    if (scheme.type === "apiKey" && typeof scheme.name === "string" && scheme.name.trim()) {
      const name = scheme.name.trim().toLowerCase();
      credentialNames.add(name);
      supported.set(id, scheme.in === "header" && name === "x-api-key");
    } else if (scheme.type === "http" && typeof scheme.scheme === "string") {
      supported.set(id, scheme.scheme.toLowerCase() === "bearer");
    } else if (scheme.type === "oauth2" || scheme.type === "openIdConnect") {
      supported.set(id, true);
    }
  }
  function allows(requirements: unknown = document.security) {
    if (requirements === undefined) return true;
    if (!Array.isArray(requirements)) return false;
    let usable = !requirements.length;
    for (const requirement of requirements) {
      if (!object(requirement)) return false;
      const names = Object.keys(requirement);
      if (names.some((name) => !supported.has(name))) return false;
      if (!names.length || (names.length === 1 && supported.get(names[0]!))) usable = true;
    }
    return usable;
  }
  return { allows, credentialNames };
}

function operation(
  provider: string,
  base: string,
  path: string,
  entry: Record<string, unknown>,
  get: Record<string, unknown>,
  document: Record<string, unknown>,
  credentialNames: Set<string>,
): Operation | undefined {
  if (!/^\/(?!\/)/.test(path) || /[?#]/.test(path)) return;
  const parameters = [
    ...new Set(Array.from(path.matchAll(/\{([A-Za-z][A-Za-z0-9_-]{0,48})\}/g), (m) => m[1]!)),
  ];
  let url = base + path;
  const declared = [
    ...(Array.isArray(entry.parameters) ? entry.parameters : []),
    ...(Array.isArray(get.parameters) ? get.parameters : []),
  ];
  for (const definition of declared) {
    const param = localObject(document, definition);
    if (!param) return;
    if (param.required !== true || param.in === "path") continue;
    if (param.in !== "query") return;
    const name = param.name;
    if (
      typeof name !== "string" ||
      !/^[A-Za-z][A-Za-z0-9_-]{0,48}$/.test(name) ||
      parameters.includes(name)
    )
      return;
    if (parameters.length >= 6) return;
    parameters.push(name);
    url += `${url.includes("?") ? "&" : "?"}${name}={${name}}`;
  }
  if (
    parameters.length > 6 ||
    parameters.some(
      (name) =>
        credentialNames.has(name.toLowerCase()) ||
        /key|token|secret|password|passwd|signature|auth|credential|constructor|prototype|accessid|^sig$/i.test(
          name,
        ),
    )
  )
    return;
  const result: Operation = {
    kind: "operation",
    provider,
    title: label(get.summary) || label(get.operationId),
    url,
    parameters,
  };
  if (operationUrl(result, Object.fromEntries(parameters.map((name) => [name, "value"]))))
    return result;
}

function words(search: string) {
  const tokens = search.toLowerCase().match(/[a-z0-9][a-z0-9.-]+/g) ?? [];
  return tokens.filter((word) => word !== "api" && word !== "openapi").slice(0, 12);
}

function entries(input: unknown, search: string, parent?: DirectoryEntry): DirectoryEntry[] {
  if (!object(input)) return [];
  const terms = words(search);
  if (!parent) {
    const names: unknown[] = Array.isArray(input.data) ? input.data : [];
    const providers = [...new Set(names.filter(domain))];
    const exact = providers.filter((name) =>
      terms.some((term) => name === term || name.split(".")[0] === term),
    );
    const matches = exact.length
      ? exact
      : providers.filter((name) => terms.some((term) => name.includes(term)));
    return matches.map((provider) => ({ kind: "provider", provider }));
  }
  const { provider } = parent;
  if (parent.kind === "provider" && object(input.apis)) {
    return Object.values(input.apis).flatMap((api): DirectoryEntry[] => {
      if (!object(api) || !specUrl(provider, api.swaggerUrl)) return [];
      return [
        {
          kind: "spec",
          provider,
          title: object(api.info) ? label(api.info.title) : "",
          url: api.swaggerUrl,
        },
      ];
    });
  }
  if (
    parent.kind !== "spec" ||
    typeof input.openapi !== "string" ||
    !input.openapi.startsWith("3.") ||
    !object(input.paths)
  )
    return [];
  const security = securityPolicy(input);
  const found: Operation[] = [];
  for (const [path, entry] of Object.entries(input.paths)) {
    if (!object(entry) || !object(entry.get)) continue;
    if (!security.allows(entry.get.security)) continue;
    const servers = entry.get.servers ?? entry.servers ?? input.servers;
    if (
      !Array.isArray(servers) ||
      !object(servers[0]) ||
      typeof servers[0].url !== "string" ||
      !servers[0].url.startsWith("https://")
    )
      continue;
    const base = serverBase(servers, apiAddress(parent.url)!);
    if (!base) continue;
    const row = operation(provider, base, path, entry, entry.get, input, security.credentialNames);
    if (row) found.push(row);
  }
  const score = (row: Operation) =>
    terms.filter((term) =>
      `${row.title} ${row.url.split("/").slice(3).join("/")}`.toLowerCase().includes(term),
    ).length;
  return found.sort((a, b) => score(b) - score(a) || a.parameters.length - b.parameters.length);
}

export async function findApis(search: string, selected?: DirectoryEntry, deps: GithubDeps = {}) {
  if (!words(search).length) throw new Error("서비스의 영문 이름을 입력하세요. 예: Spotify");
  let parent = selected;
  for (let step = 0; step < 3; step++) {
    let url = `${directory}/providers.json`;
    if (parent) {
      if (!domain(parent.provider)) break;
      if (parent.kind === "provider") url = `${directory}/${parent.provider}.json`;
      else if (parent.kind === "spec" && specUrl(parent.provider, parent.url)) url = parent.url;
      else break;
    }
    const input: unknown = await readJson(url, { accept: "application/json" }, deps);
    if (deps.signal?.aborted) throw new Error("검색 취소");
    const rows = entries(input, search, parent);
    if (!rows.length)
      throw new Error(
        parent
          ? "이 서비스에서 지원하는 HTTPS GET 주소를 찾지 못했어요. 다른 서비스나 직접 입력을 이용하세요."
          : "일치하는 서비스가 없어요. 영문 서비스 이름을 확인하세요.",
      );
    if (rows.length !== 1 || rows[0]?.kind === "operation") return rows;
    parent = rows[0];
  }
  throw new Error("공개 API 명세를 확인할 수 없어요.");
}
