import type { AppSnapshot, CompilerState, OneEngineClient } from "./contract";

export interface CredentialVault {
  seal(scope: string, value: string): Promise<string>;
  open(scope: string, sealed: string): Promise<string>;
  getClientId?(key: string): Promise<string | null>;
  putClientId?(key: string, value: string): Promise<void>;
  getJson?(url: string, headers: Record<string, string>, form: string): Promise<string>;
}

export const OPENROUTER = "https://openrouter.ai/api/v1";
export const GITHUB_SCOPE = "https://api.github.com";
const prefix = "one:sealed:v1:";
export const unavailable = prefix + "unavailable";
export const isProtected = (value: string) => typeof value === "string" && value.startsWith(prefix);
export const apiScope = (url: string) =>
  url
    .trim()
    .replace(/\/+$/, "")
    .replace(/^https?:/i, (s) => s.toLowerCase());
let platformVault: CredentialVault | undefined;

function validateScope(scope: string) {
  if (!/^https:\/\/[^/?#@\s\\]+(?:\/[^?#\s\\]*)?$/.test(scope))
    throw new Error("API 키는 HTTPS 주소에만 사용할 수 있습니다.");
}

export function nativeJson(url: string, headers: Record<string, string>, form: string) {
  return platformVault?.getJson?.(url, headers, form);
}

export async function sealForPreview(scope: string, value: string) {
  validateScope(scope);
  if (!value.trim() || !platformVault) throw new Error("보안 저장소를 사용할 수 없습니다.");
  if (isProtected(value)) return value;
  const sealed = await platformVault.seal(scope, value.trim());
  if (!sealed || (await platformVault.open(scope, sealed)) !== value.trim())
    throw new Error("인증 암호화 실패");
  return prefix + sealed;
}

export async function bearer(scope: string, value: string) {
  validateScope(scope);
  if (!isProtected(value)) return `Bearer ${value}`;
  try {
    const secret = await platformVault?.open(scope, value.slice(prefix.length));
    if (secret) return `Bearer ${secret}`;
  } catch {}
  throw new Error(
    "저장된 인증을 사용할 수 없습니다. 기기를 잠금 해제하거나 보안에서 키를 교체하세요.",
  );
}

export function secureClient(
  raw: OneEngineClient,
  vault: CredentialVault,
  registry: ReadonlyMap<string, { scope: string }>,
): OneEngineClient {
  platformVault = vault;
  function sourceScope(source: string) {
    const connection = registry.get(source);
    if (!connection) throw new Error("인증 대상이 등록되지 않은 연결입니다.");
    return connection.scope;
  }
  async function protect(scope: string, input: string, migrating = false) {
    const value = input.trim();
    if (!value) return "";
    if (!migrating) validateScope(scope);
    if (isProtected(value)) {
      await bearer(scope, value);
      return value;
    }
    const sealed = await vault.seal(scope, value);
    if (!sealed || (await vault.open(scope, sealed)) !== value)
      throw new Error("인증 저장을 확인하지 못했습니다.");
    return prefix + sealed;
  }
  const client: OneEngineClient = {
    ...raw,
    publicClients:
      vault.getClientId && vault.putClientId
        ? {
            get: (key) => vault.getClientId!(key),
            put: (key, value) => vault.putClientId!(key, value),
          }
        : undefined,
    async initStore(input) {
      let snapshot = await raw.initStore(input);
      const { settings } = await raw.getCompilerState({});
      const pending = [
        { connection: "compiler", previous: settings.apiKey },
        ...snapshot.sourceSettings.map((s) => ({ connection: s.source, previous: s.token })),
      ];
      for (const { connection, previous } of pending) {
        if (!previous || isProtected(previous)) continue;
        try {
          const scope =
            connection === "compiler" ? apiScope(settings.baseUrl) : sourceScope(connection);
          const sealed = await protect(scope, previous, true);
          snapshot = await raw.protectCredential({ connection, previous, protected: sealed });
        } catch {
          snapshot = await raw.getSnapshot({});
        }
      }
      return snapshot;
    },
    async setCredential(input) {
      const scope = apiScope(input.scope);
      validateScope(scope);
      if (input.credential && !input.credential.trim()) throw new Error("API 키를 입력하세요.");
      const credential = await protect(scope, input.credential);
      return raw.setCredential({ scope, credential });
    },
    async updateSourceSettings(input) {
      const token = input.token.trim() ? await protect(sourceScope(input.source), input.token) : "";
      return raw.updateSourceSettings({ ...input, token });
    },
    async updateCompilerSettings(input) {
      const scope = apiScope(input.baseUrl);
      if (
        !scope.startsWith("https://") &&
        isProtected(input.apiKey) &&
        input.apiKey !== unavailable
      ) {
        const { settings } = await raw.getCompilerState({});
        if (settings.apiKey === input.apiKey && settings.baseUrl === scope)
          return raw.updateCompilerSettings(input);
      }
      const apiKey = await protect(scope, input.apiKey);
      return raw.updateCompilerSettings({ ...input, apiKey });
    },
  };
  return new Proxy(client, {
    get(target, key, receiver) {
      const method = Reflect.get(target, key, receiver);
      if (typeof method !== "function") return method;
      return async (...args: unknown[]) => {
        const result = await method(...args);
        if (result?.sourceSettings) maskSnapshot(result);
        if (result?.snapshot?.sourceSettings) maskSnapshot(result.snapshot);
        if (result?.settings && "apiKey" in result.settings) maskCompiler(result);
        return result;
      };
    },
  });
}

function maskSnapshot(snapshot: AppSnapshot) {
  for (const row of snapshot.sourceSettings) {
    if (row.token && !isProtected(row.token)) {
      row.token = unavailable;
      row.autoSync = false;
    }
  }
}

function maskCompiler(state: CompilerState) {
  const settings = state.settings;
  if (!settings.apiKey) return;
  if (!isProtected(settings.apiKey)) settings.apiKey = unavailable;
  if (settings.apiKey === unavailable || !settings.baseUrl.startsWith("https://")) {
    state.ready = false;
    state.issues = [
      ...state.issues,
      "보안 저장소를 확인하고 HTTPS 주소에 키를 다시 등록하거나 저장된 키를 제거하세요.",
    ];
  }
}
