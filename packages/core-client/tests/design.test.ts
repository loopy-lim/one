import { describe, expect, test } from "bun:test";
import { designOf, drawDesign } from "../src/design";
import {
  CANVAS_ICON_NAMES,
  CANVAS_ICONS,
  scaleCanvasIconPath,
} from "../src/designIcons";
import type { HydratedArtifact, HydratedQueryResult } from "../src/contract";

const artifact = (canvas: unknown) =>
  ({
    artifact: {
      id: "w",
      version: 1,
      status: "proposed",
      target: "app_autofeed",
      title: "t",
      rationale: "",
      queries: [],
      alerts: [],
      view: { id: "root", component: "MetricStatCard", props: { canvas: JSON.stringify(canvas) }, dataBindings: {}, children: [] },
      autoAddPolicy: "manual",
      createdAt: "2026-12-08",
    },
    hydratedQueries: {},
  }) as unknown as HydratedArtifact;

const query = {
  currentValue: 12,
  previousValue: 8,
  deltaPct: 50,
  timeSeries: [],
  groupedSeries: [],
  dailyCounts: [],
  pairedSeries: [],
  summary: "",
  suggestedActions: [],
  knownDimensions: [],
} as unknown as HydratedQueryResult;

describe("canvas image layers", () => {
  test("every built-in icon scales into a valid path", () => {
    expect(CANVAS_ICON_NAMES).toHaveLength(31);
    for (const icon of CANVAS_ICON_NAMES) {
      expect(CANVAS_ICONS[icon]).toBeTruthy();
      const path = scaleCanvasIconPath(icon, 48, 32);
      expect(path).toMatch(/^[MLQCZ0-9.\- ]+$/);
      expect(path.startsWith("M")).toBe(true);
      expect(path).not.toContain("NaN");
    }
  });

  test("parses and preserves image layers while rejecting unknown icons", () => {
    const design = {
      background: "#101B19",
      layers: [
        { kind: "value", x: 20, y: 20, w: 120, h: 60, color: "#FFFFFF", bold: true },
        { kind: "image", x: 260, y: 20, w: 32, h: 32, color: "#7CE3A8", icon: "flame" },
      ],
    };
    const parsed = designOf(artifact(design));
    expect(parsed?.layers[1]).toMatchObject({ kind: "image", icon: "flame" });
    const rendered = drawDesign(parsed!, query);
    expect(rendered.layers[1]).toMatchObject({
      kind: "image",
      icon: "flame",
      path: CANVAS_ICONS.flame,
    });
    expect(
      designOf(
        artifact({
          ...design,
          layers: [design.layers[0], { ...design.layers[1], icon: "unknown" }],
        }),
      ),
    ).toBeUndefined();
  });
});
