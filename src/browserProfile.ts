import type { Page } from "playwright-core";

export async function openTasksProfile(profile: string, executablePath: string) {
  const { chromium } = await import("playwright-core");
  const context = await chromium.launchPersistentContext(profile, {
    executablePath, headless: true, chromiumSandbox: true, locale: "en-US", timeout: 15_000,
  });
  context.setDefaultTimeout(5_000);
  return context;
}

export async function verifyTasksAccount(page: Page, account: string) {
  const accountControl = page.locator('[aria-label^="Google Account:"]');
  await accountControl.waitFor();
  const accountLabel = await accountControl.getAttribute("aria-label");
  if (new URL(page.url()).origin !== "https://tasks.google.com" ||
      !accountLabel?.toLowerCase().includes(`(${account.toLowerCase()})`)) {
    throw new Error("Unexpected Google account");
  }
}
