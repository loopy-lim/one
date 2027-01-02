import { useMemo, useSyncExternalStore } from "react";
import {browserOAuth} from './browserOAuth';
import { OneApp } from "@one/app-ui";
import { createDesktopOneClient } from "@one/core-client/tauri";

const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribeMotion(notify: () => void) {
  motion.addEventListener("change", notify);
  return () => motion.removeEventListener("change", notify);
}

function subscribeBack(back: () => boolean) {
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.repeat) return;
    if (back()) event.preventDefault();
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}

export default function App() {
  const reducedMotion = useSyncExternalStore(subscribeMotion, () => motion.matches);
  const client = useMemo(() => Object.assign(createDesktopOneClient("/api/one"),{browserOAuth}), []);

  return (
    <OneApp
      client={client}
      platformKind="desktop"
      subscribeBack={subscribeBack}
      reducedMotion={reducedMotion}
      copyRegistration={(value) => navigator.clipboard.writeText(value)}
    />
  );
}
