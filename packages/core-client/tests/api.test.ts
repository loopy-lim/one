import { expect, test } from "bun:test";
import {
  authorizeDevice,
  oauthTargets,
  parsePlan,
  extractReading,
  queryApi,
  packInputs,
} from "../src/api";

const plan = parsePlan({
  name: "Visitors",
  baseUrl: "https://data.example.org/v2.1",
  path: "/reports?author=one&keyword=test",
  auth: "none",
  field: "daily.*.visitors",
  reduce: "avg",
  scale: 2,
  offset: -1,
});

test("API plans accept numeric maps and reject missing, ambiguous or non-finite readings", () => {
  expect(extractReading(plan, { daily: { one: { visitors: "2e1" }, two: { visitors: 4 } } })).toBe(
    23,
  );
  for (const daily of [
    [],
    [{ visitors: null }],
    [{}],
    [{ visitors: true }],
    [{ visitors: "4 seats" }],
    [{ visitors: Infinity }],
  ])
    expect(() => extractReading(plan, { daily })).toThrow();
  expect(() =>
    extractReading({ ...plan, reduce: "single" }, { daily: [{ visitors: 1 }, { visitors: 2 }] }),
  ).toThrow();
});

test("invalid API targets and unsupported headers never reach the transport", async () => {
  let calls = 0;
  const fetch = async () => {
    calls++;
    return Response.json({});
  };
  for (const override of [
    ...[
      "http://example.com",
      "https://localhost",
      "https://192.168.0.1",
      "https://[::1]",
      "https://user@host.org",
      "https://evil.test/..",
      "https://test.local",
    ].map((baseUrl) => ({ baseUrl })),
    ...[
      "//example.org",
      "/../other",
      "/a/%2e%2e/b",
      "/key?api_key=test",
      "/key?%61uth=test",
      "/a?token=1",
      "/key#fragment",
    ].map((path) => ({ path })),
    { headers: { authorization: "test" } },
    { headers: { "x-version": "a\nb" } },
    { field: "a.__proto__" },
    { auth: "bearer" as const },
    { intervalMinutes: 1 },
    { script: "run" },
  ])
    await expect(queryApi({ ...plan, ...override }, "", { fetch })).rejects.toThrow();
  expect(calls).toBe(0);
});

test("page numbers preserve global averages and cursors cannot redirect requests", async () => {
  const paged = { ...plan, pagination: { param: "page", start: 1, next: "more", maxPages: 2 } };
  const urls: string[] = [];
  const value = await queryApi(paged, "", {
    fetch: async (url) => {
      urls.push(url);
      return Response.json(
        url.endsWith("page=1")
          ? { daily: [{ visitors: 1 }, { visitors: 2 }], more: true }
          : { daily: [{ visitors: 9 }], more: false },
      );
    },
  });
  expect(value).toBe(7);
  expect(urls).toEqual([1, 2].map((n) => plan.baseUrl + plan.path + "&page=" + n));
  const cursor = { ...plan, pagination: { param: "cursor", next: "meta.next", maxPages: 3 } };
  const next = "https://another.example.com/path?a=b&c=1";
  let calls = 0;
  await expect(
    queryApi(cursor, "", {
      fetch: async (url) => {
        if (++calls > 1)
          expect(url).toBe(plan.baseUrl + plan.path + "&cursor=" + encodeURIComponent(next));
        return Response.json({ daily: [{ visitors: 1 }], meta: { next } });
      },
    }),
  ).rejects.toThrow("반복");
  expect(calls).toBe(2);
  for (const last of [{ meta: null }, {}]) {
    let page = 0;
    expect(
      await queryApi(cursor, "", {
        fetch: async () =>
          Response.json({
            daily: [{ visitors: ++page }],
            ...(page === 1 ? { meta: { next: "two" } } : last),
          }),
      }),
    ).toBe(2);
  }
  await expect(
    queryApi(paged, "", {
      fetch: async () => Response.json({ daily: [{ visitors: 2 }], more: true }),
    }),
  ).rejects.toThrow("한도");
});

test("combinations reject nested plans, mismatched credentials and division by zero", async () => {
  const source = { ...plan, field: "amount", scale: 1, offset: 0 };
  const operation = { op: "divide", source };
  const combined = parsePlan({ ...source, combine: [operation] });
  expect(() => parsePlan({ ...source, combine: [{ op: "add", source: combined }] })).toThrow();
  expect(() => parsePlan({ ...source, combine: Array(4).fill(operation) })).toThrow();
  expect(() =>
    parsePlan({ ...source, pagination: { param: "author", next: "next", maxPages: 3 } }),
  ).toThrow();
  await expect(
    queryApi(combined, packInputs(combined, ["", ""]), {
      fetch: async () => Response.json({ amount: 0 }),
    }),
  ).rejects.toThrow("분모");
  await expect(
    queryApi(combined, '["bad",""]', {
      fetch: async () => {
        throw Error("unexpected");
      },
    }),
  ).rejects.toThrow("인증");
});

test("OAuth targets require an explicit match before requesting a code and before polling", async () => {
  const oauth = {
    deviceOrigin: "https://auth.example.net",
    devicePath: "/codes",
    tokenPath: "/token",
    scope: "report.read",
  };
  const source = parsePlan({ ...plan, auth: "oauth", oauth });
  const confirmedTargets = oauthTargets(source);
  expect(confirmedTargets.tokenUrl).toBe("https://auth.example.net/token");
  expect(confirmedTargets.verification).toBe("https://auth.example.net");
  let calls = 0;
  const fetch = async () => {
    calls++;
    return Response.json({
      verification_uri: "https://auth.example.net.other.org/activate",
      user_code: "ABCD",
      device_code: "secret",
      expires_in: 600,
    });
  };
  const show = () => {
    throw Error("unexpected challenge");
  };
  await expect(authorizeDevice(source, "public", show, { fetch })).rejects.toThrow("주소");
  await expect(
    authorizeDevice(
      { ...source, oauth: { ...oauth, tokenOrigin: "https://changed.example.org" } },
      "public",
      show,
      { fetch, confirmedTargets },
    ),
  ).rejects.toThrow("주소");
  expect(calls).toBe(0);
  await expect(
    authorizeDevice(source, "public", show, { fetch, confirmedTargets }),
  ).rejects.toThrow("OAuth");
  expect(calls).toBe(1);
  for (const key of ["tokenOrigin", "deviceOrigin", "verificationOrigin"]) {
    for (const value of [
      "http://login.example.org",
      "https://login.example.org/redirect",
      "https://example.net@host.org",
      "https://127.0.0.1",
      "https://host.local",
      "https://login.example.org?url=bad",
      "https://login.example.org:443",
      "https://login.example.org#fragment",
      "https://x-.example.org",
      null,
    ]) {
      expect(() => parsePlan({ ...source, oauth: { ...oauth, [key]: value } })).toThrow();
    }
  }
});

test("OAuth device approval rejects substituted browser hosts, cancellation and denied grants", async () => {
  const source = parsePlan({
    ...plan,
    auth: "oauth",
    oauth: { devicePath: "/device", tokenPath: "/token", scope: "report.read" },
  });
  const challenge = {
    verification_uri: "https://data.example.org/login",
    device_code: "private",
    user_code: "CODE",
    expires_in: 600,
  };
  const controller = new AbortController();
  let calls = 0;
  const fetch = async (url: string) => {
    calls++;
    return url.endsWith("/device")
      ? Response.json(challenge)
      : Response.json({ error: "access_denied" }, { status: 400 });
  };
  await expect(
    authorizeDevice(
      source,
      "public",
      () => {
        throw Error("unexpected");
      },
      {
        fetch: async () =>
          Response.json({ ...challenge, verification_uri: "https://other.example.org/login" }),
      },
    ),
  ).rejects.toThrow("OAuth");
  await expect(
    authorizeDevice(source, "public", () => controller.abort(), {
      fetch,
      signal: controller.signal,
    }),
  ).rejects.toThrow();
  expect(calls).toBe(1);
  await expect(
    authorizeDevice(source, "public", () => {}, { fetch, wait: async () => {} }),
  ).rejects.toThrow("거절");
  expect(calls).toBe(3);
});

test("requests omit browser credentials and suppress remote error details", async () => {
  for (const response of [
    new Response("remote-secret", { status: 403 }),
    new Response("remote-secret"),
    new Response("1".repeat(1048577)),
  ]) {
    await expect(
      queryApi(plan, "", {
        fetch: async (_, init) => {
          expect(init?.credentials).toBe("omit");
          expect(init?.redirect).toBe("error");
          expect(new Headers(init?.headers).has("authorization")).toBe(false);
          return response;
        },
      }),
    ).rejects.toThrow("API를 읽지 못했습니다");
  }
});
