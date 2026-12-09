import { useMemo } from "react";
import { OneApp } from "@one/app-ui";
import { createDesktopOneClient } from "@one/core-client/tauri";

export default function App() {
  const client = useMemo(() => createDesktopOneClient("/api/one"), []);

  return <OneApp client={client} platformKind="desktop" />;
}
