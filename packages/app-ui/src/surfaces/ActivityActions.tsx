import { useRef, useState } from "react";
import { Button } from "../primitives/Controls";
import { toast } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import {
  activityOf,
  activityState,
  executeActivity,
  signalOf,
  type ActivityRequest,
} from "@one/core-client/activity";
import type { HydratedArtifact } from "@one/core-client/contract";
import { A2UIRenderer } from "../renderer/A2UIRenderer";
import type { Engine } from "../useEngine";
import { ActivityControls } from "./ActivityControls";

import { toolOf } from "@one/core-client/toolDesign";

type Trial = { recipeJson: string; parentId: string };

export function ActivityActions({
  item,
  engine,
  trial,
  manage,
  open,
}: {
  manage?: () => void;
  open?: boolean;
  item: HydratedArtifact;
  engine: Engine;
  trial?: Trial;
}) {
  const [tested, setTested] = useState<HydratedArtifact>();
  const requests = useRef<[ActivityRequest, number][]>([]);
  const tail = useRef(Promise.resolve());
  const displayed = tested ?? item;
  const spec = activityOf(item);
  const state = activityState(displayed);
  const metric = item.artifact.queries[0]?.metricKey;
  if (!spec || !state || !metric) return <A2UIRenderer item={item} />;
  const shared =
    engine.snapshot?.pinned.some(
      ({ artifact }) =>
        artifact.id !== (trial?.parentId || item.artifact.id) &&
        artifact.queries[0]?.metricKey === metric,
    ) ?? false;
  function dispatch(input: ActivityRequest) {
    if (!trial) {
      const request = input.op === "undo" ? { ...input, id: state?.history[0]?.id } : input;
      return engine
        .record(() => executeActivity(engine.client, item.artifact.id, request))
        .then(Boolean);
    }
    const at = Date.now();
    const task = tail.current.then(async () => {
      const next: [ActivityRequest, number][] =
        input.op === "undo" ? requests.current.slice(0, -1) : [...requests.current, [input, at]];
      try {
        const result = next.length
          ? await engine.client.trialActivity({ ...trial, requestsJson: JSON.stringify(next) })
          : undefined;
        requests.current = next;
        setTested(result);
        return true;
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : "체험 동작을 확인해 주세요.");
        return false;
      }
    });
    tail.current = task.then(() => {});
    return task;
  }
  const tool = toolOf(item);
  const signal = tool && signalOf(displayed);
  const goal = item.hydratedQueries[item.artifact.queries[0]!.id]?.targetValue ?? undefined;
  const controls = (
    <ActivityControls
      face={tool && { tool, title: item.artifact.title, goal, manage, open }}
      spec={spec}
      state={trial ? { ...state, history: state.history.slice(0, requests.current.length) } : state}
      dispatch={dispatch}
      shared={shared}
      preview={!!trial}
    />
  );
  return (
    <View className="gap-3">
      {signal && (
        <View className="flex-row items-center gap-2">
          <View
            className="size-3 rounded-full border border-border"
            style={{ backgroundColor: signal.matched ? signal.color : "transparent" }}
          />
          <Text className="flex-1 text-sm text-foreground">
            {signal.matched ? "조건 충족" : signal.notify ? "앱 내 알림" : "강조"} · {signal.label}
          </Text>
        </View>
      )}
      {tool ? (
        controls
      ) : (
        <>
          {spec.position === "top" && controls}
          <A2UIRenderer item={displayed} />
          {spec.position !== "top" && controls}
        </>
      )}
      {trial && tested && (
        <Button
          size="sm"
          variant="ghost"
          onPress={() => {
            tail.current = tail.current.then(() => {
              requests.current = [];
              setTested(undefined);
            });
          }}
        >
          체험 기록 지우기
        </Button>
      )}
    </View>
  );
}
