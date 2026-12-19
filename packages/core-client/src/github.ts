import type { NormalizedMetricSample } from "./contract";

import { bearer, GITHUB_SCOPE } from "./security";

export const GITHUB_API = GITHUB_SCOPE;
export const GITHUB_COMMITS = "github.commits.daily";
export const GITHUB_PRS = "github.prs.merged";
export const DEFAULT_REPO_LIMIT = 6;
export const MAX_COMMIT_PAGES = 5;
export const MAX_PR_PAGES = 3;

const PER_PAGE = 100;

export type GithubFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface GithubDeps {
  fetch?: GithubFetch;
  signal?: AbortSignal;
  now?: Date;
  dayOf?: (iso: string) => string;
}

export interface GithubRepo {
  name: string;
  owner: string;
  fork: boolean;
  archived: boolean;
}

export interface GithubSyncPlan {
  owner: string;
  repos: string[];
  token?: string;
  days: number;
}

export interface GithubSyncResult {
  owner: string;
  repos: string[];
  days: number;
  samples: NormalizedMetricSample[];
  requests: number;
}

interface CommitItem {
  commit: { author?: { date?: string } | null; committer?: { date?: string } | null };
}

interface PullItem {
  merged_at?: string | null;
  updated_at?: string;
}

export class GithubApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function localDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + delta);
  return localDay(date);
}

export function windowDays(today: string, days: number): string[] {
  const start = shiftDay(today, -(Math.max(1, days) - 1));
  const list: string[] = [];
  for (let cursor = start; cursor <= today; cursor = shiftDay(cursor, 1)) list.push(cursor);
  return list;
}

export function parseRepoList(text: string): string[] {
  const repos: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const repo = raw.trim().replace(/^.*github\.com\//, "").replace(/^\/+|\/+$/g, "").split("/").pop() ?? "";
    if (repo && !repos.some((known) => known.toLowerCase() === repo.toLowerCase())) repos.push(repo);
  }
  return repos;
}

function dayResolver(deps: GithubDeps): (iso: string) => string {
  const resolve = deps.dayOf ?? ((iso) => localDay(new Date(iso)));
  return (iso) => (iso && !Number.isNaN(new Date(iso).getTime()) ? resolve(iso) : "");
}

async function githubJson<T>(
  path: string,
  token: string | undefined,
  deps: GithubDeps,
  counter: { requests: number },
  context: string,
): Promise<{ data: T; next: string | null }> {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "one-personal-dashboard",
    "x-github-api-version": "2022-11-28",
  };
  const url = new URL(path, GITHUB_API);
  if (url.origin !== GITHUB_API) throw new GithubApiError("잘못된 GitHub API 주소입니다", 0);
  if (token) headers.authorization = await bearer(GITHUB_SCOPE, token);
  const response = await fetchImpl(url.toString(), {
    method: "GET",
    redirect: "error",
    headers,
    signal: deps.signal,
  });
  counter.requests += 1;
  if (!response.ok) throw await githubFailure(response, context);
  return { data: (await response.json()) as T, next: nextLink(response.headers.get("link")) };
}

function nextLink(link: string | null): string | null {
  const match = link ? /<([^>]+)>;\s*rel="next"/.exec(link) : null;
  return match?.[1] ?? null;
}

async function githubFailure(response: Response, context: string): Promise<GithubApiError> {
  const body = (await response.text().catch(() => "")).slice(0, 160);
  if (response.status === 404) return new GithubApiError(`${context}: 저장소나 계정을 찾을 수 없습니다`, 404);
  if (response.status === 401) return new GithubApiError("GitHub 토큰이 유효하지 않습니다", 401);
  if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")
    return new GithubApiError(
      "GitHub API 요청 한도를 모두 썼습니다 · 토큰을 추가하거나 잠시 후 다시 시도하세요",
      403,
    );
  return new GithubApiError(`GitHub HTTP ${response.status}${body ? `: ${body}` : ""}`, response.status);
}

export async function listGithubRepos(
  owner: string,
  deps: GithubDeps = {},
  token?: string,
  limit = DEFAULT_REPO_LIMIT,
): Promise<GithubRepo[]> {
  const counter = { requests: 0 };
  const { data } = await githubJson<GithubApiRepo[]>(
    `/users/${encodeURIComponent(owner)}/repos?per_page=${PER_PAGE}&sort=pushed&direction=desc`,
    token,
    deps,
    counter,
    `GitHub ${owner}`,
  );
  return data
    .filter((repo) => !repo.fork && !repo.archived)
    .slice(0, limit)
    .map((repo) => ({ name: repo.name, owner: repo.owner.login, fork: repo.fork, archived: repo.archived }));
}

interface GithubApiRepo {
  name: string;
  owner: { login: string };
  fork: boolean;
  archived: boolean;
}

async function collectCounts(
  path: string,
  token: string | undefined,
  deps: GithubDeps,
  counter: { requests: number },
  context: string,
  maxPages: number,
  pick: (item: unknown) => string,
  stop: (item: unknown) => boolean,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  let page = 1;
  let url: string | null = path;
  while (url && page <= maxPages) {
    const batch: { data: unknown[]; next: string | null } = await githubJson<unknown[]>(
      url,
      token,
      deps,
      counter,
      context,
    );
    const { data, next } = batch;
    let reachedEnd = false;
    for (const item of data) {
      if (stop(item)) {
        reachedEnd = true;
        continue;
      }
      const day = pick(item);
      if (day) counts[day] = (counts[day] ?? 0) + 1;
    }
    if (reachedEnd || !next) break;
    url = next;
    page += 1;
  }
  return counts;
}

export async function collectGithubSamples(
  plan: GithubSyncPlan,
  deps: GithubDeps = {},
): Promise<GithubSyncResult> {
  const dayOf = dayResolver(deps);
  const today = localDay(deps.now ?? new Date());
  const days = windowDays(today, plan.days);
  const start = days[0];
  const since = new Date(`${start}T00:00:00`).toISOString();
  const counter = { requests: 0 };
  let owner = plan.owner.trim();
  let repoNames = plan.repos;
  if (!repoNames.length) {
    const repos = await listGithubRepos(owner, deps, plan.token);
    owner = repos[0]?.owner ?? owner;
    repoNames = repos.map((repo) => repo.name);
  }
  if (!repoNames.length) throw new GithubApiError(`GitHub ${owner}: 추적할 공개 저장소가 없습니다`, 404);

  const samples: NormalizedMetricSample[] = [];
  const active: string[] = [];
  for (const repo of repoNames) {
    const context = `GitHub ${owner}/${repo}`;
    const commits = await collectCounts(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?since=${since}&per_page=${PER_PAGE}`,
      plan.token,
      deps,
      counter,
      context,
      MAX_COMMIT_PAGES,
      (item) => {
        const entry = item as CommitItem;
        return dayOf(entry.commit.author?.date ?? entry.commit.committer?.date ?? "");
      },
      () => false,
    );
    const merged = await collectCounts(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=closed&sort=updated&direction=desc&per_page=${PER_PAGE}`,
      plan.token,
      deps,
      counter,
      context,
      MAX_PR_PAGES,
      (item) => {
        const entry = item as PullItem;
        return entry.merged_at ? dayOf(entry.merged_at) : "";
      },
      (item) => (item as PullItem).updated_at !== undefined && String((item as PullItem).updated_at) < since,
    );
    const inWindow = (day: string) => day >= start && day <= today;
    if (!Object.keys(commits).some(inWindow) && !Object.keys(merged).some(inWindow)) continue;
    active.push(repo);
    for (const day of days) {
      samples.push(
        sample(`github:commits:${owner}/${repo}:${day}`, GITHUB_COMMITS, day, commits[day] ?? 0, repo),
      );
      samples.push(
        sample(`github:prs:${owner}/${repo}:${day}`, GITHUB_PRS, day, merged[day] ?? 0, repo),
      );
    }
  }
  return { owner, repos: active, days: days.length, samples, requests: counter.requests };
}

function sample(
  id: string,
  metricKey: string,
  day: string,
  value: number,
  repo: string,
): NormalizedMetricSample {
  return {
    id,
    metricKey,
    timestamp: day,
    value,
    dimensions: { repo },
    sourceRecordId: id,
  };
}

export async function getGithubLogin(token: string, deps: GithubDeps = {}): Promise<string> {
  const { data } = await githubJson<{ login?: string }>("/user", token, deps, { requests: 0 }, "GitHub 계정");
  if (!data.login) throw new GithubApiError("GitHub 사용자명을 확인하지 못했습니다", 0);
  return data.login;
}

export const GITHUB_DEVICE_CODE_URL = "https://github.com/login/device/code";
export const GITHUB_DEVICE_TOKEN_URL = "https://github.com/login/oauth/access_token";
const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
const SLOW_DOWN_EXTRA_MS = 5_000;

export interface GithubLoginDeps {
  fetch?: GithubFetch;
  signal?: AbortSignal;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface GithubDeviceLogin {
  userCode: string;
  verificationUri: string;
  expiresAt: number;
  cancelled: boolean;
  cancel(): void;
  poll(): Promise<string>;
}

export class GithubLoginError extends Error {
  constructor(
    message: string,
    readonly reason: "expired" | "denied" | "cancelled" | "failed",
  ) {
    super(message);
  }
}

interface DeviceCodeResponse {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  expires_in?: number;
  interval?: number;
  access_token?: string;
  error?: string;
  error_description?: string;
}

async function devicePost<T>(
  url: string,
  fields: Record<string, string>,
  deps: GithubLoginDeps,
): Promise<T> {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": "one-personal-dashboard",
    },
    body: new URLSearchParams(fields).toString(),
    signal: deps.signal,
  });
  const data = (await response.json().catch(() => ({}))) as T;
  if (!response.ok) {
    const detail = (data as DeviceCodeResponse).error_description ?? `HTTP ${response.status}`;
    throw new GithubLoginError(`GitHub 로그인을 시작하지 못했습니다: ${detail}`, "failed");
  }
  return data;
}

export async function startGithubDeviceLogin(
  options: { clientId: string },
  deps: GithubLoginDeps = {},
): Promise<GithubDeviceLogin> {
  if (!options.clientId.trim()) throw new GithubLoginError("GitHub 로그인은 앱 등록(Client ID)이 필요합니다", "failed");
  const now = deps.now ?? Date.now;
  const started = await devicePost<DeviceCodeResponse>(
    GITHUB_DEVICE_CODE_URL,
    {
      client_id: options.clientId.trim(),
      scope: "",
    },
    deps,
  );
  if (!started.device_code || !started.user_code)
    throw new GithubLoginError(
      `GitHub 로그인 코드를 받지 못했습니다: ${started.error_description ?? started.error ?? "앱 등록을 확인하세요"}`,
      "failed",
    );
  let cancelled = false;
  let interval = Math.max(1, started.interval ?? 5) * 1_000;
  const expiresAt = now() + (started.expires_in ?? 900) * 1_000;
  return {
    userCode: started.user_code,
    verificationUri: started.verification_uri ?? "https://github.com/login/device",
    expiresAt,
    get cancelled() {
      return cancelled;
    },
    cancel() {
      cancelled = true;
    },
    async poll() {
      function checkActive() {
        if (cancelled || deps.signal?.aborted) throw new GithubLoginError("로그인을 취소했습니다", "cancelled");
        if (now() >= expiresAt) throw new GithubLoginError("로그인 대기 시간이 지났습니다", "expired");
      }
      checkActive();
      while (true) {
        await (deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(interval);
        checkActive();
        const answer = await devicePost<DeviceCodeResponse>(
          GITHUB_DEVICE_TOKEN_URL,
          {
            client_id: options.clientId.trim(),
            device_code: started.device_code ?? "",
            grant_type: DEVICE_GRANT,
          },
          deps,
        );
        checkActive();
        if (answer.access_token) return answer.access_token;
        if (answer.error === "authorization_pending") continue;
        if (answer.error === "slow_down") {
          interval += SLOW_DOWN_EXTRA_MS;
          continue;
        }
        if (answer.error === "expired_token") throw new GithubLoginError("로그인 대기 시간이 지났습니다", "expired");
        if (answer.error === "access_denied") throw new GithubLoginError("로그인이 거부되었습니다", "denied");
        throw new GithubLoginError(
          `GitHub 로그인에 실패했습니다: ${answer.error_description ?? answer.error ?? "알 수 없는 오류"}`,
          "failed",
        );
      }
    },
  };
}
