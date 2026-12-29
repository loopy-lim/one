import { expect, test } from "bun:test";
import { manualRecipe } from "../src/surfaces/manualRecipe";

test("manual counters start independent, with custom actions and an optional goal", () => {
  const recipe = manualRecipe("반죽", "number", "g", "30", [
    { label: "한 숟갈", amount: "5.25" },
    { label: "", amount: "-2" },
  ]);
  expect(recipe).toMatchObject({ metric: "$new", chart: "ring", goal: 30 });
  expect(recipe.activity.actions).toEqual([
    { label: "한 숟갈", op: "add", value: 5.25 },
    { label: "-2g", op: "add", value: -2 },
    { label: "직접 입력", op: "input" },
  ]);
  expect(manualRecipe("횟수", "number", "", "", []).activity.actions).toHaveLength(1);
  for (const amount of ["0", "1e2", "0.001", "", "Infinity"]) {
    expect(() => manualRecipe("반죽", "number", "g", "", [{ label: "", amount }])).toThrow();
  }
});

test("switching away from numbers discards numeric settings", () => {
  for (const [kind, ops] of [
    ["list", ["append"]],
    ["text", ["append"]],
    ["date", ["append"]],
    ["status", ["finish", "clear"]],
    ["timer", ["start", "stop"]],
  ] as const) {
    const recipe = manualRecipe("테스트", kind, "g", "100", [{ label: "", amount: "0" }]);
    expect(recipe.goal).toBeUndefined();
    expect(recipe.activity.unit).not.toBe("g");
    expect(recipe.activity.actions.map((a) => a.op)).toEqual([...ops]);
  }
});
