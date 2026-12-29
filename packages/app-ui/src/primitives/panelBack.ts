import { createContext, useContext, useLayoutEffect, useRef } from "react";

export type PanelStack = Set<() => void>;
export const PanelBack = createContext<PanelStack | undefined>(undefined);

export function usePanelBack(open: boolean, close: () => void) {
  const stack = useContext(PanelBack);
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useLayoutEffect(() => {
    if (!stack || !open) return;
    const dismiss = () => latest.current();
    stack.add(dismiss);
    return () => {
      stack.delete(dismiss);
    };
  }, [stack, open]);
}
