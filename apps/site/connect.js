(() => {
  const board = document.getElementById("board");
  const slot = document.getElementById("detail-slot");
  const items = [...board.querySelectorAll(".m")];
  const details = new Map(items.map((item) => [item, item.querySelector(".detail")]));
  const lanes = [...board.querySelectorAll(".lane")];
  const tabs = [...board.querySelectorAll('[role="tab"]')];
  const chips = [...document.querySelectorAll(".filter .chip")];
  const wide = window.matchMedia("(min-width: 900px)");
  let current = null;
  let lane = lanes[0];

  const boxOf = (item) => item.querySelector("details");
  const tabOf = (target) => tabs.find((tab) => tab.getAttribute("aria-controls") === target.id);
  const visible = () => items.filter((item) => !item.hidden);
  const laneWithRows = () => lanes.find((other) => other.querySelector(".m:not([hidden])"));

  function show(item, sync = true) {
    if (current) boxOf(current).append(details.get(current));
    for (const other of items) boxOf(other).open = other === item;
    slot.replaceChildren();
    current = item;
    if (!item) {
      if (sync) history.replaceState(null, "", location.pathname + location.search);
      return;
    }
    (wide.matches ? slot : boxOf(item)).append(details.get(item));
    if (sync) history.replaceState(null, "", `#${item.id}`);
  }

  function pickLane(target, focus = false) {
    lane = target;
    for (const other of lanes) other.hidden = !wide.matches && other !== lane;
    for (const tab of tabs) {
      const on = tab === tabOf(lane);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    if (focus) tabOf(lane).focus();
    if (current && !wide.matches && !lane.contains(current)) show(null);
  }

  function filterBy(value) {
    for (const item of items) item.hidden = !(value === "all" || item.dataset.tags.split(" ").includes(value));
    for (const other of chips) other.setAttribute("aria-pressed", String(other.dataset.filter === value));
    if (current && current.hidden) show(wide.matches ? visible()[0] ?? null : null);
    if (!wide.matches && !lane.querySelector(".m:not([hidden])")) pickLane(laneWithRows() ?? lane);
    const any = Boolean(laneWithRows());
    board.classList.toggle("is-empty", !any);
    document.getElementById("empty").hidden = any;
  }

  board.addEventListener("click", (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) {
      pickLane(lanes.find((target) => target.id === tab.getAttribute("aria-controls")));
      return;
    }
    const summary = event.target.closest("summary");
    if (!summary) return;
    event.preventDefault();
    const item = summary.closest(".m");
    if (item === current && wide.matches) return;
    show(item === current ? null : item);
  });

  board.addEventListener("keydown", (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (!tab) return;
    const index = tabs.indexOf(tab);
    const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    pickLane(lanes.find((target) => target.id === tabs[next].getAttribute("aria-controls")), true);
  });

  wide.addEventListener("change", () => {
    if (wide.matches) show(current ?? visible()[0] ?? null, false);
    else if (current) boxOf(current).append(details.get(current));
    pickLane(current ? current.closest(".lane") : lane);
  });

  for (const chip of chips) chip.addEventListener("click", () => filterBy(chip.dataset.filter));
  document.getElementById("reset").addEventListener("click", () => filterBy("all"));

  const linked = items.find((item) => `#${item.id}` === location.hash);
  if (linked) lane = linked.closest(".lane");
  pickLane(lane);
  if (wide.matches || linked) show(linked ?? visible()[0] ?? null, false);
})();
