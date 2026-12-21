import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { OAuth2Client } from "google-auth-library";

test("remote OAuth closes the listener even with an unfinished browser request", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tasks-reauth-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  process.env.GOOGLE_TASKS_CLIENT_SECRET = path.join(dir, "client.json");
  process.env.GOOGLE_TASKS_TOKEN_PATH = path.join(dir, "token.json");
  process.env.GOOGLE_TASKS_OAUTH_PORT = "0";
  fs.writeFileSync(process.env.GOOGLE_TASKS_CLIENT_SECRET, JSON.stringify({
    installed: { client_id: "test-client", client_secret: "test-secret" },
  }));
  process.argv.push("--remote");
  t.after(() => { process.argv.pop(); });

  let state;
  t.mock.method(OAuth2Client.prototype, "generateAuthUrl", (options) => {
    state = options.state;
    return "https://example.invalid/";
  });
  t.mock.method(OAuth2Client.prototype, "getToken", async () => ({
    tokens: { refresh_token: "test-refresh" },
  }));

  const createServer = http.createServer;
  let ready;
  const listening = new Promise((resolve) => { ready = resolve; });
  t.mock.method(http, "createServer", (handler) => {
    const server = createServer(handler);
    server.once("listening", () => ready(server));
    return server;
  });
  await import("../dist/authorize.js");
  const server = await listening;
  const endpoint = { host: "127.0.0.1", port: server.address().port };
  const extra = net.connect(endpoint);
  t.after(() => {
    extra.destroy();
    server.close();
    server.closeAllConnections();
  });
  await once(extra, "connect");
  extra.write("GET / HTTP/1.1\r\nHost: localhost\r\n");
  const closed = once(server, "close");
  const [response] = await once(http.get({
    ...endpoint, agent: false, path: `/oauth2callback?code=test&state=${state}`,
  }), "response");
  let body = "";
  for await (const chunk of response) body += chunk;
  assert.equal(response.statusCode, 200);
  assert.match(body, /Authorization code received/);
  await Promise.race([
    closed,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error("OAuth listener still open after two seconds")), 2000).unref();
    }),
  ]);
  assert.equal(JSON.parse(fs.readFileSync(process.env.GOOGLE_TASKS_TOKEN_PATH)).refresh_token, "test-refresh");
});
