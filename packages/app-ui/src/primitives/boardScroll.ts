import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type RefObject,
} from "react";
import type { BridgeScrollEvent, ScrollView, View } from "@unikit-bridge/ui/primitives";

type Element = ComponentRef<typeof View>;
type Focus = RefObject<Element | null>;
export const BoardScroll = createContext<
  | {
      reveal: (target: Element) => void;
      focused: RefObject<Focus | null>;
      selected: Focus;
    }
  | undefined
>(undefined);

export function useBoardScroll() {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<Element>(null);
  const viewport = useRef({ top: 0, height: 0 });
  const focused = useRef<Focus>(null);
  const selected = useRef<Element>(null);
  const reveal = useCallback((target: Element) => {
    if ("scrollIntoView" in target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest" });
    } else if (
      content.current &&
      "measureLayout" in target &&
      typeof target.measureLayout === "function"
    ) {
      target.measureLayout(content.current, (_x: number, y: number, _w: number, h: number) => {
        const { top, height } = viewport.current;
        const bottom = y + h + 12;
        if (y >= top && bottom <= top + height) return;
        scroll.current?.scrollTo({
          y: Math.max(0, y < top || h >= height ? y - 8 : bottom - height),
          animated: false,
        });
      });
    }
  }, []);
  function onScroll({ contentOffset }: BridgeScrollEvent) {
    viewport.current.top = contentOffset.y;
  }
  function revealCurrent() {
    const target = focused.current?.current ?? selected.current;
    if (target) reveal(target);
  }
  function onLayout({ height }: { height: number }) {
    viewport.current.height = height;
    revealCurrent();
  }
  const controls = useMemo(() => ({ reveal, focused, selected }), [reveal]);
  return { scroll, content, controls, onScroll, onLayout, revealCurrent };
}

export function useBoardTarget(open: boolean, selection?: object) {
  const panel = useRef<Element>(null);
  const board = useContext(BoardScroll);
  const target = selection && board ? board.selected : panel;
  const reveal = board?.reveal;
  useEffect(() => {
    if (!open || !reveal || typeof requestAnimationFrame === "undefined") return;
    const frame = requestAnimationFrame(() => {
      if (target.current) reveal(target.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [open, reveal, target, selection]);
  return target;
}
