import { describe, expect, test } from "bun:test";
import type { GrowthArtifact, HydratedArtifact, HydratedQueryResult } from "@one/core-client/contract";
import {
  boardCellClass,
  boardColumns,
  mobileGutter,
  boardSpan,
  boardSpans,
  cardTier,
  compositeColumns,
  heatmapLayout,
  primitiveLabel,
  scatterSize,
} from "../src/renderer/layout";
import { measurement, changeLabel, rationaleLabel } from "@one/core-client/metricDisplay";
import { compileExample } from "../src/surfaces/compileExample";

test("measurements keep currency precision and localize units and aggregation", () => {
  expect(measurement(3.4, "USD")).toBe("3.40 USD");
  expect(measurement(10000, "steps")).toBe("10,000 걸음");
  expect(measurement(68, "%")).toBe("68%");
  expect(measurement(18, "commits")).toBe("18 커밋");
  expect(rationaleLabel("최근 7일 · latest")).toBe("최근 7일 · 최근값");
});

test("a missing comparison is different from a measured zero quota", () => {
  const reading = { unit: "%", currentValue: 20, previousValue: 0, deltaPct: 0 };
  expect(changeLabel({ ...reading, hasComparison: false })).toBe("비교 불가");
  expect(changeLabel({ ...reading, hasComparison: true })).toBe("+20%p");
  expect(changeLabel({ ...reading, unit: "USD" })).toBe("비교 불가");
});

function query(groups: number): HydratedQueryResult {
  return {
    queryId: "q1",
    metricKey: "github.commits.daily",
    unit: "건",
    currentValue: 4,
    previousValue: 2,
    deltaPct: 100,
    timeSeries: [],
    groupedSeries: Array.from({ length: groups }, (_, index) => ({
      group: `repo-${index}`,
      value: index + 1,
      isNew: index === groups - 1,
    })),
    dailyCounts: [],
    pairedSeries: [],
    summary: "커밋",
    suggestedActions: [],
    knownDimensions: [],
  };
}

function barItem(groups: number, children: GrowthArtifact["view"]["children"] = []): HydratedArtifact {
  const base = compileExample(true, new Date("2026-01-01"));
  const artifact: GrowthArtifact = {
    ...base,
    view: { ...base.view, component: "PeriodComparisonBar", children },
  };
  return { artifact, hydratedQueries: { q_custom: query(groups) }, canRollback: false };
}

describe("card tier by measured width", () => {
  test("compact stays compact and wide starts at the container threshold", () => {
    expect(cardTier(900, true)).toBe("compact");
    expect(cardTier(0)).toBe("narrow");
    expect(cardTier(379)).toBe("narrow");
    expect(cardTier(380)).toBe("wide");
  });
});

describe("board span", () => {
  test("two columns start at the measured board width, not at a viewport class", () => {
    expect(boardColumns(567)).toBe(1);
    expect(boardColumns(568)).toBe(2);
    for (const width of [320, 360, 390, 412, 430, 599, 600, 720, 768, 840, 932]) {
      const available = width - 2 * mobileGutter(width) + 16;
      expect(boardColumns(available)).toBe(width < 600 ? 1 : 2);
    }
    expect(boardCellClass("half", 1)).toBe("w-full p-2");
    expect(boardCellClass("half", 2)).toBe("w-1/2 p-2");
    expect(boardCellClass("full", 2)).toBe("w-full p-2");
  });
  test("single widgets take half a row", () => {
    expect(boardSpan(barItem(3))).toBe("half");
    const stat = compileExample(true, new Date("2026-01-01"));
    expect(boardSpan({ artifact: stat, hydratedQueries: {}, canRollback: false })).toBe("half");
  });
  test("a two-metric group can share the row with a single control", () => {
    const group = barItem(2, ["water", "reading"].map((id) => ({
      id, component: "MetricStatCard", props: {}, dataBindings: {},
    })));
    group.artifact.view.id = "metric-grid";
    const first = group.artifact.queries[0]!;
    group.artifact.queries = [first, { ...first, id: "reading", metricKey: "daily.reading.minutes" }];
    expect(boardSpans([barItem(1), group])).toEqual(["half", "half"]);
  });
  test("composites and crowded comparison bars take the full row", () => {
    const child = { id: "child", component: "MetricStatCard", props: {}, dataBindings: {} };
    expect(boardSpan(barItem(2, [child]))).toBe("full");
    expect(boardSpan(barItem(4))).toBe("full");
    expect(boardSpan(barItem(6))).toBe("full");
  });
  test("a card left alone beside a full-row card or at the end stretches to the full row", () => {
    expect(boardSpans([barItem(2), barItem(4), barItem(2)])).toEqual([
      "full",
      "full",
      "full",
    ]);
    expect(boardSpans([barItem(2), barItem(2), barItem(2), barItem(4)])).toEqual([
      "half",
      "half",
      "full",
      "full",
    ]);
    expect(boardSpans([barItem(2), barItem(2)])).toEqual(["half", "half"]);
  });
});

describe("composite card columns", () => {
  test("children wrap once each column would be narrower than a card", () => {
    expect(compositeColumns(3, 622)).toBe(2);
    expect(compositeColumns(3, 910)).toBe(3);
    expect(compositeColumns(2, 393)).toBe(1);
    expect(compositeColumns(0, 910)).toBe(1);
  });
});

describe("wide-only chart geometry", () => {
  test("heatmap cells grow on wide cards and share the row with the total only when both fit", () => {
    expect(heatmapLayout("compact", 8, 320)).toEqual({ pitch: 12, sideBySide: true });
    expect(heatmapLayout("compact", 8, 240)).toEqual({ pitch: 12, sideBySide: false });
    expect(heatmapLayout("narrow", 4, 278)).toEqual({ pitch: 15, sideBySide: true });
    expect(heatmapLayout("narrow", 12, 278)).toEqual({ pitch: 15, sideBySide: false });
    expect(heatmapLayout("wide", 4, 393)).toEqual({ pitch: 22, sideBySide: true });
    expect(heatmapLayout("wide", 12, 393)).toEqual({ pitch: 17, sideBySide: true });
    expect(heatmapLayout("wide", 12, 0)).toEqual({ pitch: 15, sideBySide: false });
  });
  test("scatter follows the card width inside a readable band", () => {
    expect(scatterSize("narrow", 278)).toEqual({ width: 244, height: 132 });
    expect(scatterSize("wide", 393)).toEqual({ width: 393, height: 200 });
    expect(scatterSize("wide", 1000)).toEqual({ width: 480, height: 200 });
  });
});

describe("primitive labels", () => {
  test("engine names are shown as Korean card types and unknown ids pass through", () => {
    expect(primitiveLabel("TrendAgainstBaseline")).toBe("추이 차트");
    expect(primitiveLabel("MetricStatCard")).toBe("숫자 카드");
    expect(primitiveLabel("constructor")).toBe("constructor");
  });
});
