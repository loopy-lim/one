export type SurfaceKey = "pinned" | "chat" | "feed" | "widgets" | "lab" | "versions";
export type Route = { surface: SurfaceKey; selected?: string; request?: string };
export type Navigation = {
  stack: Route[];
  recent: Route[];
  direction: "forward" | "back" | "initial";
};

export const initialNavigation: Navigation = {
  stack: [{ surface: "pinned" }],
  recent: [],
  direction: "initial",
};

export function routeKey(route: Route) {
  return `${route.surface}:${route.selected ?? ""}`;
}

export function navigate(state: Navigation, next?: Route): Navigation {
  const current = state.stack.at(-1)!;
  if (!next && state.stack.length === 1) return state;
  const openWidget = next?.surface === "pinned" && !!next.selected;
  if (next?.surface === "pinned" && !openWidget) next = state.stack[0]!;
  if (next && routeKey(next) === routeKey(current)) return state;
  const index = next
    ? state.stack.findIndex(
        (route) =>
          route.surface === next.surface &&
          (next.surface !== "lab" || route.selected === next.selected),
      )
    : -1;
  const stack = !next
    ? state.stack.slice(0, -1)
    : [...(index < 0 ? state.stack : state.stack.slice(0, index)), next];
  const recent = [...state.stack, ...state.recent]
    .filter(
      (route) =>
        route.surface !== "pinned" &&
        route.surface !== "versions" &&
        !route.selected &&
        !stack.some((entry) => entry.surface === route.surface) &&
        !(route.surface === "chat" && openWidget),
    )
    .slice(0, 3);
  return {
    stack,
    recent,
    direction: !next || stack.length < state.stack.length ? "back" : "forward",
  };
}

export function cachedRoutes({ stack, recent }: Navigation) {
  return [
    ...stack.filter(
      (route, i) => i === stack.length - 1 || route.surface !== "lab" || !route.selected,
    ),
    ...recent,
  ];
}
