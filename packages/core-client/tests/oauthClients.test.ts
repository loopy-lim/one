import { expect, test } from "bun:test";
import { oauthTargets, parsePlan } from "../src/api";
import { desktopRedirect, mobileRedirect } from "../src/browserOAuth";
import {
  applyRegistry,
  configuredClient,
  discoverOAuth,
  resolveClientId,
  type ClientRegistration,
} from "../src/oauthClients";

const issuer = "https://id.example.org/team";
const scope = "usage.read offline_access";
const baseUrl = "https://api.example.org/v2";
const source = parsePlan({
  baseUrl,
  auth: "oauth",
  path: "/usage",
  name: "Usage",
  field: "count",
  oauth: { issuer, scope },
});
const plan = parsePlan({
  ...source,
  oauth: {
    issuer,
    scope,
    authorizationOrigin: "https://id.example.org",
    authorizationPath: "/team/authorize",
    tokenOrigin: "https://token.example.org",
    tokenPath: "/team/token",
  },
});
const targets = oauthTargets(plan);
const registry: ClientRegistration[] = [
  {
    baseUrl,
    issuer,
    authorizationEndpoint: targets.startUrl,
    tokenEndpoint: targets.tokenUrl,
    redirectUri: mobileRedirect,
    scopes: ["usage.read", "offline_access"],
    clientId: "pre-registered-public",
  },
];
const options = { redirectUri: mobileRedirect, confirmedTargets: targets };
const metadata = {
  issuer,
  authorization_endpoint: targets.startUrl,
  token_endpoint: targets.tokenUrl,
  registration_endpoint: issuer + "/register",
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["none"],
  code_challenge_methods_supported: ["S256"],
  response_types_supported: ["code"],
};
const memory = () => {
  const ids = new Map<string, string>();
  return {
    ids,
    get: async (key: string) => ids.get(key) ?? null,
    put: async (key: string, id: string) => {
      ids.set(key, id);
    },
  };
};

test("a data-only OAuth registry resolves an unknown API offline with exact redirect, targets and allowed scopes", async () => {
  let calls = 0;
  const config = {
    ...options,
    registry,
    fetch: async () => {
      calls++;
      return Response.error();
    },
  };
  const resolved = applyRegistry(source, config);
  expect(await discoverOAuth(source, config)).toEqual(resolved);
  expect(oauthTargets(resolved)).toEqual(targets);
  expect(await resolveClientId(resolved, config)).toBe("pre-registered-public");
  expect(
    configuredClient({ ...plan, oauth: { ...plan.oauth!, scope: "usage.read" } }, config),
  ).toBe("pre-registered-public");
  expect(
    configuredClient({ ...plan, oauth: { ...plan.oauth!, scope: "admin" } }, config),
  ).toBeUndefined();
  expect(
    configuredClient({ ...plan, baseUrl: "https://other.example.org" }, config),
  ).toBeUndefined();
  expect(
    configuredClient({ ...plan, oauth: { ...plan.oauth!, tokenPath: "/other" } }, config),
  ).toBeUndefined();
  expect(configuredClient(plan, { ...config, redirectUri: desktopRedirect })).toBeUndefined();
  await expect(resolveClientId(plan, { ...config, confirmedTargets: undefined })).rejects.toThrow(
    "주소",
  );
  expect(calls).toBe(0);
});

test("tenant discovery only reads metadata; dynamic registration uses the app callback and caches only public ID", async () => {
  const cache = memory();
  const requests: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    requests.push(url);
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    if (url === "https://id.example.org/.well-known/oauth-authorization-server/team")
      return new Response("", { status: 404 });
    if (url === issuer + "/.well-known/openid-configuration") return Response.json(metadata);
    expect(url).toBe(metadata.registration_endpoint);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    const body = JSON.parse(String(init?.body));
    expect(body.redirect_uris).toEqual([mobileRedirect]);
    expect(body.scope).toBe(scope);
    expect(body.token_endpoint_auth_method).toBe("none");
    expect(body.grant_types).toEqual(["authorization_code", "refresh_token"]);
    expect(body.client_secret).toBeUndefined();
    return Response.json(
      {
        client_id: "auto-public",
        token_endpoint_auth_method: "none",
        registration_access_token: "private-not-saved",
        redirect_uris: [mobileRedirect],
      },
      { status: 201 },
    );
  };
  expect(applyRegistry(source, { redirectUri: mobileRedirect })).toEqual(source);
  const arrived = await discoverOAuth(source, { fetch, redirectUri: mobileRedirect });
  expect(requests).toHaveLength(2);
  expect(await resolveClientId(arrived, { ...options, fetch, cache })).toBe("auto-public");
  expect(requests).toHaveLength(5);
  expect([...cache.ids.values()]).toEqual(["auto-public"]);
  expect(await resolveClientId(arrived, { ...options, fetch, cache })).toBe("auto-public");
  expect(requests).toHaveLength(5);
  expect(await resolveClientId(arrived, { ...options, fetch, cache, registry })).toBe(
    "pre-registered-public",
  );
  expect(requests).toHaveLength(5);
});

test("device clients use the device grant and never register a browser callback", async () => {
  const source = parsePlan({
    ...plan,
    oauth: {
      deviceOrigin: "https://id.example.org",
      devicePath: "/device",
      tokenPath: "/token",
      scope: "read",
    },
  });
  const targets = oauthTargets(source);
  const fetch = async (url: string, init?: RequestInit) => {
    if (init?.method === "GET")
      return Response.json({
        issuer: "https://id.example.org",
        grant_types_supported: ["urn:ietf:params:oauth:grant-type:device_code"],
        token_endpoint_auth_methods_supported: ["none"],
        device_authorization_endpoint: targets.startUrl,
        token_endpoint: targets.tokenUrl,
        registration_endpoint: "https://id.example.org/register",
      });
    const body = JSON.parse(String(init?.body));
    expect(body.redirect_uris).toBeUndefined();
    expect(body.grant_types).toEqual(["urn:ietf:params:oauth:grant-type:device_code"]);
    return Response.json({
      client_id: "device-id",
      token_endpoint_auth_method: "none",
      grant_types: body.grant_types,
    });
  };
  const issuerOnly = parsePlan({
    ...source,
    oauth: { issuer: "https://id.example.org", scope: "read" },
  });
  const resolved = await discoverOAuth(issuerOnly, { fetch });
  expect(oauthTargets(resolved)).toEqual(targets);
  const registry = [
    {
      issuer: "https://id.example.org",
      baseUrl,
      deviceEndpoint: targets.startUrl,
      tokenEndpoint: targets.tokenUrl,
      clientId: "device-registry",
      scopes: ["read"],
    },
  ];
  expect(configuredClient(await discoverOAuth(issuerOnly, { registry }), { registry })).toBe(
    "device-registry",
  );
  expect(await resolveClientId(source, { ...options, fetch, confirmedTargets: targets })).toBe(
    "device-id",
  );
});

test("untrusted proposals, substituted metadata, insecure endpoints and cancelled discovery never lead to registration", async () => {
  for (const override of [
    { issuer: "https://other.example.org" },
    { deviceOrigin: "https://evil.example.org" },
    { registration_endpoint: "https://evil.example.org/register" },
    { clientId: "fake" },
    { client_secret: "secret" },
    { redirectUri: "https://evil.example.org" },
  ])
    expect(() => parsePlan({ ...plan, oauth: { ...plan.oauth, ...override } })).toThrow();
  let posts = 0;
  for (const override of [
    { issuer: "https://other.example.org" },
    { registration_endpoint: "https://id.example.org.other.org/register" },
    { registration_endpoint: "http://id.example.org/register" },
    { registration_endpoint: issuer + "/../other" },
    { token_endpoint: issuer + "/other" },
    { authorization_endpoint: issuer + "/bad" },
    { token_endpoint_auth_methods_supported: ["client_secret_basic"] },
    { code_challenge_methods_supported: ["plain"] },
    { registration_endpoint: undefined },
    { response_types_supported: undefined },
    { code_challenge_methods_supported: undefined },
    { token_endpoint_auth_methods_supported: undefined },
  ]) {
    await expect(
      resolveClientId(plan, {
        ...options,
        fetch: async (_, init) => {
          if (init?.method === "POST") posts++;
          return Response.json({ ...metadata, ...override });
        },
      }),
    ).rejects.toThrow();
  }
  const controller = new AbortController();
  await expect(
    resolveClientId(plan, {
      ...options,
      signal: controller.signal,
      fetch: async (_, init) => {
        if (init?.method === "POST") posts++;
        controller.abort();
        return Response.json(metadata);
      },
    }),
  ).rejects.toThrow();
  expect(posts).toBe(0);
});

test("unexpected secret, callback or permissions cannot become a cached public registration", async () => {
  const cache = memory();
  for (const override of [
    { client_secret: "sensitive" },
    { redirect_uris: ["https://untrusted.example.org"] },
    { scope: "usage.read write" },
    { token_endpoint_auth_method: "client_secret_basic" },
    { client_id: "id&invalid" },
  ]) {
    await expect(
      resolveClientId(plan, {
        ...options,
        cache,
        fetch: async (_, init) =>
          Response.json(
            init?.method === "GET"
              ? metadata
              : { client_id: "public-id", token_endpoint_auth_method: "none", ...override },
          ),
      }),
    ).rejects.toThrow();
  }
  expect(cache.ids.size).toBe(0);
});
