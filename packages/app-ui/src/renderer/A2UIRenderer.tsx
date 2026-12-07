import type {
  A2UIChildNode,
  HydratedArtifact,
  SemanticPrimitiveId,
} from "@one/core-client/contract";
import { Card, CardContent, CardDescription } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { MetricStatCard, ProgressRing, type VisualProps } from "../primitives/metric";
import { PeriodComparisonBar, TrendAgainstBaseline } from "../primitives/series";
import { ActivityHeatmap, CorrelationScatter } from "../primitives/distribution";
import { ActionAlertBanner } from "../primitives/ActionAlertBanner";
import { resolveQuery, supportsOsWidget } from "./bindings";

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
  const Component = visuals[node.component as SemanticPrimitiveId];
  return <Component query={query} compact={osWidget} onApplyPolicy={onApplyPolicy} />;
}

export function A2UIRenderer({
  item,
  osWidget = item.artifact.target === "os_widget",
  onApplyPolicy,
}: RendererProps) {
  return (
    <View className={osWidget ? "gap-2" : "gap-4"}>
      <RenderNode
        node={item.artifact.view}
        item={item}
        osWidget={osWidget}
        onApplyPolicy={onApplyPolicy}
      />
      {item.artifact.view.children.map((child) => (
        <View key={child.id} className="gap-2 border-t border-border pt-3">
          {child.props.title && (
            <Text className="text-sm font-semibold text-foreground">{child.props.title}</Text>
          )}
          <RenderNode node={child} item={item} osWidget={osWidget} onApplyPolicy={onApplyPolicy} />
        </View>
      ))}
    </View>
  );
}
