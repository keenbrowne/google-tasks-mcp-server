#!/usr/bin/env node
/**
 * One-time interactive OAuth authorization flow for Google Tasks.
 *
 * Run with `npm run auth` (or `npx -y -p @girmmy/google-tasks-mcp-server google-tasks-mcp-auth`).
 * Opens (or prints) a Google consent URL, starts a
 * short-lived loopback server to catch the OAuth redirect, exchanges
 * the returned code for tokens, and caches them to disk (see constants.ts:TOKEN_PATH)
 * for the MCP server to use on every subsequent run.
 */
import http from "node:http";
import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import { CodeChallengeMethod } from "google-auth-library";
import { createOAuth2Client, saveToken, AuthConfigError } from "./auth.js";
import {
  CLIENT_SECRET_PATH,
  OAUTH_CALLBACK_PATH,
  OAUTH_LOOPBACK_HOST,
  OAUTH_LOOPBACK_PORT,
  OAUTH_REDIRECT_URI,
  TASKS_SCOPE,
  TOKEN_PATH,
} from "./constants.js";

async function openInBrowser(url: string): Promise<void> {
  // Best-effort convenience only — if this fails (headless/remote environment),
  // the user can still copy/paste the printed URL manually.
  try {
    const { execFile } = await import("node:child_process");
    const platform = process.platform;
    if (platform === "darwin") execFile("open", [url]);
    else if (platform === "win32") execFile("cmd", ["/c", "start", "", url]);
    else execFile("xdg-open", [url]);
  } catch {
    // Ignore — printed URL above is the fallback path.
  }
}

async function main(): Promise<void> {
  let client;
  try {
    client = createOAuth2Client();
  } catch (err) {
    if (err instanceof AuthConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const remote = process.argv.includes("--remote");
  const state = randomBytes(32).toString("base64url");
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  const authUrl = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent", // ensures a refresh_token is issued even on re-auth
    scope: [TASKS_SCOPE],
    state,
    code_challenge: codeChallenge,
    code_challenge_method: CodeChallengeMethod.S256,
  });

  console.log("Google Tasks MCP server — authorization\n");
  console.log(`Using OAuth client secret: ${CLIENT_SECRET_PATH}`);
  console.log(`Token will be cached to:   ${TOKEN_PATH}\n`);
  const code = await new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== "GET" || req.url?.split("?", 1)[0] !== OAUTH_CALLBACK_PATH) {
        res.writeHead(404).end();
        return;
      }
      const url = new URL(req.url, OAUTH_REDIRECT_URI);

      if (url.searchParams.get("state") !== state) {
        res.writeHead(400, { "Content-Type": "text/plain" }).end("Invalid OAuth state.");
        return;
      }

      const error = url.searchParams.get("error");
      const returnedCode = url.searchParams.get("code");

      res.writeHead(200, { "Content-Type": "text/html", Connection: "close" });
      if (error) {
        res.end("<h1>Authorization failed</h1><p>See the terminal for details.</p>");
        closeListener();
        reject(new Error(`Google returned an OAuth error: ${error}`));
        return;
      }
      if (!returnedCode) {
        res.end("<h1>No authorization code received</h1><p>You can close this tab.</p>");
        closeListener();
        reject(new Error("No authorization code in redirect."));
        return;
      }

      res.end("<h1>Authorization code received</h1><p>You can close this tab and check the result in the terminal.</p>");
      closeListener();
      resolve(returnedCode);
    });

    function closeListener(): void {
      clearTimeout(timeout);
      server.close();
      // Let the confirmation page flush, then drop unfinished requests that
      // would otherwise keep the CLI and its SSH tunnel alive.
      const drain = setTimeout(() => server.closeAllConnections(), 500);
      drain.unref();
      server.once("close", () => clearTimeout(drain));
    }

    const timeout = setTimeout(() => {
      closeListener();
      reject(new Error("No browser callback arrived within five minutes. " +
        (remote ? "Run tasks-reauth again from your laptop." : "Start authorization again.")));
    }, 5 * 60_000);
    timeout.unref();
    server.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    server.listen(OAUTH_LOOPBACK_PORT, OAUTH_LOOPBACK_HOST, () => {
      console.log(remote
        ? "Open this link on your laptop and grant access. Leave this terminal open.\n"
        : "1. Open this URL in a browser and sign in / grant access:\n");
      console.log(`   ${authUrl}\n`);
      console.log(`2. Waiting for the redirect back to ${OAUTH_REDIRECT_URI} ...`);
      if (!remote) void openInBrowser(authUrl);
    });
  });

  const { tokens } = await client.getToken({ code, codeVerifier });
  if (!tokens.refresh_token) {
    throw new Error(
      "Google returned no refresh token. The token cache was left unchanged. If you've authorized this app before, " +
        "revoke access at https://myaccount.google.com/permissions and authorize again."
    );
  }
  saveToken(tokens);

  if (remote) {
    console.log("Token saved. Checking the running Tasks server...");
    return;
  }
  console.log(`\nAuthorization complete. Token cached to ${TOKEN_PATH}.`);
  console.log("You can now start the MCP server, or point your MCP client at it.");
}

main().catch((err) => {
  console.error("\nAuthorization failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
