import { expect, test } from "bun:test";
import { cachedRoutes, initialNavigation, navigate, routeKey } from "../src/navigation";

test("back restores the same board, settings and chat frames", () => {
  const chat = navigate(initialNavigation, { surface: "chat" });
  const settings = navigate(chat, { surface: "lab" });
  const detail = navigate(settings, { surface: "lab", selected: "ai" });
  expect(detail.direction).toBe("forward");
  const parent = navigate(detail);
  expect(parent.direction).toBe("back");
  expect(parent.stack.at(-1)).toBe(settings.stack.at(-1));
  expect(navigate(parent).stack.at(-1)).toBe(chat.stack.at(-1));
  expect(navigate(initialNavigation)).toBe(initialNavigation);
  expect(cachedRoutes(parent).map(routeKey)).toEqual(["pinned:", "chat:", "lab:"]);
});

test("returning via the board tab keeps the focused card without treating it as another save", () => {
  const board = navigate(initialNavigation, { surface: "pinned", selected: "reading" });
  const chat = navigate(board, { surface: "chat" });
  const widgets = navigate(chat, { surface: "widgets" });
  const returned = navigate(widgets, { surface: "pinned" });
  expect(returned.stack).toEqual(board.stack);
  expect(cachedRoutes(returned).map(routeKey)).toContain("chat:");
  const focused = navigate(returned, { surface: "pinned", selected: "notes" });
  expect(focused.stack).toEqual([{ surface: "pinned", selected: "notes" }]);
});

test("hidden credential forms and applied drafts never stay in the cache", () => {
  const settings = navigate(initialNavigation, { surface: "lab" });
  const detail = navigate(settings, { surface: "lab", selected: "github" });
  const chat = navigate(detail, { surface: "chat" });
  expect(cachedRoutes(chat).map(routeKey)).not.toContain("lab:github");
  const board = navigate(chat, { surface: "pinned", selected: "saved" });
  expect(cachedRoutes(board).map(routeKey)).not.toContain("chat:");
});

test("recent screens stay bounded and do not duplicate reopened routes", () => {
  let state = initialNavigation;
  for (const surface of ["chat", "feed", "widgets", "lab", "feed"] as const) {
    state = navigate(state, { surface });
    const keys = cachedRoutes(state).map(routeKey);
    expect(new Set(keys).size).toBe(keys.length);
    state = navigate(state);
    expect(state.recent.length).toBeLessThanOrEqual(3);
    expect(cachedRoutes(state).map(routeKey)).toContain(`${surface}:`);
  }
});
