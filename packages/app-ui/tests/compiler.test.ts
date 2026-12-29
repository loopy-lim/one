import { describe, expect, test } from "bun:test";
import type { CompilerGrowthResult } from "@one/core-client/compiler";
import type { AppSnapshot, CompilerState } from "@one/core-client/contract";
import { describeConnection, describeSyncedSource } from "../src/sourceText";
import {
  COMPILER_MODES,
  addressPlaceholder,
  compilerDraftOf,
  initialCompilerDraft,
  describeGrowth,
  describeRun,
  formatRunTime,
  modeHint,
  sameCompilerDraft,
} from "../src/compilerText";

const state: CompilerState = {
  settings: {
    mode: "local",
    baseUrl: "http://192.168.0.7:1234/v1",
    apiKey: "",
    model: "m",
    autoGrow: true,
    updatedAt: "2026-12-08T00:00:00Z",
  },
  ready: true,
  issues: [],
  lastRun: null,
  autoRunsToday: 0,
};

function localStamp(iso: string) {
  const at = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${at.getMonth() + 1}월 ${at.getDate()}일 ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

describe("compiler status text", () => {
  test("describes the last run in local time", () => {
    const iso = "2026-12-08T05:07:00Z";
    expect(formatRunTime(iso)).toBe(localStamp(iso));
    expect(formatRunTime("not a date")).toBe("not a date");
    expect(describeRun({ trigger: "auto", outcome: "accepted", detail: "커밋 추이", createdAt: iso })).toBe(
      `자동 · 등록됨 · ${localStamp(iso)} · 커밋 추이`,
    );
    expect(
      describeRun({ trigger: "manual", outcome: "failed", detail: "", createdAt: iso }),
    ).toBe(`수동 · 실패 · ${localStamp(iso)}`);
  });
  test("explains each connection mode", () => {
    expect(COMPILER_MODES.map(([mode]) => mode)).toEqual(["managed", "local", "byok"]);
    expect(new Set(COMPILER_MODES.map(([, label]) => label)).size).toBe(3);
    expect(modeHint("managed")).toContain("무료 베타");
    expect(modeHint("local")).toContain("/v1");
    expect(modeHint("byok")).toContain("API 키");
    expect(addressPlaceholder("managed")).toMatch(/^https:\/\//);
    expect(addressPlaceholder("local")).toMatch(/^http:\/\//);
    expect(addressPlaceholder("byok")).toMatch(/^https:\/\//);
    expect(modeHint("other")).toBe("");
    expect(addressPlaceholder("other")).toBe("");
  });
  test("the beta is only an unsaved suggestion on an empty local setup", () => {
    const blank = { ...state.settings, baseUrl: "", model: "", autoGrow: false };
    const initial = initialCompilerDraft(blank);
    expect(initial).toMatchObject({ mode: "managed", autoGrow: false, apiKey: "" });
    expect(sameCompilerDraft(initial, compilerDraftOf(blank))).toBe(false);
    expect(blank.mode).toBe("local");
    for (const settings of [state.settings, { ...blank, mode: "byok" }, { ...blank, baseUrl: "http://localhost" }, { ...blank, apiKey: "stored" }]) {
      expect(initialCompilerDraft(settings)).toEqual(compilerDraftOf(settings));
    }
  });

  test("detects unsaved edits field by field", () => {
    const draft = compilerDraftOf(state.settings);
    expect(draft).toEqual({
      mode: "local",
      baseUrl: "http://192.168.0.7:1234/v1",
      apiKey: "",
      model: "m",
      autoGrow: true,
    });
    expect(draft).not.toHaveProperty("updatedAt");
    expect(sameCompilerDraft(draft, compilerDraftOf(state.settings))).toBe(true);
    for (const change of [
      { mode: "byok" },
      { baseUrl: "http://10.0.0.1:11434" },
      { apiKey: "sk" },
      { model: "other" },
      { autoGrow: false },
    ])
      expect(sameCompilerDraft({ ...draft, ...change }, draft)).toBe(false);
  });
  test("turns growth results into toast copy", () => {
    const snapshot = {} as AppSnapshot;
    const accepted: CompilerGrowthResult = {
      outcome: "accepted",
      detail: "커밋 추이",
      retried: false,
      state,
      snapshot,
    };
    expect(describeGrowth(accepted)).toEqual({
      title: "새 제안이 인박스에 등록되었습니다.",
      description: "커밋 추이",
    });
    expect(describeGrowth({ ...accepted, retried: true }).title).toContain("다시");
    expect(
      describeGrowth({
        outcome: "rejected",
        detail: "x",
        errors: ["a", "b"],
        state,
        snapshot,
      }),
    ).toEqual({ title: "AI가 만든 위젯이 검증을 통과하지 못했습니다.", description: "a\nb" });
    expect(describeGrowth({ outcome: "failed", detail: "서버 없음", state })).toEqual({
      title: "AI에 위젯을 요청하지 못했습니다.",
      description: "서버 없음",
    });
  });
});

describe("source status text", () => {
  const base = { realData: true, account: "loopy-lim", token: "", repos: [], syncDays: 30, autoSync: true, updatedAt: "" };

  test("describes sample and real connections", () => {
    expect(describeConnection({ connected: false, real: false, days: 0, count: 0 })).toBe("연결 안 됨 · 0일 · 0건");
    expect(describeConnection({ connected: true, real: false, days: 7, count: 28 })).toBe("연결됨 · 7일 · 28건");
    expect(describeConnection({ connected: true, real: true, days: 30, count: 360 })).toBe(
      "실제 연결됨 · 30일 · 360건",
    );
  });

  test("describes the last sync in local time with its detail", () => {
    expect(describeSyncedSource(undefined)).toBeUndefined();
    expect(describeSyncedSource({ ...base, source: "github", lastSyncAt: null, lastSyncDetail: null })).toBeUndefined();
    expect(
      describeSyncedSource({
        ...base,
        source: "github",
        lastSyncAt: "2026-12-08T15:00:00Z",
        lastSyncDetail: "2개 저장소 · 30일 · 기록 120건",
      }),
    ).toMatch(/^마지막 동기화 12월 \d일 \d\d:\d\d · 2개 저장소 · 30일 · 기록 120건$/);
  });
});
