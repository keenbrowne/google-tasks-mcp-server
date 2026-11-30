import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { homedir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { openTasksProfile, verifyTasksAccount } from "./browserProfile.js";

async function browserConfig(socketPath: string) {
  const request = http.get({ socketPath, path: "/browser-config", timeout: 5000 });
  request.on("timeout", () => request.destroy(new Error("Browser configuration request timed out.")));
  const [response] = await once(request, "response") as [http.IncomingMessage];
  let body = "";
  for await (const chunk of response) body += chunk;
  if (response.statusCode !== 200) throw new Error("The running server could not provide its recurring-task browser settings.");
  const config = JSON.parse(body) as { profile: string; executablePath: string; account: string };
  if (!isAbsolute(config.profile) || !isAbsolute(config.executablePath) || !config.account) {
    throw new Error("Invalid browser settings on the running server.");
  }
  return config;
}

async function main() {
  const [action, socket] = process.argv.slice(2);
  const { profile, executablePath, account } = await browserConfig(socket);
  if (action === "browser") {
    if (!process.env.DISPLAY) throw new Error("X11 forwarding is unavailable. Check SSH X11 forwarding and the laptop display.");
    console.log(`Sign in as ${account} in the Chromium window. When your Tasks appear, close that window to verify the saved session.`);
    // The Ubuntu snap has its own HOME and cannot read SSH's ~/.Xauthority.
    let authorityDir: string | undefined;
    try {
      const env = { ...process.env };
      if (executablePath === "/snap/bin/chromium") {
        authorityDir = await mkdtemp(join(homedir(), "snap/chromium/common/tasks-x11-"));
        env.XAUTHORITY = join(authorityDir, "authority");
        execFileSync("xauth", ["extract", env.XAUTHORITY, process.env.DISPLAY]);
      }
      const child = spawn(executablePath, [
        "--ozone-platform=x11", "--lang=en-US", `--user-data-dir=${profile}`, "--new-window", "https://tasks.google.com/",
      ], { env, stdio: ["ignore", "ignore", "inherit"] });
      const [code] = await once(child, "exit");
      if (code !== 0) throw new Error("Chromium exited before verification. Check the forwarded display and close any window using the Tasks profile.");
    } finally {
      if (authorityDir) await rm(authorityDir, { recursive: true, force: true });
    }
  }
  const browser = await openTasksProfile(profile, executablePath).catch(() => {
    throw new Error("Could not open the recurring-task profile. Close Chromium windows using it and retry after any recurring-task operation finishes.");
  });
  try {
    const page = browser.pages()[0] ?? await browser.newPage();
    await page.goto("https://tasks.google.com/", { waitUntil: "domcontentloaded", timeout: 30_000 });
    await verifyTasksAccount(page, account);
    await page.getByRole("button", { name: "Add a task", exact: true }).first().waitFor();
    console.log("Browser access verified. Google Tasks loaded for the configured recurring-task account.");
  } catch {
    throw new Error("Could not verify the Tasks page and expected account. Check connectivity and run tasks-reauth --browser to sign in.");
  } finally {
    await browser.close();
  }
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
