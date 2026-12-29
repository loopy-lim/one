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
import { signalOf } from "@one/core-client/activity";
import { metricGrid, metricPeriod, widgetLayout } from "@one/core-client/homeWidget";
import { displayDesign } from "@one/core-client/toolDesign";
import { dailyGoal, homeGoalDesign } from "@one/core-client/dailyGoal";
import { DailyGoalRing } from "../primitives/DailyGoalRing";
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
  const design = node === item.artifact.view && displayDesign(item, query);
  if (design) return <DesignCanvas query={query} design={design} />;
  const rows = node === item.artifact.view && widgetLayout(item);
  if (rows)
    return <LayoutGrid compact={osWidget} rows={rows} query={query} component={node.component} />;
  const goal = node === item.artifact.view && dailyGoal(item, query);
  if (goal) {
    return osWidget ? (
      <DesignCanvas query={query} design={homeGoalDesign(goal)} />
    ) : (
      <DailyGoalRing state={goal} query={query} />
    );
  }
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
  const signal = signalOf(item);
  const metrics = metricGrid(item);
  if (metrics) {
    const columns = width && width < 215 ? 1 : metrics.length === 3 && width >= 320 ? 3 : 2;
    return (
      <View onLayout={onLayout} className="w-full flex-row flex-wrap">
        {metrics.map((cell, index) => (
          <View
            key={item.artifact.queries[index]!.id}
            className="min-w-0 grow items-center gap-1 px-1 py-2"
            style={{ flexBasis: `${Math.floor(100 / columns)}%` }}
          >
            <Text className="text-center text-2xl font-semibold text-foreground">
              {cell.amount}
              <Text className="text-sm font-medium text-muted-foreground">
                {cell.unit === "%" ? "%" : ` ${cell.unit}`}
              </Text>
            </Text>
            <Text className="text-xs text-muted-foreground">{cell.label}</Text>
          </View>
        ))}
        <Text className="w-full pt-1 text-center text-xs text-muted-foreground">
          {metricPeriod(item.artifact.queries[0]!.rangeDays)}
        </Text>
      </View>
    );
  }
  return (
    <View onLayout={onLayout} className={osWidget ? "gap-2" : "gap-4"}>
      {signal && (
        <View className="flex-row items-center gap-2">
          <View
            className="size-3 rounded-full border border-border"
            style={{ backgroundColor: signal.matched ? signal.color : "transparent" }}
          />
          <Text
            className={
              signal.matched
                ? "flex-1 text-sm font-semibold text-foreground"
                : "flex-1 text-xs text-muted-foreground"
            }
          >{`${signal.matched ? "조건 충족" : signal.notify ? "앱 내 알림" : "강조"} · ${signal.label}`}</Text>
        </View>
      )}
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
