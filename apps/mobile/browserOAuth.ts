import { Linking, NativeModules, Platform } from "react-native";
import { matchesCallback, mobileRedirect, type BrowserOAuth } from "@one/core-client/browserOAuth";

export const browserOAuth: BrowserOAuth = {
  redirectUri: mobileRedirect,
  prepare: () => NativeModules.OneSecurity.pkce(),
  open(url, signal, state) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject();
      let listener: ReturnType<typeof Linking.addEventListener> | undefined;
      const finish = (callback?: string) => {
        listener?.remove();
        signal.removeEventListener("abort", cancel);
        if (callback) resolve(callback);
        else reject();
      };
      const cancel = () => {
        if (Platform.OS === "ios") NativeModules.OneSecurity.cancelLogin();
        finish();
      };
      signal.addEventListener("abort", cancel);
      if (Platform.OS === "ios") {
        NativeModules.OneSecurity.browserLogin(url).then(finish, () => finish());
      } else {
        listener = Linking.addEventListener("url", ({ url: callback }) => {
          if (matchesCallback(callback, mobileRedirect, state)) finish(callback);
        });
        Linking.openURL(url).catch(() => finish());
      }
    });
  },
};
