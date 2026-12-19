import { invoke } from "@tauri-apps/api/core";
import { desktopRedirect, webProof, type BrowserOAuth } from "@one/core-client/browserOAuth";
import { isTauriRuntime } from "@one/core-client/tauri";

const native = isTauriRuntime();
export const browserOAuth: BrowserOAuth = {
  redirectUri: native ? desktopRedirect : location.origin + "/oauth-callback.html",
  prepare: webProof,
  async open(address, signal, state) {
    if (native) {
      const cancel = () => {
        void invoke("cancel_login", { state }).catch(() => {});
      };
      signal.addEventListener("abort", cancel);
      try {
        return await invoke<string>("browser_login", { address, state });
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    }
    return new Promise<string>((resolve, reject) => {
      const channel = new BroadcastChannel("one-oauth-" + state);
      const finish = (url?: string) => {
        signal.removeEventListener("abort", cancel);
        channel.close();
        if (url) resolve(url);
        else reject();
      };
      const cancel = () => finish();
      channel.onmessage = (event) => {
        if (typeof event.data === "string") finish(event.data);
      };
      signal.addEventListener("abort", cancel);
      window.open(address, "_blank", "noopener,noreferrer,popup,width=520,height=760");
    });
  },
};
