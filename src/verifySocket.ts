import http from "node:http";
import fs from "node:fs";
import { listTaskLists, describeApiError } from "./services/tasksClient.js";

/** One stdio server owns this socket in its service's private runtime directory. */
export function listenForVerification(socket: string): void {
  // The tunnel supervisor may replace its child while keeping the runtime directory.
  if (fs.existsSync(socket) && fs.lstatSync(socket).isSocket()) fs.unlinkSync(socket);
  const server = http.createServer(async (req, res) => {
    if (req.method !== "GET") {
      res.writeHead(405).end();
    } else if (req.url === "/ready") {
      res.end("Ready\n");
    } else if (req.url === "/browser-config") {
      const { GOOGLE_TASKS_BROWSER_PROFILE: profile, GOOGLE_TASKS_BROWSER_EXECUTABLE: executablePath,
        GOOGLE_TASKS_BROWSER_ACCOUNT: account, GOOGLE_TASKS_BROWSER_TASKLIST: taskList } = process.env;
      if (!profile || !executablePath || !account || !taskList) {
        res.writeHead(503).end("Recurring-task browser is not configured.");
      } else {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ profile, executablePath, account }));
      }
    } else if (req.url === "/verify") {
      try {
        await listTaskLists({ maxResults: 1 });
        res.end("Google Tasks is connected. The running server successfully read your task lists.\n");
      } catch (error) {
        res.writeHead(502).end(describeApiError(error) + "\n");
      }
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(socket);
}
