export interface Proof {
  state: string;
  verifier: string;
  challenge: string;
}

export interface BrowserOAuth {
  redirectUri: string;
  prepare(): Promise<Proof>;
  open(url: string, signal: AbortSignal, state: string): Promise<string>;
}

export const mobileRedirect = "kr.ll3.one://oauth/callback";
export const desktopRedirect = "http://127.0.0.1:48673/one/oauth";

const encode = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export async function webProof(): Promise<Proof> {
  const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
  const state = random();
  const verifier = random();
  const challenge = encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  return { state, verifier, challenge };
}

const rejected = () => new Error("로그인 응답을 확인할 수 없습니다. 다시 시도하세요.");
function callbackParams(callback: string, redirect: string) {
  if (
    typeof callback !== "string" ||
    callback.length > 16384 ||
    !callback.startsWith(redirect + "?") ||
    callback.includes("#")
  )
    throw rejected();
  const params = new Map<string, string>();
  const decode = (value: string) => decodeURIComponent(value.replace(/\+/g, " "));
  try {
    for (const pair of callback.slice(redirect.length + 1).split("&")) {
      const split = pair.indexOf("=");
      if (split < 1) throw rejected();
      const key = decode(pair.slice(0, split));
      if (params.has(key)) throw rejected();
      params.set(key, decode(pair.slice(split + 1)));
    }
  } catch {
    throw rejected();
  }
  return params;
}
export function matchesCallback(callback: string, redirect: string, state: string) {
  try {
    return callbackParams(callback, redirect).get("state") === state;
  } catch {
    return false;
  }
}
export function callbackCode(
  callback: string,
  redirect: string,
  state: string,
  authorizationOrigin: string,
) {
  const params = callbackParams(callback, redirect);
  const issuer = params.get("iss");
  if (
    params.get("state") !== state ||
    (issuer !== undefined &&
      issuer !== authorizationOrigin &&
      !issuer.startsWith(authorizationOrigin + "/"))
  )
    throw rejected();
  if (params.has("error")) throw new Error("로그인을 취소했거나 서비스가 승인을 거절했습니다.");
  const code = params.get("code");
  if (
    !code ||
    !/^[!-~]{1,8192}$/.test(code) ||
    params.has("access_token") ||
    params.has("id_token")
  )
    throw rejected();
  return code;
}

let active = false;
export async function browserCode(
  browser: BrowserOAuth,
  endpoint: string,
  clientId: string,
  scope: string,
  signal?: AbortSignal,
) {
  if (active) throw new Error("이미 진행 중인 브라우저 로그인이 있습니다.");
  active = true;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const expires = Date.now() + 300000;
  const timer = setTimeout(abort, 300000);
  signal?.addEventListener("abort", abort);
  try {
    const { state, verifier, challenge } = await browser.prepare();
    if (
      signal?.aborted ||
      controller.signal.aborted ||
      ![state, verifier, challenge].every((s) => /^[A-Za-z0-9_-]{43}$/.test(s)) ||
      new Set([state, verifier, challenge]).size !== 3
    )
      throw rejected();
    const fields = {
      response_type: "code",
      client_id: clientId,
      redirect_uri: browser.redirectUri,
      scope,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    };
    const address =
      endpoint +
      "?" +
      Object.entries(fields)
        .map(([key, value]) => key + "=" + encodeURIComponent(value))
        .join("&");
    const callback = await browser.open(address, controller.signal, state).catch(() => {
      throw new Error("브라우저 로그인이 취소되었거나 만료되었습니다.");
    });
    if (controller.signal.aborted || Date.now() >= expires) throw rejected();
    const code = callbackCode(
      callback,
      browser.redirectUri,
      state,
      endpoint.split("/").slice(0, 3).join("/"),
    );
    return {
      code,
      code_verifier: verifier,
      redirect_uri: browser.redirectUri,
      client_id: clientId,
      grant_type: "authorization_code",
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    active = false;
  }
}
