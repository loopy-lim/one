import { apiHeaders, extractReading, parsePlan, readJson, type ApiPlan } from "./api";
import type { GithubDeps } from "./github";
import { sealForPreview } from "./security";

export type DiscoveryAuth = "none" | "bearer" | "x-api-key";
type Endpoint = { url: string; path: string };
type Reading = {
  field: string;
  reduce: ApiPlan["reduce"];
  value: number;
  options: Partial<Record<ApiPlan["reduce"], number>>;
};
export type Discovery =
  | { kind: "document"; endpoints: Endpoint[] }
  | { kind: "data"; readings: Reading[]; plan: ApiPlan; credential: string };

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function apiAddress(input: string) {
  const match = /^((?:https:\/\/)[^/?#]+)(\/.*|\?.*)?$/.exec(input.trim());
  if (!match || !match[1]) return;
  const path = match[2] || "/";
  try {
    const { baseUrl, path: checked } = parsePlan({
      baseUrl: match[1],
      path: path.startsWith("?") ? "/" + path : path,
      name: "API",
      field: "value",
      auth: "none",
    });
    return { baseUrl, path: checked };
  } catch {
    return;
  }
}

export function serverBase(servers: unknown, plan: Pick<ApiPlan, "baseUrl" | "path">) {
  if (servers === undefined || (Array.isArray(servers) && !servers.length)) return plan.baseUrl;
  if (!Array.isArray(servers) || !object(servers[0])) return;
  const server = servers[0].url;
  if (
    typeof server !== "string" ||
    !server ||
    server.length > 1280 ||
    /[?#{}\\]/.test(server) ||
    server.startsWith("//")
  )
    return;
  if (server.startsWith("https://")) return server.replace(/\/+$/, "");
  if (server.includes(":")) return;
  const parts = server.startsWith("/") ? [] : plan.path.split("?")[0]!.split("/").slice(1, -1);
  for (const part of server.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return [plan.baseUrl, ...parts].join("/");
}

function operations(document: Record<string, unknown>, plan: ApiPlan) {
  const endpoints: Endpoint[] = [];
  if (!object(document.paths)) return endpoints;
  for (const [path, entry] of Object.entries(document.paths)) {
    if (!object(entry) || !object(entry.get) || !/^\/(?!\/)/.test(path) || /[?{}]/.test(path))
      continue;
    const servers = entry.get.servers ?? entry.servers ?? document.servers;
    const base = serverBase(servers, plan);
    if (!base) continue;
    const url = base + path;
    if (apiAddress(url)) endpoints.push({ path, url });
  }
  return endpoints;
}

function fields(data: unknown, plan: ApiPlan) {
  const readings: Reading[] = [];
  let remaining = 1024;
  function visit(value: unknown, field: string, depth: number) {
    if (depth > 12 || field.length > 180 || readings.length >= 256) return;
    if (object(value)) {
      for (const [name, child] of Object.entries(value)) {
        if (remaining <= 0 || readings.length >= 256) break;
        if (
          !/^[a-zA-Z0-9_-]+$/.test(name) ||
          ["__proto__", "prototype", "constructor"].includes(name)
        )
          continue;
        visit(child, field ? `${field}.${name}` : name, depth + 1);
      }
    } else if (Array.isArray(value)) {
      if (value.length && value.length <= 10000 && !field.includes("*"))
        visit(value[0], field ? `${field}.*` : "*", depth + 1);
    } else if (field && (typeof value === "number" || typeof value === "string")) {
      if (typeof value === "string" && !Number.isFinite(Number(value))) return;
      remaining--;
      const options: Reading["options"] = {};
      const reductions: ApiPlan["reduce"][] = field.includes("*")
        ? ["sum", "avg", "min", "max"]
        : ["single"];
      for (const reduce of reductions) {
        try {
          options[reduce] = extractReading({ ...plan, field, reduce }, data);
        } catch {
          continue;
        }
      }
      const reduce = reductions.find((key) => options[key] !== undefined);
      if (reduce) readings.push({ field, reduce, value: options[reduce]!, options });
    }
  }
  visit(data, "", 0);
  return readings;
}

export async function discoverApi(
  input: string,
  auth: DiscoveryAuth,
  secret: string,
  deps: GithubDeps = {},
): Promise<Discovery> {
  const address = apiAddress(input);
  if (!address || !["none", "bearer", "x-api-key"].includes(auth))
    throw new Error("키를 제외한 공개 HTTPS 주소를 입력하세요.");
  const plan = parsePlan({ ...address, auth, name: "API", field: "value" });
  const credential = auth === "none" ? "" : await sealForPreview(plan.baseUrl, secret);
  const response: unknown = await readJson(
    plan.baseUrl + plan.path,
    await apiHeaders(plan, credential),
    deps,
  );
  if (deps.signal?.aborted) throw new Error("조회 취소");
  if (
    object(response) &&
    typeof response.openapi === "string" &&
    response.openapi.startsWith("3.")
  ) {
    const endpoints = operations(response, plan);
    if (!endpoints.length)
      throw new Error("바로 조회할 GET 경로가 없어요. 필요한 값을 채운 API 주소를 입력하세요.");
    return { kind: "document", endpoints };
  }
  const readings = fields(response, plan);
  if (!readings.length)
    throw new Error("표시할 숫자가 없어요. JSON 응답과 조회 주소를 확인하세요.");
  return { kind: "data", readings, plan, credential };
}
