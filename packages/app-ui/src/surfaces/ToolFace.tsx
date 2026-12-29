import { Pressable, Text, View } from "@unikit-bridge/ui/primitives";
import { Reveal } from "../primitives/Reveal";
import {
  actionLabel,
  type Activity,
  type ActivityRequest,
  type ActivityState,
} from "@one/core-client/activity";
import { toolColors, primaryIndex, progressMarks, type Tool } from "@one/core-client/toolDesign";

export type FaceOptions = {
  tool: Tool;
  title: string;
  goal?: number;
  manage?: () => void;
  open?: boolean;
};
const ink = "#222329";
const white = "#FFFFFF";

function Wheels({ value }: { value: number }) {
  const digits = Number.isInteger(value) && value >= 0 && value < 10000;
  return (
    <View
      className="min-w-0 flex-1 flex-row gap-1 rounded-xl p-1.5"
      style={{ backgroundColor: "#13161B" }}
    >
      {digits ? (
        String(value)
          .padStart(3, "0")
          .split("")
          .map((digit, i) => (
            <View
              key={i}
              className="relative min-h-14 flex-1 items-center justify-center overflow-hidden rounded-md"
              style={{ backgroundColor: "#F4F2E9" }}
            >
              <Reveal trigger={digit} offset={12} onChangeOnly>
                <Text style={{ color: ink, fontSize: value > 999 ? 28 : 36, fontWeight: "800" }}>
                  {digit}
                </Text>
              </Reveal>
              <View
                pointerEvents="none"
                className="absolute w-full"
                style={{ height: 1, backgroundColor: "#343434" }}
              />
            </View>
          ))
      ) : (
        <Text className="min-w-0 flex-1 px-2 py-3 text-2xl font-bold" style={{ color: white }}>
          {value}
        </Text>
      )}
    </View>
  );
}

export function ToolFace({
  face,
  spec,
  state,
  press,
  dispatch,
  details,
  toggle,
}: {
  face: FaceOptions;
  spec: Activity;
  state: ActivityState;
  press: (index: number) => void;
  dispatch: (request: ActivityRequest) => Promise<boolean>;
  details: boolean;
  toggle: () => void;
}) {
  const {
    tool: { kind, color },
    title,
    goal,
    manage,
    open,
  } = face;
  const palette = toolColors[color]!;
  const counter = kind === "counter";
  const note = kind === "note";
  const fg = counter ? white : ink;
  const { value, entries, history } = state;
  const primary = primaryIndex(spec);
  const action = spec.actions[primary];
  const label = action && actionLabel(action, spec.unit);
  const marks = progressMarks(kind, value, goal);
  const detailsLabel = details
    ? "접기"
    : note && entries.length
      ? `항목 편집 (${entries.length})`
      : spec.actions.length > 1
        ? "더보기"
        : "최근 기록";
  const key = action && (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title} ${label}`}
      onPress={() => press(primary)}
      hitSlop={4}
      className="min-h-10 items-center justify-center rounded-xl px-3 py-2 active:opacity-70"
      style={{
        backgroundColor: counter ? "#F9F8F4" : ink,
        borderBottomWidth: counter ? 4 : 0,
        borderBottomColor: "#B6B8BE",
        minWidth: 68,
        maxWidth: "43%",
      }}
    >
      <Text className="text-center text-base font-bold" style={{ color: counter ? ink : white }}>
        {label}
      </Text>
    </Pressable>
  );
  const meter = (
    <View className="min-w-0 flex-1 flex-row items-center" style={{ gap: counter ? 2 : 4 }}>
      {marks.map((fraction, i) => {
        return (
          <View
            key={i}
            className="min-w-0 flex-1 overflow-hidden"
            style={{
              height: counter ? 10 : undefined,
              aspectRatio: counter ? undefined : 1,
              maxWidth: counter ? undefined : 28,
              borderRadius: counter ? 1 : 20,
              backgroundColor: counter ? "#16243D" : white,
              borderWidth: counter ? 0 : 1,
              borderColor: "#33231555",
            }}
          >
            {fraction > 0 && (
              <View
                className="h-full"
                style={{ width: `${fraction * 100}%`, minWidth: 1, backgroundColor: fg }}
              />
            )}
          </View>
        );
      })}
    </View>
  );
  return (
    <View
      className="relative gap-1 px-3 pb-2 pt-1"
      style={{
        backgroundColor: palette[kind],
        borderRadius: counter ? 24 : 8,
        borderBottomColor: counter ? palette.edge : "#00000018",
        borderBottomWidth: counter ? 5 : 2,
      }}
    >
      {note && (
        <View
          className="absolute -top-1 h-3 w-16 self-center"
          style={{ backgroundColor: "#CEBF95BB" }}
        />
      )}
      <View
        className="min-h-10 flex-row items-center gap-2"
        style={{ borderBottomWidth: counter ? 0 : 1, borderBottomColor: note ? "#00000025" : ink }}
      >
        {counter && <View className="size-2 rounded-full" style={{ backgroundColor: "#CCFF70" }} />}
        <Text className="min-w-0 flex-1 text-base font-bold" style={{ color: fg }}>
          {title}
        </Text>
        {note && (
          <Text style={{ color: fg }}>
            {spec.kind === "list" ? `남은 ${value}개` : `${entries.length}개`}
          </Text>
        )}
        {manage && (
          <Pressable
            hitSlop={4}
            className="size-10 items-center justify-center active:opacity-60"
            accessibilityRole="button"
            accessibilityLabel={`${title} 관리`}
            aria-expanded={open}
            onPress={manage}
          >
            <Text className="text-xl font-bold" style={{ color: fg }}>
              ···
            </Text>
          </Pressable>
        )}
      </View>
      {note ? (
        <View className="gap-1">
          {!details &&
            entries.slice(0, 3).map((entry) =>
              spec.kind === "list" ? (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${entry.text} ${entry.done ? "완료 취소" : "완료"}`}
                  onPress={() => void dispatch({ op: "toggle", id: entry.id })}
                  className="min-h-12 max-w-full flex-row items-center gap-1 active:opacity-60"
                >
                  <View
                    className="size-5 items-center justify-center rounded-md border"
                    style={{ borderColor: ink }}
                  >
                    <Text style={{ color: ink }}>{entry.done ? "✓" : ""}</Text>
                  </View>
                  <Text
                    numberOfLines={2}
                    className={entry.done ? "shrink line-through" : "shrink"}
                    style={{ color: ink }}
                  >
                    {entry.text}
                  </Text>
                </Pressable>
              ) : (
                <Text key={entry.id} numberOfLines={2} style={{ color: ink }}>
                  {entry.text}
                </Text>
              ),
            )}
        </View>
      ) : (
        <View className="flex-row items-stretch gap-3 pt-1">
          {counter ? (
            <Wheels value={value} />
          ) : (
            <View className="min-w-0 flex-1 gap-2">
              <Text className="text-xl font-bold" style={{ color: fg }}>
                {value}
                {goal ? ` / ${goal}` : ""}
                {spec.unit}
              </Text>
              {!!goal && meter}
            </View>
          )}
          {key}
        </View>
      )}
      {(note || counter || spec.actions.length > 1 || !!history.length) && (
        <View className="flex-row flex-wrap items-center gap-2">
          {note && key}
          {counter && (
            <Text className="text-xs font-medium" style={{ color: fg }}>
              {value}
              {goal ? ` / ${goal}` : ""}
              {spec.unit}
            </Text>
          )}
          {counter && goal ? meter : <View className="flex-1" />}
          {!!history.length && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title} 마지막 기록 취소`}
              onPress={() => void dispatch({ op: "undo" })}
              className="min-h-12 min-w-12 items-center justify-center active:opacity-60"
            >
              <Text className="text-sm" style={{ color: fg }}>
                ↶ 취소
              </Text>
            </Pressable>
          )}
          {(spec.actions.length > 1 || history.length > 0 || entries.length > 0) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title} ${detailsLabel}`}
              aria-expanded={details}
              className="min-h-12 min-w-12 items-center justify-center active:opacity-60"
              onPress={toggle}
            >
              <Text className="text-sm" style={{ color: fg }}>
                {detailsLabel}
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
