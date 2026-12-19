import { expect, test } from "bun:test";
import { authorizeBrowser, authorizeDevice, oauthTargets, parsePlan } from "../src/api";
import {
  browserCode,
  callbackCode,
  matchesCallback,
  mobileRedirect,
  webProof,
  type BrowserOAuth,
} from "../src/browserOAuth";

const root = "https://login.example.org";
const endpoint = root + "/authorize";
const oauth = {
  authorizationPath: "/authorize",
  authorizationOrigin: root,
  tokenOrigin: "https://token.example.net",
  tokenPath: "/token",
  scope: "reports.read offline_access",
};
const plan = parsePlan({
  baseUrl: "https://data.example.net/v1",
  name: "Daily",
  path: "/daily",
  auth: "oauth",
  field: "value",
  oauth,
});

test("browser plans reject AI-controlled callbacks, mixed grants and unapproved destinations", async () => {
  for (const overrides of [
    { redirectUri: "https://else.example.org" },
    { state: "unsafe" },
    { code_verifier: "test" },
    { devicePath: "/code" },
    { authorizationPath: "//other.org" },
    { authorizationPath: "/auth?client_id=unsafe" },
    { verificationOrigin: root },
    { authorizationOrigin: "http://login.example.org" },
    { clientSecret: "invalid" },
  ]) {
    expect(() => parsePlan({ ...plan, oauth: { ...oauth, ...overrides } })).toThrow();
  }
  const browser: BrowserOAuth = {
    redirectUri: mobileRedirect,
    prepare: webProof,
    open: async () => {
      throw Error("unexpected");
    },
  };
  await expect(authorizeBrowser(plan, "demo", browser)).rejects.toThrow("주소");
  await expect(
    authorizeDevice(plan, "demo", () => {}, { confirmedTargets: oauthTargets(plan) }),
  ).rejects.toThrow("OAuth");
});

test("rejects wrong state, ambiguous params, issuer changes, implicit tokens, fragments and wrong redirects", () => {
  for (const query of [
    "code=a",
    "state=abc&code=b&code=c",
    "state=abc&%73tate=abc&code=x",
    "state=other&code=x",
    "state=abc&code=x&iss=https://login.example.org.other.org",
    "state=abc&code=x#frag",
    "state=abc&code=x&access_token=t",
    "state=abc&code=%ZZ",
    "state=abc&error=access_denied&code=x",
  ]) {
    expect(() => callbackCode(mobileRedirect + "?" + query, mobileRedirect, "abc", root)).toThrow();
  }
  expect(matchesCallback(mobileRedirect + "?state=stale&code=123", mobileRedirect, "abc")).toBe(
    false,
  );
  expect(matchesCallback(mobileRedirect + "?state=abc&code=123", mobileRedirect, "abc")).toBe(true);
  expect(() =>
    callbackCode(mobileRedirect + "/extra?state=abc&code=123", mobileRedirect, "abc", root),
  ).toThrow();
  expect(
    callbackCode(
      mobileRedirect + "?state=abc&code=x%2By%3D&iss=" + encodeURIComponent(root),
      mobileRedirect,
      "abc",
      root,
    ),
  ).toBe("x+y=");
});

test("cancellation and stale callbacks cannot exchange codes or reuse an attempt", async () => {
  const abort = new AbortController();
  let stale = "",
    exchanges = 0;
  const browser: BrowserOAuth = {
    redirectUri: mobileRedirect,
    prepare: webProof,
    open: async (address) => {
      const state = new URL(address).searchParams.get("state");
      if (!stale) {
        stale = mobileRedirect + "?state=" + state + "&code=ignored";
        abort.abort();
      } else expect(stale).not.toContain(state!);
      return stale;
    },
  };
  const deps = {
    confirmedTargets: oauthTargets(plan),
    fetch: async () => {
      exchanges++;
      return Response.error();
    },
  };
  await expect(
    authorizeBrowser(plan, "demo", browser, { ...deps, signal: abort.signal }),
  ).rejects.toThrow();
  await expect(authorizeBrowser(plan, "demo", browser, deps)).rejects.toThrow();
  expect(exchanges).toBe(0);
  const proof = await webProof();
  await expect(
    browserCode(
      { ...browser, prepare: async () => ({ ...proof, state: proof.verifier }) },
      endpoint,
      "demo",
      "read",
    ),
  ).rejects.toThrow();
});
