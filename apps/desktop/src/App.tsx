import { useMemo } from "react";
import { OneApp } from "@one/app-ui";
import { createDesktopOneClient, isTauriRuntime } from "@one/core-client/tauri";

export default function App() {
  const { client, hostLabel } = useMemo(() => {
    const tauri = isTauriRuntime();
    return {
      client: createDesktopOneClient("/api/one"),
      hostLabel: tauri ? "Desktop · Tauri + Rustra" : "Desktop · Vite + Rustra Core",
    };
  }, []);

  return <OneApp client={client} hostLabel={hostLabel} platformKind="desktop" />;
}
