import {
  MANAGED_AI_BASE_URL,
  MANAGED_AI_MODEL,
  type CompilerGrowthResult,
} from "@one/core-client/compiler";
import type {
  CompilerMode,
  CompilerRun,
  CompilerRunOutcome,
  CompilerRunTrigger,
  CompilerSettings,
} from "@one/core-client/contract";

export type CompilerDraft = Pick<
  CompilerSettings,
  "mode" | "baseUrl" | "apiKey" | "model" | "autoGrow"
>;

export const COMPILER_MODES: ReadonlyArray<readonly [CompilerMode, string]> = [
  ["managed", "One 베타 AI"],
  ["local", "개인 서버"],
  ["byok", "클라우드 API"],
];

const outcomeLabels: Record<CompilerRunOutcome, string> = {
  accepted: "등록됨",
  rejected: "등록 거부됨",
  failed: "실패",
};

const triggerLabels: Record<CompilerRunTrigger, string> = {
  auto: "자동",
  manual: "수동",
};

const modeHints: Record<CompilerMode, string> = {
  managed: "무료 베타 · 요청과 지표 요약을 One 서버에 보냅니다.",
  local: "직접 운영하는 AI 서버용입니다. 무료 베타와는 별개예요. 주소에 /v1 자동 추가.",
  byok: "API 키와 지표 요약을 선택한 서비스에 보냅니다.",
};

const addressPlaceholders: Record<CompilerMode, string> = {
  managed: "https://api.one.ll3.kr/v1",
  local: "http://10.0.0.2:1234",
  byok: "https://example.org",
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function formatRunTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return `${at.getMonth() + 1}월 ${at.getDate()}일 ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

export function describeRun(run: CompilerRun): string {
  const outcome = (outcomeLabels as Record<string, string>)[run.outcome] ?? run.outcome;
  const trigger = (triggerLabels as Record<string, string>)[run.trigger] ?? run.trigger;
  return `${trigger} · ${outcome} · ${formatRunTime(run.createdAt)}${run.detail ? ` · ${run.detail}` : ""}`;
}

export function modeHint(mode: string): string {
  return (modeHints as Record<string, string>)[mode] ?? "";
}

export function addressPlaceholder(mode: string): string {
  return (addressPlaceholders as Record<string, string>)[mode] ?? "";
}

export function compilerDraftOf(settings: {
  mode: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  autoGrow: boolean;
}): CompilerDraft {
  return {
    mode: settings.mode,
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    autoGrow: settings.autoGrow,
  };
}

export function betaDraft(): CompilerDraft {
  return {
    mode: "managed",
    baseUrl: MANAGED_AI_BASE_URL,
    model: MANAGED_AI_MODEL,
    apiKey: "",
    autoGrow: false,
  };
}

export function initialCompilerDraft(settings: CompilerSettings): CompilerDraft {
  return settings.mode === "local" &&
    !settings.baseUrl &&
    !settings.model &&
    !settings.apiKey &&
    !settings.autoGrow
    ? betaDraft()
    : compilerDraftOf(settings);
}

export function sameCompilerDraft(a: CompilerDraft, b: CompilerDraft): boolean {
  return (
    a.mode === b.mode &&
    a.baseUrl === b.baseUrl &&
    a.apiKey === b.apiKey &&
    a.model === b.model &&
    a.autoGrow === b.autoGrow
  );
}

export function describeGrowth(result: CompilerGrowthResult): {
  title: string;
  description?: string;
} {
  switch (result.outcome) {
    case "accepted":
      return {
        title: result.retried
          ? "제안을 다시 인박스에 올렸습니다."
          : "새 제안이 인박스에 등록되었습니다.",
        description: result.detail,
      };
    case "rejected":
      return {
        title: "AI가 만든 위젯이 검증을 통과하지 못했습니다.",
        description: result.errors.join("\n"),
      };
    default:
      return { title: "AI에 위젯을 요청하지 못했습니다.", description: result.detail };
  }
}
