import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const dir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "one-claude");
const snapshot = join(dir, "limits.json");
const secret = join(dir, "read-key");

export function quotaSnapshot(input: unknown, captured: number) {
  const limits: Record<string, { used_percentage: number; resets_at: number }> = {};
  if (input && typeof input === "object" && "rate_limits" in input) {
    const data = input.rate_limits;
    if (data && typeof data === "object") {
      for (const key of ["five_hour", "seven_day"]) {
        const item = (data as Record<string, unknown>)[key];
        if (
          !item ||
          typeof item !== "object" ||
          !("used_percentage" in item) ||
          !("resets_at" in item)
        )
          continue;
        const { used_percentage, resets_at } = item;
        if (
          typeof used_percentage !== "number" ||
          !Number.isFinite(used_percentage) ||
          used_percentage < 0 ||
          used_percentage > 100 ||
          typeof resets_at !== "number" ||
          !Number.isSafeInteger(resets_at) ||
          resets_at <= captured
        )
          continue;
        limits[key] = { used_percentage, resets_at };
      }
    }
  }
  return { captured_at: captured, rate_limits: limits };
}

export function quotaResponse(request: Request, key: string, load: () => string, now: number) {
  const headers = { "Cache-Control": "no-store" };
  const url = new URL(request.url);
  if (request.method !== "GET" || url.pathname !== "/v1/claude/quota" || url.search)
    return new Response(null, { status: 404, headers });
  const input = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${key}`);
  if (input.length !== expected.length || !timingSafeEqual(input, expected))
    return new Response(null, { status: 401, headers });
  try {
    const data = JSON.parse(load());
    if (
      Number.isSafeInteger(data.captured_at) &&
      data.captured_at <= now + 60 &&
      now - data.captured_at <= 7200
    ) {
      return Response.json(quotaSnapshot(data, data.captured_at), { headers });
    }
  } catch {
    return new Response(null, { status: 503, headers });
  }
  return new Response(null, { status: 503, headers });
}

async function main() {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const mode = process.argv[2];
  if (mode === "init") {
    const key = `oneq_${randomBytes(32).toString("base64url")}`;
    writeFileSync(secret, key, { mode: 0o600, flag: "wx" });
    console.log(key);
  } else if (mode === "capture") {
    const data = quotaSnapshot(JSON.parse(await Bun.stdin.text()), Math.floor(Date.now() / 1000));
    const temp = `${snapshot}.${process.pid}`;
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
    renameSync(temp, snapshot);
    console.log(
      Object.entries(data.rate_limits)
        .map(
          ([id, window]) => `${id === "five_hour" ? "5h" : "7d"} ${100 - window.used_percentage}%`,
        )
        .join(" · ") || "Claude Code",
    );
  } else if (mode === "serve") {
    const key = readFileSync(secret, "utf8");
    if (!/^oneq_[A-Za-z0-9_-]{43}$/.test(key)) throw new Error();
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 4193,
      development: false,
      fetch: (request) =>
        quotaResponse(
          request,
          key,
          () => readFileSync(snapshot, "utf8"),
          Math.floor(Date.now() / 1000),
        ),
    });
    console.log(`Listening on ${server.url.origin}/v1/claude/quota`);
  } else throw new Error();
}

if (import.meta.main)
  main().catch(() => {
    console.error("Claude 한도 공유 실패. init(최초 한 번), capture 또는 serve 설정을 확인하세요.");
    process.exitCode = 1;
  });
