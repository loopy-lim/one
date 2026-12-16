import { useCallback, useState } from "react";
import type {
  A2UIChildNode,
  HydratedArtifact,
  SemanticPrimitiveId,
} from "@one/core-client/contract";
import { Card, CardContent, CardDescription, cn } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { MetricStatCard, ProgressRing, type VisualProps } from "../primitives/metric";
import { PeriodComparisonBar, TrendAgainstBaseline } from "../primitives/series";
import { ActivityHeatmap, CorrelationScatter } from "../primitives/distribution";
import { ActionAlertBanner } from "../primitives/ActionAlertBanner";
import { widgetLayout } from "@one/core-client/homeWidget";
import { designOf } from "@one/core-client/design";
import { DesignCanvas } from "./DesignCanvas";
import { LayoutGrid } from "./LayoutGrid";
import { resolveQuery, supportsOsWidget } from "./bindings";
import { cardTier, compositeColumns, type CardTier } from "./layout";

const visuals = {
  MetricStatCard,
  ProgressRing,
  PeriodComparisonBar,
  TrendAgainstBaseline,
  ActivityHeatmap,
  CorrelationScatter,
  ActionAlertBanner,
} satisfies Record<SemanticPrimitiveId, (props: VisualProps) => React.ReactNode>;

export interface RendererProps {
  item: HydratedArtifact;
  osWidget?: boolean;
  onApplyPolicy?: VisualProps["onApplyPolicy"];
}

function useMeasuredWidth() {
  const [width, setWidth] = useState(0);
  const onLayout = useCallback((layout: { width: number }) => {
    const next = Math.round(layout.width);
    setWidth((prev) => (prev === next ? prev : next));
  }, []);
  return { width, onLayout };
}

function MeasuredVisual({
  compact,
  render,
}: {
  compact?: boolean;
  render: (tier: CardTier, width: number) => React.ReactNode;
}) {
  const { width, onLayout } = useMeasuredWidth();
  return (
    <View onLayout={onLayout} className="w-full">
      {render(cardTier(width, compact), width)}
    </View>
  );
}

function RenderNode({
  node,
  item,
  osWidget,
  onApplyPolicy,
}: RendererProps & { node: A2UIChildNode }) {
  const query = resolveQuery(node, item);
  if (!Object.hasOwn(visuals, node.component) || (osWidget && !supportsOsWidget(node.component))) {
    return (
      <Card className="py-3">
        <CardContent>
          <CardDescription>{`지원하지 않는 구성 요소: ${node.component}`}</CardDescription>
        </CardContent>
      </Card>
    );
  }
  if (!query)
    return <Text className="text-sm text-muted-foreground">연결된 조회 결과가 없습니다.</Text>;
  const design = node === item.artifact.view && designOf(item);
  if (design) return <DesignCanvas query={query} design={design} />;
  const rows = node === item.artifact.view && widgetLayout(item);
  if (rows)
    return <LayoutGrid compact={osWidget} rows={rows} query={query} component={node.component} />;
  const Component = visuals[node.component as SemanticPrimitiveId];
  return (
    <MeasuredVisual
      compact={osWidget}
      render={(tier, width) => (
        <Component query={query} tier={tier} width={width} onApplyPolicy={onApplyPolicy} />
      )}
    />
  );
}

export function A2UIRenderer({
  item,
  osWidget = item.artifact.target === "os_widget",
  onApplyPolicy,
}: RendererProps) {
  const { width, onLayout } = useMeasuredWidth();
  const wide = cardTier(width, osWidget) === "wide";
  const children = item.artifact.view.children;
  const perRow = compositeColumns(children.length, width);
  return (
    <View onLayout={onLayout} className={osWidget ? "gap-2" : "gap-4"}>
      <RenderNode
        node={item.artifact.view}
        item={item}
        osWidget={osWidget}
        onApplyPolicy={onApplyPolicy}
      />
      {children.length > 0 && (
        <View className={cn(osWidget ? "gap-2" : "gap-4", wide && "flex-row flex-wrap")}>
          {children.map((child, index) => (
            <View
              key={child.id}
              className={cn(
                "gap-2",
                wide
                  ? cn(
                      "min-w-0",
                      index % perRow !== 0 && "border-l border-border pl-4",
                      index >= perRow && "border-t border-border pt-4",
                    )
                  : "border-t border-border pt-3",
              )}
              style={
                wide ? { flexBasis: `${Math.trunc(100 / perRow - 2)}%`, flexGrow: 1 } : undefined
              }
            >
              {child.props.title && (
                <Text className="text-sm font-semibold text-foreground">{child.props.title}</Text>
              )}
              <RenderNode
                node={child}
                item={item}
                osWidget={osWidget}
                onApplyPolicy={onApplyPolicy}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
