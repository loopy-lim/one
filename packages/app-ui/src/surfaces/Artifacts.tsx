import { useEffect, useState } from "react";
import { homeCard, selectedItem, type HomeWidget } from "@one/core-client/homeWidget";
import type {
  AppSnapshot,
  HydratedArtifact,
  HydratedQueryResult,
  SuggestedAction,
} from "@one/core-client/contract";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Empty,
  EmptyDescription,
  EmptyTitle,
  Input,
  Separator,
  toast,
} from "@unikit-bridge/ui";
import { ArrowRightIcon, Pressable, Text, View, getViewport } from "@unikit-bridge/ui/primitives";
import { rationaleLabel, unitLabel } from "@one/core-client/metricDisplay";
import { recipeOf } from "./widgetChat";
import { A2UIRenderer } from "../renderer/A2UIRenderer";
import { isWidgetPreview, pinnedLink, resolveQuery } from "../renderer/bindings";
import { boardCellClass, boardColumns, boardSpans, primitiveLabel } from "../renderer/layout";
import type { Engine } from "../useEngine";

function EmptySurface({
  title,
  description,
  label,
  onPress,
}: {
  title: string;
  description: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <Empty className="border border-solid border-border bg-card">
      <EmptyTitle>{title}</EmptyTitle>
      <EmptyDescription>{description}</EmptyDescription>
      <Button variant="outline" onPress={onPress}>
        {label}
      </Button>
    </Empty>
  );
}

type ArtifactProps = { item: HydratedArtifact; engine: Engine };

function PolicyControls({ item, engine }: ArtifactProps) {
  const query = resolveQuery(item.artifact.view, item);
  const [mode, setMode] = useState<"goal_target" | "exception_label">("goal_target");
  const [target, setTarget] = useState(query?.targetValue?.toString() ?? "");
  const [reason, setReason] = useState("");
  const isGoal = mode === "goal_target";
  const valid = isGoal ? Number.isFinite(Number(target)) && Number(target) > 0 : !!reason.trim();
  const apply = () =>
    engine.mutate(
      () =>
        engine.client.applyUserPolicy({
          actionType: mode,
          relatedMetricKeys: item.artifact.queries.map((q) => q.metricKey),
          artifactId: item.artifact.id,
          summary: isGoal ? `목표 ${target} ${unitLabel(query?.unit ?? "")}`.trim() : reason.trim(),
          parameters: isGoal ? { targetValue: target } : { reason: reason.trim() },
        }),
      "규칙을 저장했습니다.",
    );
  return (
    <View className="gap-3 rounded-lg border border-border bg-muted p-3">
      <View className="flex-row gap-1">
        <Button
          size="sm"
          variant={isGoal ? "default" : "ghost"}
          aria-pressed={isGoal}
          onPress={() => setMode("goal_target")}
        >
          목표 설정
        </Button>
        <Button
          size="sm"
          variant={isGoal ? "ghost" : "default"}
          aria-pressed={!isGoal}
          onPress={() => setMode("exception_label")}
        >
          예외 기록
        </Button>
      </View>
      <Input
        accessibilityLabel={isGoal ? "목표값" : "예외 사유"}
        value={isGoal ? target : reason}
        onChangeText={isGoal ? setTarget : setReason}
        inputMode={isGoal ? "decimal" : "text"}
        placeholder={
          isGoal ? `목표값 (${unitLabel(query?.unit ?? "수치")})` : "이번 기록을 예외로 볼 이유"
        }
      />
      <Button
        size="sm"
        className="self-start"
        variant="outline"
        disabled={!valid || engine.busy}
        onPress={apply}
      >
        저장
      </Button>
    </View>
  );
}

function ArtifactCard({
  item,
  engine,
  feed = false,
  selected = false,
  onChat,
  onVersions,
}: ArtifactProps & {
  feed?: boolean;
  selected?: boolean;
  onChat?: () => void;
  onVersions?: () => void;
}) {
  const [editPolicy, setEditPolicy] = useState(false);
  const { artifact } = item;
  const { client, busy, mutate } = engine;
  const patch = artifact.status === "patch_pending";
  const anomaly = artifact.view.component === "ActionAlertBanner";
  function applyAction(action: SuggestedAction, query: HydratedQueryResult) {
    const keys = [...new Set(artifact.queries.map((q) => q.metricKey))];
    const parameters: Record<string, string> = {};
    if (action.actionType === "goal_target")
      parameters.targetValue = String(query.targetValue ?? query.currentValue);
    if (action.actionType === "exception_label") parameters.reason = action.summary;
    if (action.actionType === "reject_pattern") parameters.pair = keys.join(",");
    void mutate(
      () =>
        client.applyUserPolicy({
          artifactId: artifact.id,
          actionType: action.actionType,
          relatedMetricKeys: keys,
          summary: action.summary,
          parameters,
        }),
      "제안한 규칙을 적용했습니다.",
    );
  }
  const cardTone = feed
    ? "flex-1 gap-4 border-dashed border-muted-foreground bg-card py-5"
    : selected
      ? "flex-1 gap-4 border-primary bg-card py-5"
      : "flex-1 gap-4 border-border bg-card py-5";
  const showMeta = feed || selected || artifact.autoAddPolicy === "append_series";
  return (
    <Card className={cardTone}>
      <CardHeader className="gap-1.5">
        {showMeta && (
          <View className="w-full flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row flex-wrap items-center gap-1.5">
              {feed && (
                <Badge variant={anomaly ? "destructive" : "secondary"}>
                  {patch ? "업그레이드 제안" : anomaly ? "이상 징후" : "새 제안"}
                </Badge>
              )}
              {selected && <Badge>선택한 위젯</Badge>}
              {artifact.autoAddPolicy === "append_series" && (
                <Badge variant="secondary">실시간 갱신</Badge>
              )}
            </View>
          </View>
        )}
        <View className="w-full flex-row items-center gap-2">
          <CardTitle className="min-w-0 flex-1 text-base font-semibold leading-snug">
            {artifact.title}
          </CardTitle>
          {artifact.version > 1 && <Badge variant="outline">{`v${artifact.version}`}</Badge>}
        </View>
        {feed && <CardDescription>{rationaleLabel(artifact.rationale)}</CardDescription>}
      </CardHeader>
      <CardContent className="gap-4">
        {feed && patch && (
          <View className="flex-row items-center gap-2 rounded-lg border border-border bg-muted p-3">
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-xs text-muted-foreground">현재</Text>
              <Text className="text-sm font-medium text-foreground">
                {item.previousVersionTitle ?? "—"}
              </Text>
              {item.previousVersionComponent && (
                <Text className="text-xs text-muted-foreground">
                  {primitiveLabel(item.previousVersionComponent)}
                </Text>
              )}
            </View>
            <ArrowRightIcon className="size-4 text-muted-foreground" />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-xs text-muted-foreground">변경 후</Text>
              <Text className="text-sm font-semibold text-foreground">{artifact.title}</Text>
              <Text className="text-xs text-muted-foreground">
                {primitiveLabel(artifact.view.component)}
              </Text>
            </View>
          </View>
        )}
        <A2UIRenderer item={item} onApplyPolicy={busy ? undefined : applyAction} />
        {(onChat && recipeOf(item)) || (!feed && onVersions) ? (
          <View className="flex-row flex-wrap gap-2 pt-1">
            {onChat && recipeOf(item) && (
              <Button size="sm" variant="outline" disabled={busy} onPress={onChat}>
                대화로 수정
              </Button>
            )}
            {!feed && onVersions && (
              <Button size="sm" variant="ghost" disabled={busy} onPress={onVersions}>
                버전 기록
              </Button>
            )}
          </View>
        ) : null}
        {feed && (
          <>
            <Separator />
            <View className="flex-row flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy}
                onPress={() =>
                  mutate(
                    () => client.confirmArtifact({ artifactId: artifact.id }),
                    "보드에 추가했습니다.",
                  )
                }
              >
                보드에 추가
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onPress={() => setEditPolicy(!editPolicy)}
              >
                목표 · 예외 설정
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onPress={() =>
                  mutate(
                    () => client.dismissArtifact({ artifactId: artifact.id, rejectPattern: true }),
                    "이 패턴의 제안을 껐습니다.",
                  )
                }
              >
                이 제안 끄기
              </Button>
            </View>
            {editPolicy && <PolicyControls item={item} engine={engine} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

type SurfaceProps = {
  snapshot: AppSnapshot;
  engine: Engine;
  go: (tab: string, id?: string) => void;
};

export function Pinned({ snapshot, engine, go, selected }: SurfaceProps & { selected?: string }) {
  const [width, setWidth] = useState(() => getViewport().width);
  const active = snapshot.pinned.filter((item) => item.artifact.status === "active");
  const hasSources = snapshot.sources.some((s) => s.connected);
  const ordered = selected
    ? [
        ...active.filter((x) => x.artifact.id === selected),
        ...active.filter((x) => x.artifact.id !== selected),
      ]
    : active;
  if (!active.length)
    return (
      <Empty className="border border-solid border-border bg-card">
        <EmptyTitle>{hasSources ? "고정한 위젯이 없습니다" : "첫 위젯을 만들어 보세요"}</EmptyTitle>
        <EmptyDescription>
          {hasSources
            ? "대화로 나만의 위젯을 만들거나, 인박스에 도착한 제안을 보드에 추가해 보세요."
            : "GitHub, API 사용량, 건강 기록 중 하나를 연결하면 보드에 나만의 위젯을 모을 수 있어요."}
        </EmptyDescription>
        <View className="flex-row flex-wrap justify-center gap-2">
          <Button onPress={() => go(hasSources ? "chat" : "lab")}>
            {hasSources ? "대화로 위젯 만들기" : "데이터 연결하기"}
          </Button>
          {snapshot.autoFeed.length > 0 && (
            <Button variant="outline" onPress={() => go("feed")}>
              {`인박스 보기 (${snapshot.autoFeed.length})`}
            </Button>
          )}
        </View>
      </Empty>
    );
  const spans = boardSpans(ordered);
  return (
    <View
      onLayout={({ width: next }) => {
        if (next > 0) setWidth(next);
      }}
      className="-mx-2 flex-row flex-wrap"
    >
      {ordered.map((item, index) => (
        <View key={item.artifact.id} className={boardCellClass(spans[index]!, boardColumns(width))}>
          <ArtifactCard
            item={item}
            engine={engine}
            selected={selected === item.artifact.id}
            onChat={() => go("chat", item.artifact.id)}
            onVersions={() => go("versions", item.artifact.id)}
          />
        </View>
      ))}
    </View>
  );
}

export function Feed({ snapshot, engine, go }: SurfaceProps) {
  const { budget } = snapshot;
  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <View className="flex-row flex-wrap gap-3">
          <Text className="text-xs text-muted-foreground">{`주간 제안 ${budget.proposedThisWeek} / ${budget.weeklyProposalLimit}`}</Text>
          <Text className="text-xs text-muted-foreground">{`오늘 알림 ${budget.sentToday} / ${budget.dailyLimit}`}</Text>
        </View>
        <Text className="text-xs text-muted-foreground">마음에 드는 제안을 보드에 추가하세요</Text>
      </View>
      {snapshot.autoFeed.length ? (
        snapshot.autoFeed.map((item) => (
          <ArtifactCard
            key={`${item.artifact.id}:${item.artifact.version}`}
            item={item}
            engine={engine}
            feed
          />
        ))
      ) : (
        <EmptySurface
          title="확인할 새 제안이 없어요"
          description="기록이 쌓이거나 새로운 패턴이 발견되면 이곳에 제안 카드가 도착합니다."
          label="데이터 연결 확인"
          onPress={() => go("lab")}
        />
      )}
    </View>
  );
}

export function Widgets({
  snapshot,
  openPinned,
  homeWidget,
}: {
  snapshot: AppSnapshot;
  openPinned: (id?: string) => void;
  homeWidget?: HomeWidget;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState<string>();
  useEffect(() => {
    if (!homeWidget) return;
    let current = true;
    void homeWidget
      .selected()
      .catch(() => [])
      .then((ids) => {
        if (current) setSelected(ids);
      });
    return () => {
      current = false;
    };
  }, [homeWidget, snapshot]);

  async function select(item: HydratedArtifact) {
    if (!homeWidget) return;
    const card = homeCard(item);
    if (!card) return;
    const id = item.artifact.id;
    try {
      const message = await homeWidget.select(
        id,
        selected.includes(id) ? "" : JSON.stringify(card),
      );
      setSelected(await homeWidget.selected());
      toast.success(message);
    } catch {
      toast.error("홈 화면 설정을 저장하지 못했습니다.");
    }
  }
  async function refresh(id: string) {
    if (!homeWidget?.refresh || refreshing) return;
    setRefreshing(id);
    try {
      if (await homeWidget.refresh(id)) toast.success("이 위젯을 갱신했습니다.");
      else toast.error("위젯을 갱신하지 못했습니다. 기존 표시를 유지합니다.");
    } finally {
      setRefreshing(undefined);
    }
  }

  const previews = snapshot.osWidgets.filter(isWidgetPreview);
  if (!previews.length)
    return (
      <EmptySurface
        title="위젯 미리보기가 없습니다"
        description="고정한 지표, 목표 링, 활동 달력 중 외부 표면 허용 항목이 표시됩니다."
        label="보드 열기"
        onPress={() => openPinned()}
      />
    );
  return (
    <View className="flex-row flex-wrap gap-4">
      {homeWidget && (
        <Text className="w-full text-sm text-muted-foreground">
          카드마다 별도의 홈 화면 위젯을 추가할 수 있습니다. GitHub 또는 OpenRouter 연결에서 자동
          동기화를 켜면 앱을 닫아도 갱신됩니다. 건강 기록은 앱에서 동기화한 값만 표시합니다.
        </Text>
      )}
      {previews.map((item) => {
        const id = pinnedLink(item.artifact, snapshot.pinned);
        const showing = selected.includes(item.artifact.id);
        return (
          <View key={item.artifact.id} className="w-full max-w-sm gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.artifact.title} 보드에서 열기`}
              disabled={!id}
              onPress={() => openPinned(id)}
            >
              <Card className="gap-3 border-border bg-card py-4" pointerEvents="none">
                <CardHeader className="flex-row items-center gap-2">
                  <CardTitle className="min-w-0 flex-1 text-base leading-snug">
                    {item.artifact.title}
                  </CardTitle>
                  {item.artifact.version > 1 && (
                    <Badge variant="outline">{`v${item.artifact.version}`}</Badge>
                  )}
                </CardHeader>
                <CardContent className="gap-3">
                  <A2UIRenderer item={item} osWidget />
                  <View className="flex-row items-center gap-2 pt-1">
                    <Text className="text-xs text-muted-foreground">
                      {id ? "보드에서 열기" : "원본 위젯 없음"}
                    </Text>
                    <ArrowRightIcon className="size-3.5 text-foreground" />
                  </View>
                </CardContent>
              </Card>
            </Pressable>
            {homeWidget && selectedItem(snapshot, item.artifact.id) && homeCard(item) && (
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" variant="outline" onPress={() => select(item)}>
                  {showing ? "홈 화면 표시 중지" : "홈 화면에 표시"}
                </Button>
                {showing && homeWidget.refresh && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!refreshing}
                    accessibilityLabel={`${item.artifact.title} 새로고침`}
                    onPress={() => refresh(item.artifact.id)}
                  >
                    {refreshing === item.artifact.id ? "갱신 중…" : "새로고침"}
                  </Button>
                )}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
