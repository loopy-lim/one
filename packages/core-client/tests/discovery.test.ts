import { expect, test } from "bun:test";
import { apiAddress, discoverApi } from "../src/discovery";
import { compilerModels } from "../src/compiler";

const url = "https://example.org/v1/summary";
test("the explorer validates the raw URL before sending and never guesses another endpoint", async () => {
  let reads = 0;
  const fetch = async () => {
    reads++;
    return Response.json({});
  };
  for (const bad of [
    "http://example.org/",
    "https://localhost/",
    "https://a.internal/",
    "https://127.0.0.1/data",
    "https://me@example.org/",
    url + "/../private",
    url + "?api_key=secret",
    url + "?access_token=secret",
    url + "#token",
  ]) {
    expect(apiAddress(bad)).toBeUndefined();
    await expect(discoverApi(bad, "none", "", { fetch })).rejects.toThrow();
  }
  expect(reads).toBe(0);
  for (const response of [
    { value: null },
    { __proto__: null, prototype: 3 },
    { items: [{ x: 2 }, {}] },
    { openapi: "3.0.0", paths: { "/write": { post: {} } } },
  ]) {
    await expect(
      discoverApi(url, "none", "", { fetch: async () => Response.json(response) }),
    ).rejects.toThrow();
  }
});

test("only declared static HTTPS GET operations are offered; external references are never followed", async () => {
  const calls: string[] = [];
  const result = await discoverApi(url, "none", "", {
    fetch: async (input, init) => {
      calls.push(input);
      expect(init?.redirect).toBe("error");
      expect(init?.credentials).toBe("omit");
      return Response.json({
        openapi: "3.1.0",
        servers: [{ url: "/data/" }],
        paths: {
          "/list": { get: {} },
          "/search": { get: { servers: [{ url: "https://search.example.com" }] } },
          "/danger": { servers: [{ url: "//invalid.example.com" }], get: {} },
          "/refs": { $ref: "https://other.example.org/schema" },
          "/unconfirmed/{item}": { get: {} },
        },
      });
    },
  });
  expect(calls).toEqual([url]);
  expect(result).toEqual({
    kind: "document",
    endpoints: [
      { url: "https://example.org/data/list", path: "/list" },
      { url: "https://search.example.com/search", path: "/search" },
    ],
  });
});

test("empty servers default to site root and relative servers resolve against the document", async () => {
  const catalog = await discoverApi(url, "none", "", {
    fetch: async () =>
      Response.json({
        openapi: "3.0.3",
        servers: [],
        paths: {
          "/a": { get: {} },
          "/b": { get: { servers: [{ url: "./v2" }] } },
          "/c": { get: { servers: [{ url: "../reports" }] } },
          "/d": { get: { servers: [{ url: "http://example.org" }] } },
        },
      }),
  });
  expect(catalog.kind === "document" && catalog.endpoints.map((row) => row.url)).toEqual([
    "https://example.org/a",
    "https://example.org/v1/v2/b",
    "https://example.org/reports/c",
  ]);
});

test("model discovery accepts unique model ids and rejects malformed responses", async () => {
  const settings = { baseUrl: "https://chat.example.org/v1", mode: "managed", apiKey: "" };
  expect(
    await compilerModels(settings, {
      fetch: async (input, init) => {
        expect(input).toBe(settings.baseUrl + "/models");
        expect(init?.headers).toMatchObject({ "x-one-client": "one-beta" });
        return Response.json({
          data: [
            null,
            {},
            { id: "" },
            { id: "a/b:v3" },
            { id: "a/b:v3" },
            { id: 3 },
            { id: "a\nb" },
            { id: "로컬 모델 1" },
            { id: "untrusted\u202eid" },
          ],
        });
      },
    }),
  ).toEqual(["a/b:v3", "로컬 모델 1"]);
  expect(
    await compilerModels(settings, { fetch: async () => Response.json({ data: { id: "fake" } }) }),
  ).toEqual([]);
});
