import { useEffect, useState } from "react";
import { Button } from "../primitives/Controls";
import { Card, CardContent, toast } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import type { AppSnapshot, HydratedArtifact } from "@one/core-client/contract";
import { addStarter, starterOptions, starterRecipe } from "@one/core-client/starters";
import { A2UIRenderer } from "../renderer/A2UIRenderer";
import type { Engine } from "../useEngine";
import { localReply } from "./widgetChat";

export function ConnectedWidget({
  source,
  request,
  snapshot,
  engine,
  go,
}: {
  source: string;
  request?: string;
  snapshot: AppSnapshot;
  engine: Engine;
  go: (tab: string, id?: string) => void;
}) {
  const options = starterOptions.filter(
    (option) =>
      option.source === source || (source === "healthkit" && option.source === "health_connect"),
  );
  const [choice, setChoice] = useState<string>();
  const [preview, setPreview] = useState<{
    json: string;
    item?: HydratedArtifact;
    error?: string;
  }>();
  const fromList = options.find((option) => option.key === request);
  const reply = request && !fromList ? localReply(snapshot.sources, undefined, request) : undefined;
  const metric = reply?.recipeJson ? JSON.parse(reply.recipeJson).metric : fromList?.key;
  const option = options.find((o) => o.key === (choice ?? metric)) ?? options[0];
  const requested = option?.key === metric ? reply?.recipeJson : undefined;
  const question = !choice && reply?.question;
  const json =
    option && !question ? (requested ?? JSON.stringify(starterRecipe(option))) : undefined;
  const existing = snapshot.pinned.find(
    ({ artifact }) =>
      artifact.status === "active" &&
      artifact.queries.length === 1 &&
      artifact.queries[0]?.metricKey === option?.key,
  );
  const item =
    !requested && existing ? existing : preview?.json === json ? preview?.item : undefined;
  const { client } = engine;

  useEffect(() => {
    if (!json || (!requested && existing)) return;
    let active = true;
    void client.widgetChat({ recipeJson: json, parentId: null, apply: false }).then(
      (item) => {
        if (active) setPreview({ json, item });
      },
      (cause) => {
        if (active) setPreview({ json, error: String(cause) });
      },
    );
    return () => {
      active = false;
    };
  }, [json, client, snapshot, requested, existing]);

  if (question) return <Text className="text-sm text-muted-foreground">{question}</Text>;
  if (!option || !json) return null;
  const onBoard = existing && (!requested || existing.artifact.id === item?.artifact.id);
  function add() {
    if (!item || !option || !json) return;
    if (onBoard && existing) return go("pinned", existing.artifact.id);
    void engine.run(
      async () => {
        if (!requested) return addStarter(client, snapshot, option, engine.setSnapshot);
        const saved = await client.widgetChat({ recipeJson: json, parentId: null, apply: true });
        return { next: await client.getSnapshot({}), id: saved.artifact.id };
      },
      ({ next, id }) => {
        engine.setSnapshot(next);
        go("pinned", id);
        toast.success("보드에 추가했습니다.");
      },
    );
  }
  return (
    <Card className="border-border bg-card py-4">
      <CardContent className="gap-4">
        <View className="flex-row flex-wrap gap-2">
          {options.map((o) => (
            <Button
              key={o.key}
              size="sm"
              variant={o === option ? "secondary" : "ghost"}
              aria-pressed={o === option}
              onPress={() => setChoice(o.key)}
            >
              {o.title}
            </Button>
          ))}
        </View>
        {item ? (
          <A2UIRenderer item={item} />
        ) : (
          <Text className="text-sm text-muted-foreground">
            {(preview?.json === json && preview?.error) || "미리보기 준비 중…"}
          </Text>
        )}
        <Button className="h-12 rounded-xl" disabled={engine.busy || !item} onPress={add}>
          {onBoard ? "보드에서 보기" : "보드에 추가"}
        </Button>
      </CardContent>
    </Card>
  );
}
