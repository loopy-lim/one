import { Alert, AlertDescription, AlertTitle, Badge, Button } from "@unikit-bridge/ui";
import { View } from "@unikit-bridge/ui/primitives";
import type { VisualProps } from "./metric";

export function ActionAlertBanner({ query, onApplyPolicy }: VisualProps) {
  return (
    <View className="gap-3">
      <Alert className="border-border border-l-2 border-l-destructive bg-card">
        <AlertTitle>평소 범위를 벗어난 기록</AlertTitle>
        <AlertDescription>{query.summary}</AlertDescription>
      </Alert>
      {query.zScore != null && (
        <View className="flex-row">
          <Badge variant="outline">{`Z-score ${query.zScore.toFixed(2)}`}</Badge>
        </View>
      )}
      <View className="flex-row flex-wrap gap-2">
        {query.suggestedActions.map((action) => (
          <Button
            key={action.id}
            size="sm"
            variant="outline"
            disabled={!onApplyPolicy}
            onPress={() => onApplyPolicy?.(action, query)}
          >
            {action.label}
          </Button>
        ))}
      </View>
    </View>
  );
}
