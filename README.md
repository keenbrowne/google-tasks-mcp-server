# google-tasks-mcp-server

[![npm](https://img.shields.io/npm/v/@girmmy/google-tasks-mcp-server)](https://www.npmjs.com/package/@girmmy/google-tasks-mcp-server)
[![CI](https://github.com/girmmy/google-tasks-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/girmmy/google-tasks-mcp-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/girmmy/google-tasks-mcp-server)

An [MCP](https://modelcontextprotocol.io) server for [Google Tasks](https://tasks.google.com). Gives any MCP client (Claude Desktop, Claude Code, Codex, Cursor, etc.) full read/write access to your task lists and tasks: list, create, update, complete, delete, and move them, with real due dates.

There's no official Google Tasks MCP server, so this covers that. Full CRUD, OAuth installed-app auth flow (your credentials never leave your machine), TypeScript throughout.

## Tools

**Task lists**
- `google_tasks_list_tasklists` list all task lists
- `google_tasks_get_tasklist` get one task list
- `google_tasks_create_tasklist` create a new task list
- `google_tasks_update_tasklist` rename a task list
- `google_tasks_delete_tasklist` delete a task list and all its tasks

**Tasks**
- `google_tasks_list_tasks` list tasks in a list, with due-date/updated filters and pagination
- `google_tasks_get_task` get one task
- `google_tasks_create_task` create a task (optionally as a subtask, optionally positioned)
- `google_tasks_update_task` update title/notes/due date/status
- `google_tasks_complete_task` / `google_tasks_reopen_task` mark done / not done
- `google_tasks_delete_task` delete a task
- `google_tasks_move_task` reorder, re-parent, or move a task to a different list
- `google_tasks_clear_completed_tasks` clear all completed tasks from a list

The REST API tools support `response_format: "markdown" | "json"`.

### Weekly repeating tasks (experimental)

The optional `google_tasks_create_recurring_task` tool uses the dedicated Google Tasks website to create an all-day weekly series starting on the requested date. Google manages subsequent occurrences. The MCP server starts sandboxed, headless Chromium only when this tool runs and closes it after the call.

1. Install a sandbox-enabled Chromium on the server. On Ubuntu the packaged browser is available through `sudo snap install chromium`, with executable `/snap/bin/chromium`.
2. As the same OS user that runs MCP, open the browser with a dedicated, private profile and sign in at `https://tasks.google.com/`. A headless server can use SSH X11 forwarding for this interactive step. For the Ubuntu snap, a suitable profile directory is `$HOME/snap/chromium/common/google-tasks-profile`. Close the browser after your task lists appear. The tool expects English (US) controls. If Google requests sign-in again, reopen the same profile interactively.
3. Set these variables in the MCP server environment and restart the server for the tool to appear.

| Variable | Value |
| --- | --- |
| `GOOGLE_TASKS_BROWSER_EXECUTABLE` | Absolute path to the sandbox-enabled browser |
| `GOOGLE_TASKS_BROWSER_PROFILE` | Absolute path to the dedicated signed-in profile |
| `GOOGLE_TASKS_BROWSER_ACCOUNT` | Email address expected in the Google account menu |
| `GOOGLE_TASKS_BROWSER_TASKLIST` | Exact name of the destination list in Google Tasks |

For example, `{"title":"Review budget","start_date":"2026-12-07"}` creates a task that repeats every Monday with no end date. The tool checks the selected date and list before saving, then opens the saved task’s date control to verify the weekly rule. If the save outcome is uncertain, check the destination list before retrying.

To change an existing series in place, call `google_tasks_update_recurring_task` with its exact active title. For example, `{"title":"Review budget","frequency":"weekly","weekdays":["Friday"],"interval":2}` changes it to every other Friday. Supported frequencies are daily, weekly, monthly, and yearly. The interval is 1–99 and defaults to the series’ current multiplier. Supplying weekdays replaces the weekly day selection. A weekdays-only update implies weekly frequency. The tool verifies the rule after reloading Google Tasks. Time, end conditions, and one-off occurrence edits are outside this tool’s inputs.

To make an existing one-off task repeat in place, pass `{"title":"Water the plants","convert_if_not_recurring":true,"weekdays":["Friday"]}` to the update tool. To stop future occurrences, pass `{"title":"Water the plants","frequency":"none"}`. Google keeps the active task and marks its schedule as ended. Google requires a new task if you later want that stopped series to repeat again. The tool uses the native controls available for the selected task.

To delete an entire series, call `google_tasks_delete_recurring_task` with the exact title, for example `{"title":"Review budget"}`. It checks the active occurrence, the configured list, and Google's repeating-task confirmation before deleting all past and future occurrences. If several visible active tasks share the title, give the intended series a unique title first. The recurring-task tools share one Chromium session limit.

## Quick start

Requires Node.js 20 or newer.

From npm:

```bash
npm install -g @girmmy/google-tasks-mcp-server
```

Or don't install it at all and let your MCP client run it via `npx` (see [step 4](#4-run-it)).

Or from source:

```bash
git clone https://github.com/girmmy/google-tasks-mcp-server.git
cd google-tasks-mcp-server
npm install
npm run build
```

Either way, follow Setup below to create your own Google OAuth credentials and authorize. There's no shared or hosted version of this, it talks directly to your own Google account.

## Setup

### 1. Create a Google Cloud OAuth client

Each user needs their own OAuth client. It's not something that can be shared, since anyone using your client secret could impersonate your app (though they'd still need each individual user's own consent).

1. Go to the [Google Cloud Console](https://console.cloud.google.com/), create (or pick) a project.
2. APIs & Services → Library → enable the Google Tasks API.
3. APIs & Services → OAuth consent screen (Google now calls this "Google Auth Platform"):
   - User type: External is fine for personal use.
   - Fill in app name and your email for support/contact.
   - Under Audience → Test users, add your own Google account. While the app is in "Testing" status only listed test users can authorize it, which is fine for running this yourself.
4. Clients → Create Client → Application type Desktop app. Create it.
5. Grab the client ID and client secret, either via "Download JSON" right after creation or from the client's detail page later. Google's console won't show a secret's plaintext again once you navigate away, only download or regenerate it, so if you lose it just add a new secret instead of hunting for the old one.
6. Save that file. By default this server looks for it at:
   `~/.config/google-tasks-mcp-server/client_secret.json`
   (override the path with the `GOOGLE_TASKS_CLIENT_SECRET` env var, useful if you'd rather keep it inside the project directory, e.g. `./credentials/client_secret.json`. `credentials/` is already gitignored.)

The file should look like:

```json
{
  "installed": {
    "client_id": "YOUR_CLIENT_ID.apps.googleusercontent.com",
    "client_secret": "YOUR_CLIENT_SECRET",
    "auth_uri": "https://accounts.google.com/o/oauth2/auth",
    "token_uri": "https://oauth2.googleapis.com/token",
    "redirect_uris": ["http://localhost"]
  }
}
```

### 2. Install

From npm (nothing to build):

```bash
npm install -g @girmmy/google-tasks-mcp-server
```

From source:

```bash
npm install
npm run build
```

### 3. Authorize (one-time)

If you installed from npm:

```bash
google-tasks-mcp-auth
# or without installing anything:
npx -y -p @girmmy/google-tasks-mcp-server google-tasks-mcp-auth
```

From source:

```bash
npm run auth
# or, if your client secret lives at a custom path:
GOOGLE_TASKS_CLIENT_SECRET=./credentials/client_secret.json npm run auth
```

This prints a Google consent URL and tries to open it in your default browser. Sign in, grant access, and it redirects back to a short-lived local server on `http://127.0.0.1:53682`. The token gets cached to `~/.config/google-tasks-mcp-server/token.json` (override with `GOOGLE_TASKS_TOKEN_PATH`) and refreshed automatically from then on, so you shouldn't need to run this again unless you revoke access.

Run this on the same machine and in the same regular terminal you'll actually use day to day. See Troubleshooting below if you're running it from a container, VM, or sandboxed shell where `localhost` doesn't map back to your browser.

### 4. Run it

```bash
npm start
```

Or wire it into an MCP client. For Claude Desktop / Claude Code, add to your MCP config (usually `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS).

Using npm, with your client secret at the default `~/.config/...` path, this is the whole config:

```json
{
  "mcpServers": {
    "google-tasks": {
      "command": "npx",
      "args": ["-y", "@girmmy/google-tasks-mcp-server"]
    }
  }
}
```

Or pointing at a source checkout:

```json
{
  "mcpServers": {
    "google-tasks": {
      "command": "node",
      "args": ["/absolute/path/to/google-tasks-mcp-server/dist/index.js"],
      "env": {
        "GOOGLE_TASKS_CLIENT_SECRET": "/absolute/path/to/google-tasks-mcp-server/credentials/client_secret.json"
      }
    }
  }
}
```

Omit the `env` block if you saved your client secret at the default `~/.config/...` path. Fully quit and reopen your MCP client afterward.

### Codex

Codex uses TOML rather than JSON. Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.google-tasks]
command = "npx"
args = ["-y", "@girmmy/google-tasks-mcp-server"]
startup_timeout_sec = 60
```

Or let the CLI write it for you:

```bash
codex mcp add google-tasks -- npx -y @girmmy/google-tasks-mcp-server
```

Raise `startup_timeout_sec` if the first launch times out. A cold `npx` downloads the
package before the server can answer `initialize`, and Codex's default allowance is short
enough that this sometimes trips on the first run only.

If your client secret isn't at the default path, add:

```toml
[mcp_servers.google-tasks.env]
GOOGLE_TASKS_CLIENT_SECRET = "/absolute/path/to/client_secret.json"
```

Check it registered with `codex mcp list`. Authorization is the same one-time
`google-tasks-mcp-auth` step as everywhere else — run it in a normal terminal, not inside
Codex, since it needs to open a browser and catch a loopback redirect.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `GOOGLE_TASKS_CLIENT_SECRET` | `~/.config/google-tasks-mcp-server/client_secret.json` | Path to the downloaded OAuth client JSON |
| `GOOGLE_TASKS_TOKEN_PATH` | `~/.config/google-tasks-mcp-server/token.json` | Path where the cached OAuth token is stored |
| `GOOGLE_TASKS_OAUTH_PORT` | `53682` | Loopback port used only during `npm run auth` |

## Security notes

- The client secret and cached token are plain files on disk (mode `0600` for the token). Never commit them (`.gitignore` already excludes `client_secret*.json`, `token.json`, `credentials/`).
- The server requests the full `https://www.googleapis.com/auth/tasks` scope (read/write). For read-only access, edit `TASKS_SCOPE` in `src/constants.ts` to `.../auth/tasks.readonly` before running `npm run auth`. Write tools will then fail with a 403 from Google, which is expected.
- Tool annotations mark deletion/clear operations as `destructiveHint: true` so MCP clients can warn or gate on them.
- Nothing here talks to any server but Google's own APIs and, during `npm run auth`, a local loopback listener. No third-party backend involved.

### Reauthorize the Mac mini from the paired laptop

Run `tasks-reauth` on the laptop to check both the Tasks API and the recurring-task
browser. The launcher opens sign-in for each session that needs attention.
`tasks-reauth --all` does the same thing. Use `tasks-reauth --check` to check both
without prompting.

For API authorization alone, run `tasks-reauth --api` (also available as
`--oauth`). Open the printed Google link on the laptop and leave the terminal
open until the running server confirms it can read your task lists.

The Python 3 launcher reads the Git-ignored `config.json` in the laptop checkout
even when invoked from another directory. Set `sshHost` to your existing SSH
alias. Include `identityFile` if you want the launcher to select a specific key.

```json
{
  "sshHost": "my-tasks-server",
  "identityFile": "~/.ssh/id_ed25519_tasks"
}
```

To install, symlink `scripts/tasks-reauth` into a directory on your PATH.
For example, from the checkout root, run
`ln -s "$PWD/scripts/tasks-reauth" ~/.local/bin/tasks-reauth`.
The remote helper uses the checkout's `credentials/` directory. The systemd tunnel service owns a private
runtime directory for its verification socket. Its drop-in is in
`scripts/tasks-reauth.conf`.

For recurring tasks, run `tasks-reauth --browser` in a laptop terminal with a
working X11 display (for example, WSLg). SSH forwards the Mac mini's Chromium
window to the laptop. Sign in to the displayed account and close the window when
your tasks appear. The command reopens the same profile headlessly and checks
the account and Tasks page using the recurring-task tool's browser settings.

Use `tasks-reauth --api --check` or `tasks-reauth --browser --check` to check
one session. All check-only modes work without X11.

## Troubleshooting

**`npm run auth` opens a URL, I click Allow, and it just hangs.**
The process running `npm run auth` isn't on the same machine/network as the browser you're clicking Allow in. Common if you're running the server inside a container, remote dev environment, or sandboxed shell that isolates `localhost`. Fix: run `npm run auth` directly in a normal local terminal on the machine whose browser you're using.

**`Error [TransformError] ... You installed esbuild for another platform`**
Your `node_modules` was installed on a different OS/architecture than you're running on now, e.g. copied from a Docker container or a different machine. Fix: `rm -rf node_modules package-lock.json && npm install`.

**`Authorization failed: invalid_client`**
Your `client_secret.json` has the wrong client secret in it, usually from copy-pasting it by hand instead of downloading it directly. Go back to Google Cloud Console, add a fresh client secret, download or copy it directly, and update your `client_secret.json`.

**Server exits immediately with "No cached Google Tasks token found"**
You haven't authorized yet, or the flow didn't finish. Run `google-tasks-mcp-auth` (npm install) or `npm run auth` (source checkout) before starting the server.

## Development

```bash
npm run dev     # run directly from TypeScript with auto-reload
npm run build   # type-check and compile to dist/
```

Test with the [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```

## Contributing

Issues and PRs welcome. This covers the full Tasks API surface but hasn't been tested across every edge case, so if you hit a bug or want a feature, open an issue.

## License

MIT, see [LICENSE](LICENSE).
