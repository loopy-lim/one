import { expect, test } from "bun:test";
import {
  apiSearchQuery,
  findApis,
  operationUrl,
  metricProposal,
  publicMetrics,
  suggestedMetric,
  type DirectoryEntry,
} from "../src/apiDirectory";
import { extractReading, parsePlan } from "../src/api";

const origin = "https://api.apis.guru/v2";
const spec = `${origin}/specs/solar.example/2.0/openapi.json`;
const base = "https://api.solar.example/v1";

test("directory resolution reads only public metadata, ranks GET operations and limits parameters", async () => {
  const urls: string[] = [];
  const entries = await findApis("Solar output 개인적인 검색어", undefined, {
    fetch: async (url, init) => {
      urls.push(url);
      expect(init?.headers).toEqual({ accept: "application/json" });
      expect(init?.credentials).toBe("omit");
      expect(init?.redirect).toBe("error");
      if (url.endsWith("providers.json"))
        return Response.json({
          data: ["othersolar.example", "solar.example", "solar.local", "solar.example/path"],
        });
      if (url.endsWith("solar.example.json"))
        return Response.json({
          apis: {
            invalid: { swaggerUrl: "https://other.example/project/openapi.json" },
            traversal: { swaggerUrl: `${origin}/specs/solar.example/../private/openapi.json` },
            bad: { swaggerUrl: `${origin}/specs/fake.example/1/openapi.json` },
            valid: { swaggerUrl: spec, info: { title: "Solar" } },
          },
        });
      return Response.json({
        openapi: "3.1.0",
        servers: [{ url: base }],
        components: { parameters: { period: { in: "query", required: true, name: "period" } } },
        paths: {
          "/unknown": { get: { parameters: [{ $ref: "https://other.example/param" }] } },
          "/unsupported": {
            get: { parameters: [{ in: "header", required: true, name: "value" }] },
          },
          "/about": { get: {} },
          "/sites/{id}": {
            get: {
              summary: "Site output",
              parameters: [{ $ref: "#/components/parameters/period" }],
            },
          },
          "/delete": { delete: {} },
          "/other": { get: { servers: [{ url: "https://solar.example.fake.com" }] } },
          "/bad": { get: { servers: [{ url: "https://notsolar.example" }] } },
          "/missing": { get: { servers: [] } },
          "/secret/{key}": { get: {} },
          "/stats": {
            get: { parameters: [{ name: "access_token", in: "query", required: true }] },
          },
          "/internal": { get: { servers: [{ url: "http://api.solar.example" }] } },
        },
      });
    },
  });
  expect(urls).toEqual([origin + "/providers.json", origin + "/solar.example.json", spec]);
  expect(entries).toHaveLength(2);
  const first = entries[0]!;
  if (first.kind !== "operation") throw Error("missing operation");
  expect(operationUrl(first, { id: "123", period: "day" })).toBe(base + "/sites/123?period=day");
  for (const id of ["", "..", "a/b", "?secret=abc", "1&x=2", "#", "%2F"])
    expect(operationUrl(first, { id, period: "day" })).toBeUndefined();
  expect(operationUrl(first, { id: "123" })).toBeUndefined();
});

test("query authentication cannot become a plaintext URL field, including local references and overrides", async () => {
  const auth = [{ weather: [] }];
  const parameters = [{ $ref: "#/components/parameters/app" }];
  const rows = await findApis(
    "solar",
    { kind: "spec", provider: "solar.example", title: "", url: spec },
    {
      fetch: async () =>
        Response.json({
          openapi: "3.0.3",
          servers: [{ url: base }],
          security: auth,
          "x-query": { type: "apiKey", in: "query", name: "project_code" },
          "x-header": { type: "apiKey", in: "header", name: "X-API-Key" },
          components: {
            securitySchemes: {
              weather: { type: "apiKey", in: "query", name: "appid" },
              external: { $ref: "https://other.example/key" },
              header: { $ref: "#/x-header" },
              indirect: { $ref: "#/x-query" },
              cyclic: { $ref: "#/components/securitySchemes/cyclic" },
            },
            parameters: { app: { in: "query", name: "appid", required: true } },
          },
          paths: {
            "/forecast": { get: { parameters } },
            "/current": { get: {} },
            "/local": { get: { security: auth, parameters } },
            "/override": { get: { security: [], parameters } },
            "/missing": { get: { security: [{ external: [] }] } },
            "/unknown": { get: { security: [{ external: [] }, { header: [] }] } },
            "/cycle": { get: { security: [{ cyclic: [] }, { header: [] }] } },
            "/alias": {
              get: {
                security: [{ indirect: [] }, { header: [] }],
                parameters: [{ name: "project_code", in: "query", required: true }],
              },
            },
            "/multi": { get: { security: [{ indirect: [] }, { header: [] }] } },
            "/public": { get: { security: [] } },
            "/header": { get: { security: [{ header: [] }] } },
          },
        }),
    },
  );
  expect(rows.map((r) => r.kind === "operation" && r.url)).toEqual([
    base + "/multi",
    base + "/public",
    base + "/header",
  ]);
});

test("query text and comma lists are encoded separately from path parameters", () => {
  const entry = {
    kind: "operation" as const,
    provider: "solar.example",
    title: "",
    url: base + "/{site}?q={q}&type={type}",
    parameters: ["site", "q", "type"],
  };
  const values = { site: "id", q: "Miles Davis", type: "album,track" };
  expect(operationUrl(entry, values)).toBe(base + "/id?q=Miles%20Davis&type=album,track");
  expect(operationUrl(entry, { ...values, q: "서울" })).toBe(
    base + "/id?q=%EC%84%9C%EC%9A%B8&type=album,track",
  );
  for (const q of [" ", "abc&key=x", "a\nb", "%26", "\ud800"])
    expect(operationUrl(entry, { ...values, q })).toBeUndefined();
  expect(operationUrl(entry, { ...values, site: "a b" })).toBeUndefined();
});

test("ambiguous providers require a choice, unsupported spec URLs and cancelled searches make no requests", async () => {
  let count = 0;
  const fetch = async () => {
    count++;
    return Response.json({ data: ["solar.example", "solar.org"] });
  };
  const rows = await findApis("solar", undefined, { fetch });
  expect(rows.map((r) => r.provider)).toEqual(["solar.example", "solar.org"]);
  const wrong: DirectoryEntry = {
    kind: "spec",
    provider: "solar.org",
    title: "",
    url: "https://other.example/openapi.json",
  };
  await expect(findApis("solar", wrong, { fetch })).rejects.toThrow();
  await expect(
    findApis("solar", undefined, { signal: AbortSignal.abort(), fetch }),
  ).rejects.toThrow();
  expect(count).toBe(1);
});

test("a directory search keeps provider names and does not intercept unrelated API requests", () => {
  expect(apiSearchQuery("API 주소 찾아줘")).toBe("");
  expect(apiSearchQuery("ExchangeRate-API 주소 찾아줘")).toBe("ExchangeRate-API");
  expect(apiSearchQuery("Spotify API 검색해 줘")).toBe("Spotify");
  expect(apiSearchQuery("Spotify API를 찾아줘")).toBe("Spotify");
  expect(apiSearchQuery("Spotify API 주소도 직접 알아서 찾아줘")).toBe("Spotify");
  expect(apiSearchQuery("OpenRouter API 키 설정")).toBeUndefined();
  expect(apiSearchQuery("서비스 API 사용량")).toBeUndefined();
  expect(apiSearchQuery("Spotify API를 연결할 때 401이 나와. 원인이 뭐야?")).toBeUndefined();
  expect(apiSearchQuery("Spotify API 연결 오류 해결법")).toBeUndefined();
  expect(apiSearchQuery("Spotify API 검색해도 안 나와")).toBeUndefined();
  expect(apiSearchQuery("Spotify API 주소를 찾아서 연결해 줘!")).toBe("Spotify");
});

test("local metrics use approved declarative plans and only precise requests bypass chat", () => {
  const choices = publicMetrics("");
  for (const metric of choices) {
    const { plan } = metricProposal(metric);
    expect(parsePlan(plan)).toEqual(plan);
    expect(plan.auth).toBe("none");
    expect(plan.intervalMinutes).toBe(0);
  }
  expect(suggestedMetric("오늘 원달러 환율 알려줘")?.field).toBe("rates.KRW");
  expect(suggestedMetric("비트코인 시세 위젯 만들어줘")?.field).toBe("0.trade_price");
  expect(suggestedMetric("서울 현재 기온 보여줘")?.field).toBe("current.temperature_2m");
  expect(suggestedMetric("내일 서울 기온 알려줘")).toBeUndefined();
  expect(suggestedMetric("원달러 환율과 유로 환율 비교")).toBeUndefined();
  expect(suggestedMetric("원달러 환율 직접 기록")).toBeUndefined();
  expect(
    extractReading(metricProposal(suggestedMetric("엔화 환율")!).plan, { rates: { KRW: 9 } }),
  ).toBe(900);
});
