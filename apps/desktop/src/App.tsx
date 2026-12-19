import { useMemo } from "react";
import {browserOAuth} from './browserOAuth';
import { OneApp } from "@one/app-ui";
import { createDesktopOneClient } from "@one/core-client/tauri";

export default function App() {
  const client = useMemo(() => Object.assign(createDesktopOneClient("/api/one"),{browserOAuth}), []);

  return <OneApp client={client} platformKind="desktop" />;
}
