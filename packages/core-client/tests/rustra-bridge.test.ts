import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBunOneClient, disposeBunOneClient } from "../src/bun";

const tempDir = mkdtempSync(join(tmpdir(), "one-rustra-bridge-"));
const dbPath = join(tempDir, "one.sqlite");
const client = createBunOneClient();

afterAll(async () => {
  await disposeBunOneClient();
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Rustra Bun FFI -> Rust one-core real end-to-end lifecycle", () => {
  test("executes full 4-stage self-evolving A2UI workflow against real SQLite Rust core", async () => {
    const initial = await client.initStore({ dbPath });
    expect(initial.dbPath).toBe(dbPath);
    expect(initial.pinned.length).toBe(0);

    const afterGithub = await client.connectSource({ source: "github", seedDays: 7 });
    expect(afterGithub.autoFeed.length).toBeGreaterThanOrEqual(2);

    const repoBarProposal = afterGithub.autoFeed.find(
      (item) => item.artifact.view.component === "PeriodComparisonBar",
    );
    const statProposal = afterGithub.autoFeed.find(
      (item) => item.artifact.view.component === "MetricStatCard",
    );
    expect(repoBarProposal).toBeDefined();
    expect(statProposal).toBeDefined();

    await client.confirmArtifact({ artifactId: repoBarProposal!.artifact.id });
    const afterConfirmStat = await client.confirmArtifact({
      artifactId: statProposal!.artifact.id,
    });
    expect(afterConfirmStat.pinned.length).toBe(2);
    expect(afterConfirmStat.osWidgets.length).toBeGreaterThanOrEqual(1);

    const afterNewRepo = await client.simulateGrowthEvent({ eventKind: "new_repo" });
    const pinnedRepoBar = afterNewRepo.pinned.find(
      (item) => item.artifact.view.component === "PeriodComparisonBar",
    );
    expect(pinnedRepoBar).toBeDefined();
    const firstQuery = Object.values(pinnedRepoBar!.hydratedQueries)[0];
    expect(firstQuery?.groupedSeries.some((g) => g.group === "one-a2ui")).toBe(true);

    const afterHealth = await client.connectSource({
      source: "health_connect",
      seedDays: 14,
    });
    expect(afterHealth.sources.some((s) => s.source === "health_connect" && s.connected)).toBe(
      true,
    );

    const afterMaturity = await client.simulateGrowthEvent({
      eventKind: "advance_maturity_14d",
    });
    const patchProposal = afterMaturity.autoFeed.find(
      (item) => item.artifact.status === "patch_pending",
    );
    expect(patchProposal).toBeDefined();

    const afterMergePatch = await client.confirmArtifact({
      artifactId: patchProposal!.artifact.id,
    });
    const upgraded = afterMergePatch.pinned.find(
      (item) => item.artifact.id === patchProposal!.artifact.id,
    );
    expect(upgraded?.canRollback).toBe(true);

    const afterRollback = await client.rollbackArtifact({
      artifactId: upgraded!.artifact.id,
    });
    expect(
      afterRollback.pinned.some((item) => item.artifact.id === statProposal!.artifact.id),
    ).toBe(true);

    const afterAnomaly = await client.simulateGrowthEvent({
      eventKind: "inject_anomaly",
    });
    const alertBanner = afterAnomaly.autoFeed.find(
      (item) => item.artifact.view.component === "ActionAlertBanner",
    );
    expect(alertBanner).toBeDefined();

    const afterReport = await client.simulateGrowthEvent({
      eventKind: "compile_monthly_report",
    });
    const allowed = new Set([
      "MetricStatCard",
      "ProgressRing",
      "TrendAgainstBaseline",
      "PeriodComparisonBar",
      "ActivityHeatmap",
      "CorrelationScatter",
      "ActionAlertBanner",
    ]);
    for (const item of [...afterReport.pinned, ...afterReport.autoFeed, ...afterReport.osWidgets]) {
      expect(allowed.has(item.artifact.view.component)).toBe(true);
      for (const child of item.artifact.view.children) {
        expect(allowed.has(child.component)).toBe(true);
      }
    }

    const payload = await client.getCompilerPayload({});
    expect(payload.rawTelemetryIncluded).toBe(false);
    expect(payload.connectedMetrics.length).toBeGreaterThanOrEqual(2);

    const rejected = await client.submitCompiledArtifact({
      artifactJson: JSON.stringify({
        id: "bad-os-widget",
        version: 1,
        status: "proposed",
        target: "os_widget",
        title: "Forbidden Scatter",
        rationale: "Guardrail test",
        queries: [
          {
            id: "q1",
            metricKey: "github.commits.daily",
            aggregation: "sum",
            rangeDays: 7,
          },
        ],
        view: {
          id: "v1",
          component: "CorrelationScatter",
          props: {},
          dataBindings: { primary: "$queries.q1" },
          children: [],
        },
        alerts: [],
        autoAddPolicy: "propose_widget",
        createdAt: "2026-12-06T00:00:00Z",
      }),
    });
    expect(rejected.accepted).toBe(false);
    expect(rejected.errors.length).toBeGreaterThan(0);
  });
});
