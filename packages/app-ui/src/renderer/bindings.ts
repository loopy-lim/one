import type {
  A2UIChildNode,
  GrowthArtifact,
  HydratedArtifact,
  HydratedQueryResult,
  SemanticPrimitiveId,
} from "@one/core-client/contract";

const widgetComponents: ReadonlySet<string> = new Set<SemanticPrimitiveId>([
  "MetricStatCard",
  "ProgressRing",
  "ActivityHeatmap",
]);

export function supportsOsWidget(component: string) {
  return widgetComponents.has(component);
}

export function isWidgetPreview({ artifact }: HydratedArtifact) {
  return (
    artifact.target === "os_widget" &&
    supportsOsWidget(artifact.view.component) &&
    artifact.view.children.every((child) => supportsOsWidget(child.component))
  );
}

export function resolveQuery(
  node: A2UIChildNode,
  item: HydratedArtifact,
): HydratedQueryResult | undefined {
  const ref = node.dataBindings.primary ?? Object.values(node.dataBindings)[0];
  const boundId = ref?.match(/^\$queries\.([^.]+)(?:\.|$)/)?.[1];
  const fallbackId = item.artifact.queries[0]?.id;
  for (const id of [boundId, fallbackId]) {
    if (id && Object.hasOwn(item.hydratedQueries, id)) return item.hydratedQueries[id];
  }
  return undefined;
}

export function pinnedLink(widget: GrowthArtifact, pinned: HydratedArtifact[]) {
  const id = widget.parentArtifactId ?? widget.id;
  return pinned.some(({ artifact }) => artifact.id === id) ? id : undefined;
}
