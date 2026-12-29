import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createMotionValue, motionMap, View } from "@unikit-bridge/ui/primitives";

export const ReducedMotion = createContext(true);

export function Reveal({
  children,
  className,
  trigger = true,
  offset = 6,
  onChangeOnly = false,
}: {
  children: ReactNode;
  className?: string;
  trigger?: string | number | boolean;
  offset?: number;
  onChangeOnly?: boolean;
}) {
  const reduced = useContext(ReducedMotion);
  const enabled = !reduced && trigger !== false;
  const last = useRef(onChangeOnly ? trigger : undefined);
  const [progress] = useState(() => createMotionValue(enabled && !onChangeOnly ? 0 : 1));
  const style = useMemo(
    () => ({
      opacity: motionMap(progress, [0, 1], [0.45, 1]),
      translateY: motionMap(progress, [0, 1], [offset, 0]),
    }),
    [progress, offset],
  );
  useLayoutEffect(() => {
    const changed = trigger !== last.current;
    last.current = onChangeOnly || !enabled ? trigger : undefined;
    if (!enabled || !changed) return;
    progress.set(0);
    progress.animateTo(1, { durationMs: 200 });
    return () => progress.set(1);
  }, [enabled, onChangeOnly, progress, trigger]);
  return (
    <View className={className} style={style}>
      {children}
    </View>
  );
}
