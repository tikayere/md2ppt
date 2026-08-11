// Shared "find this executable on the machine" helpers for anything that
// shells out to an optional external tool — Mermaid's Puppeteer-driven
// Chrome/Chromium fallback (src/plugins/mermaid.js) and the slide preview
// feature's LibreOffice dependency (src/preview/index.js) both need the
// same env-var → known-path → PATH search, just with different candidate
// lists.

import { spawnSync } from "child_process";
import { existsSync } from "fs";

/**
 * Resolves `cmd` (a bare command name) to its absolute path via the shell's
 * own PATH search, or null if not found. Needed because some consumers of
 * the result (e.g. Puppeteer's `executablePath` option) do their own
 * `existsSync()` check rather than searching PATH themselves — a bare
 * command name that runs fine via a shell still fails that check unless
 * it's already been resolved to an absolute path.
 */
export function resolveOnPath(cmd) {
  const probe = process.platform === "win32" ? `where ${cmd}` : `command -v ${cmd}`;
  const result = spawnSync(probe, { timeout: 5000, encoding: "utf8", shell: true, windowsHide: true });
  if (result.error || result.status !== 0) return null;
  const first = String(result.stdout || "").split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return first || null;
}

/**
 * Best-effort search for a binary already on the machine: checks env vars
 * first (so a user can always point at a nonstandard install), then known
 * absolute install locations, then PATH via a `--version` probe (resolved
 * to an absolute path, per `resolveOnPath` above, so it's usable even by
 * callers that won't search PATH themselves). Returns the resolved path,
 * or null if none of the candidates panned out.
 */
// `versionFlag` matters: not every CLI accepts the obvious `--version` —
// poppler's `pdftoppm`, for one, has no long-option parsing at all and
// treats "--version" as a (nonexistent) input filename, exiting nonzero.
// A caller whose tool doesn't understand `--version` needs to say so
// explicitly rather than getting a false "not found".
export function findExecutable({ envVars = [], paths = [], commands = [], versionFlag = "--version" }) {
  for (const envVar of envVars) {
    const p = process.env[envVar];
    if (p && existsSync(p)) return p;
  }
  for (const p of paths) {
    if (existsSync(p)) return p;
  }
  for (const cmd of commands) {
    const result = spawnSync(`${cmd} ${versionFlag}`, { timeout: 5000, encoding: "utf8", shell: true, windowsHide: true });
    if (!result.error && result.status === 0) return resolveOnPath(cmd) || cmd;
  }
  return null;
}

/** Quotes `arg` for interpolation into a single shell command-line string
 * (used with `spawnSync(cmdLine, {shell:true})` — see mermaid.js/preview's
 * `runMmdc`-style helpers for why: passing an args array alongside
 * `shell:true` is deprecated (Node DEP0190) and doesn't escape anyway). */
export function quoteShellArg(arg) {
  const str = String(arg);
  if (/^[A-Za-z0-9_.:\\/-]+$/.test(str)) return str;
  return `"${str.replace(/"/g, '\\"')}"`;
}
