import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { HydratedArtifact, HydratedQueryResult } from "@one/core-client/contract";
import { signatureDesign } from "@one/core-client/design";
import {
  defaultSelectedVersion,
  describeVersionDiff,
  formatVersionDate,
  isHistoricalVersion,
} from "../src/surfaces/versionHistoryModel";
import { compileExample } from "../src/surfaces/compileExample";

function query(overrides: Partial<HydratedQueryResult> = {}): HydratedQueryResult {
  return {
    queryId: "q1",
    metricKey: "github.commits.daily",
    unit: "commits",
    currentValue: 18,
    previousValue: 12,
    deltaPct: 50,
    timeSeries: [],
    groupedSeries: [],
    dailyCounts: [],
    pairedSeries: [],
    summary: "커밋",
    suggestedActions: [],
    knownDimensions: [],
    ...overrides,
  };
}

function artifactItem(overrides: {
  id?: string;
  version?: number;
  title?: string;
  component?: string;
  rangeDays?: number;
  metricKey?: string;
  canvas?: string;
  layout?: string;
  targetValue?: number;
  childrenCount?: number;
} = {}): HydratedArtifact {
  const base = compileExample(true, new Date("2026-12-16"));
  const metricKey = overrides.metricKey ?? "github.commits.daily";
  const children = Array.from({ length: overrides.childrenCount ?? 0 }, (_, idx) => ({
    id: `child-${idx}`,
    component: "MetricStatCard",
    props: {},
    dataBindings: { primary: "$queries.q1" },
  }));
  const props: Record<string, string> = {};
  if (overrides.canvas) props.canvas = overrides.canvas;
  if (overrides.layout) props.layout = overrides.layout;

  return {
    artifact: {
      ...base,
      id: overrides.id ?? "art-2",
      version: overrides.version ?? 2,
      status: "active",
      target: "app_pinned",
      title: overrides.title ?? "커밋 현황",
      queries: [
        {
          id: "q1",
          metricKey,
          aggregation: "sum",
          rangeDays: overrides.rangeDays ?? 7,
        },
      ],
      view: {
        ...base.view,
        component: overrides.component ?? "MetricStatCard",
        props,
        dataBindings: { primary: "$queries.q1" },
        children,
      },
      createdAt: "2026-12-16",
    },
    hydratedQueries: {
      q1: query({
        metricKey,
        targetValue: overrides.targetValue,
      }),
    },
    canRollback: (overrides.version ?? 2) > 1,
  };
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

describe("version history model", () => {
  test("formats date-only strings without timezone drift and delegates timestamps", () => {
    expect(formatVersionDate("2026-12-16")).toBe("2026.12.16");
    expect(formatVersionDate("2026-12-08T05:07:00Z")).toMatch(/^12월 \d일 \d\d:\d\d$/);
  });

  test("selects newest historical version when multiple exist and detects historical vs current", () => {
    const v2 = artifactItem({ id: "art-2", version: 2 });
    const v1 = artifactItem({ id: "art-1", version: 1 });

    expect(defaultSelectedVersion([v2, v1])).toBe(v1);
    expect(defaultSelectedVersion([v1])).toBe(v1);
    expect(defaultSelectedVersion([])).toBeUndefined();

    expect(isHistoricalVersion(v2, v2)).toBe(false);
    expect(isHistoricalVersion(v2, v1)).toBe(true);
  });

  test("describes differences between current and historical widget versions", () => {
    const current = artifactItem({
      id: "art-2",
      version: 2,
      title: "이번 달 커밋",
      component: "ProgressRing",
      rangeDays: 30,
      canvas: JSON.stringify(signatureDesign(true, false)),
      targetValue: 50,
    });
    const prior = artifactItem({
      id: "art-1",
      version: 1,
      title: "커밋 현황",
      component: "MetricStatCard",
      rangeDays: 7,
    });

    const diffs = describeVersionDiff(current, prior);
    expect(diffs).toEqual([
      { label: "제목", currentValue: "이번 달 커밋", selectedValue: "커밋 현황" },
      { label: "차트 형태", currentValue: "목표 링", selectedValue: "숫자 카드" },
      { label: "조회 기간", currentValue: "최근 30일", selectedValue: "최근 7일" },
      { label: "디자인 · 배치", currentValue: "커스텀 디자인", selectedValue: "기본 카드" },
      { label: "목표값", currentValue: "50", selectedValue: "없음" },
    ]);
  });

  test("detects canvas-to-canvas design changes even when both versions use custom designs", () => {
    const dark = artifactItem({
      id: "art-2",
      version: 2,
      canvas: JSON.stringify(signatureDesign(false, false)),
    });
    const light = artifactItem({
      id: "art-1",
      version: 1,
      canvas: JSON.stringify(signatureDesign(false, true)),
    });

    expect(describeVersionDiff(dark, light)).toEqual([
      { label: "디자인 · 배치", currentValue: "v2 커스텀 디자인", selectedValue: "v1 커스텀 디자인" },
    ]);
    expect(describeVersionDiff(dark, { ...dark, artifact: { ...dark.artifact, id: "art-0", version: 1 } })).toEqual([]);
  });
});

describe("tabless navigation & non-destructive version UI invariants", () => {
  test("app-ui does not use bottom tabs, TabsList, or destructive rollbackArtifact", () => {
    const srcRoot = fileURLToPath(new URL("../src", import.meta.url));
    const files = sourceFiles(srcRoot);
    for (const path of files) {
      const content = readFileSync(path, "utf8");
      expect(content).not.toContain("rollbackArtifact");
      expect(content).not.toContain("BottomNav");
      expect(content).not.toMatch(/\bTabsList\b|\bTabsTrigger\b|\bTabsContent\b/);
    }
    const artifacts = readFileSync(join(srcRoot, "surfaces/Artifacts.tsx"), "utf8");
    expect(artifacts).toContain("버전 기록");
  });
});
