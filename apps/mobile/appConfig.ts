import { GITHUB_DEVICE_CODE_URL, GITHUB_DEVICE_TOKEN_URL } from "@one/core-client/github";
import { registry } from "@one/core-client/oauthClients";
import { GITHUB_SCOPE } from "@one/core-client/security";

export const githubClientId = registry.find(
  (entry) => entry.baseUrl === GITHUB_SCOPE &&
    entry.deviceEndpoint === GITHUB_DEVICE_CODE_URL &&
    entry.tokenEndpoint === GITHUB_DEVICE_TOKEN_URL,
)?.clientId;
