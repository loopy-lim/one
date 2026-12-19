import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { HydratedArtifact, HydratedQueryResult } from "@one/core-client/contract";
import {
  isWidgetPreview,
  pinnedLink,
  resolveQuery,
  supportsOsWidget,
} from "../src/renderer/bindings";
import { resolveChartPalette } from "../src/primitives/palette";
import { compileExample } from "../src/surfaces/compileExample";

function result(queryId: string): HydratedQueryResult {
  return {
    queryId,
    metricKey: "github.commits.daily",
    unit: "건",
    currentValue: 4,
    previousValue: 2,
    deltaPct: 100,
    timeSeries: [],
    groupedSeries: [],
    dailyCounts: [],
    pairedSeries: [],
    summary: "커밋",
    suggestedActions: [],
    knownDimensions: [],
  };
}

const artifact = compileExample(true, new Date("2026-01-01"));
const primary = result("q_custom");
const other = result("q_other");
const item: HydratedArtifact = {
  artifact,
  hydratedQueries: { q_custom: primary, q_other: other },
  canRollback: false,
};

describe("hydrated bindings", () => {
  test("the primary slot wins even when a sibling was declared first", () => {
    expect(
      resolveQuery(
        {
          ...artifact.view,
          dataBindings: { another: "$queries.q_custom", primary: "$queries.q_other.currentValue" },
        },
        item,
      ),
    ).toBe(other);
  });
  test("children resolve their own binding; unbound nodes use the first declared query", () => {
    expect(
      resolveQuery({ ...artifact.view, dataBindings: { series: "$queries.q_other" } }, item),
    ).toBe(other);
    expect(resolveQuery({ ...artifact.view, dataBindings: {} }, item)).toBe(primary);
  });
  test("missing or inherited references never become query results", () => {
    expect(
      resolveQuery({ ...artifact.view, dataBindings: { primary: "$queries.constructor" } }, item),
    ).toBe(primary);
    expect(resolveQuery(artifact.view, { ...item, hydratedQueries: {} })).toBeUndefined();
  });
});

describe("external surface", () => {
  test("only metric, progress and heatmap, including child nodes", () => {
    expect(["MetricStatCard", "ProgressRing", "ActivityHeatmap"].every(supportsOsWidget)).toBe(
      true,
    );
    for (const type of [
      "TrendAgainstBaseline",
      "PeriodComparisonBar",
      "CorrelationScatter",
      "ActionAlertBanner",
      "constructor",
    ])
      expect(supportsOsWidget(type)).toBe(false);
    const widget = { ...artifact, target: "os_widget" };
    expect(isWidgetPreview(item)).toBe(false);
    expect(isWidgetPreview({ ...item, artifact: widget })).toBe(true);
    expect(
      isWidgetPreview({
        ...item,
        artifact: {
          ...widget,
          view: { ...widget.view, children: [{ ...widget.view, component: "CorrelationScatter" }] },
        },
      }),
    ).toBe(false);
  });
  test("targets a pinned parent, then the same id only when no parent is declared", () => {
    expect(pinnedLink({ ...artifact, id: "widget", parentArtifactId: artifact.id }, [item])).toBe(
      artifact.id,
    );
    expect(pinnedLink(artifact, [item])).toBe(artifact.id);
    expect(pinnedLink({ ...artifact, parentArtifactId: "archived" }, [item])).toBeUndefined();
  });
  test("guardrail lab fixtures differ in actual target and component", () => {
    const invalid = compileExample(false, new Date("2026-01-01"));
    expect(invalid.target).toBe("os_widget");
    expect(supportsOsWidget(invalid.view.component)).toBe(false);
    expect(artifact.target).toBe("app_autofeed");
    expect(artifact.view.dataBindings.primary).toBe(`$queries.${artifact.queries[0]?.id}`);
  });
});

function files(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(path, entry.name)) : [join(path, entry.name)],
  );
}

test("app-ui has one bridge-backed source for both hosts", () => {
  const sources = files(fileURLToPath(new URL("../src", import.meta.url)));
  expect(sources.some((path) => path.endsWith("OneApp.tsx"))).toBe(true);
  for (const path of sources) {
    expect(path).not.toMatch(/\.(?:native|web|ios|android)\.[cm]?[jt]sx?$/);
    const text = readFileSync(path, "utf8");
    expect(text).not.toMatch(/\bPlatform\s*\.\s*(?:select|OS)|["']react-native(?:\/[^"']*)?["']/);
    expect(text).not.toMatch(
      /<(?:div|span|button|input|svg|section|main|header|p|canvas|article)\b/,
    );
    expect(text).not.toMatch(/(?:\bdark:|className="[^"]*\[)/);
    expect(text).not.toMatch(/hsl\(\s*\d+/);
  }
});

describe("minimal monochrome signal palette", () => {
  test("derives distinct cobalt and pure monochrome 5-step single-hue heatmaps from tokens", () => {
    const cobaltLight = resolveChartPalette("light", "cobalt");
    const monoLight = resolveChartPalette("light", "monochrome");
    const cobaltDark = resolveChartPalette("dark", "cobalt");
    const monoDark = resolveChartPalette("dark", "monochrome");

    expect(cobaltLight.signal).not.toBe(monoLight.signal);
    expect(cobaltDark.signal).not.toBe(monoDark.signal);

    const parseHsl = (value: string) => {
      const m = /^hsl\(([\d.]+),\s*([\d.]+)%,\s*([\d.]+)%\)$/.exec(value);
      expect(m).not.toBeNull();
      return { h: Number(m![1]), s: Number(m![2]), l: Number(m![3]) };
    };

    const cobaltLightSteps = cobaltLight.heatmapLevels.map(parseHsl);
    const monoLightSteps = monoLight.heatmapLevels.map(parseHsl);
    const mutedLight = parseHsl(cobaltLight.muted);
    expect(new Set(cobaltLightSteps.map((step) => step.h)).size).toBe(1);
    expect(mutedLight.l - cobaltLightSteps[0]!.l).toBeGreaterThanOrEqual(12);
    expect(mutedLight.l - monoLightSteps[0]!.l).toBeGreaterThanOrEqual(12);
    expect(monoLightSteps.every((step) => step.s <= 6)).toBe(true);
    for (let i = 1; i < cobaltLightSteps.length; i += 1) {
      expect(cobaltLightSteps[i]!.l).toBeLessThan(cobaltLightSteps[i - 1]!.l);
      expect(monoLightSteps[i]!.l).toBeLessThan(monoLightSteps[i - 1]!.l);
    }

    const cobaltDarkSteps = cobaltDark.heatmapLevels.map(parseHsl);
    const monoDarkSteps = monoDark.heatmapLevels.map(parseHsl);
    const mutedDark = parseHsl(monoDark.muted);
    expect(monoDarkSteps.every((step) => step.s <= 6)).toBe(true);
    expect(monoDarkSteps[0]!.l - mutedDark.l).toBeGreaterThanOrEqual(10);
    expect(cobaltDarkSteps[0]!.l - mutedDark.l).toBeGreaterThanOrEqual(10);
    for (let i = 1; i < monoDarkSteps.length; i += 1) {
      expect(monoDarkSteps[i]!.l).toBeGreaterThan(monoDarkSteps[i - 1]!.l);
      expect(cobaltDarkSteps[i]!.l).toBeGreaterThan(cobaltDarkSteps[i - 1]!.l);
    }

    for (const mode of ["emerald", "coral", "violet", "amber"] as const) {
      const light = resolveChartPalette("light", mode);
      const dark = resolveChartPalette("dark", mode);
      expect(light.heatmapLevels).toHaveLength(5);
      expect(dark.heatmapLevels).toHaveLength(5);
      expect(new Set(light.heatmapLevels.map((step) => parseHsl(step).h)).size).toBe(1);
      expect(new Set(dark.heatmapLevels.map((step) => parseHsl(step).h)).size).toBe(1);
    }
  });
});
