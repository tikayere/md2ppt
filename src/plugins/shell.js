// Shared helpers for diagram plugins that shell out to an external CLI
// (mermaid-cli, PlantUML, Graphviz, D2) — cross-platform process spawning,
// availability checks, and the "descriptive placeholder PNG" fallback used
// when a tool is missing or fails. Every plugin in src/plugins follows the
// same shape: check availability once (cached), try to render, fall back to
// a real (never SVG — see module header note in the old src/diagrams) PNG
// placeholder with a clear, actionable warning on failure.

import { spawnSync } from "child_process";
import sharp from "sharp";
import { logger } from "../utils/logger.js";

const availabilityCache = new Map();

/**
 * Runs `bin` with the given args, cross-platform. On Windows, CLI tools
 * installed as npm global shims (or .bat/.cmd wrappers, common for Java-
 * based tools like PlantUML) can only be executed through a shell — so the
 * full command line is built and quoted here and passed as one string via
 * `shell: true`, matching the approach already proven out for `mmdc` in the
 * original Mermaid integration.
 */
export function runCli(bin, args, { timeout = 30000, input } = {}) {
  const cmdLine = [bin, ...args.map(quoteShellArg)].join(" ");
  return spawnSync(cmdLine, {
    timeout,
    shell: true,
    windowsHide: true,
    input,
    encoding: null, // binary-safe stdout (PNG bytes), decode stderr manually below
    maxBuffer: 1024 * 1024 * 64,
  });
}

function quoteShellArg(arg) {
  const str = String(arg);
  if (/^[A-Za-z0-9_.:\\/-]+$/.test(str)) return str;
  return `"${str.replace(/"/g, '\\"')}"`;
}

/**
 * Checks (and caches, per binary name, for the process lifetime) whether a
 * CLI tool is installed and runnable via `bin <versionArgs>`.
 *
 * By default "available" means "exited 0", but that's not universally safe
 * to assume — PlantUML in particular exits non-zero from `-version` purely
 * because of an unrelated warning (see plantuml.js), so a tool can be fully
 * installed and working yet still get reported as missing. `isAvailable`
 * lets a caller override the success test with something that inspects the
 * actual output instead of trusting the exit code alone.
 */
export function checkCliAvailable(bin, versionArgs = ["--version"], { isAvailable } = {}) {
  if (availabilityCache.has(bin)) return availabilityCache.get(bin);

  const result = runCli(bin, versionArgs, { timeout: 10000 });
  let status;
  if (result.error) {
    status = { available: false, reason: `${bin} not found on PATH (${result.error.code || result.error.message})` };
  } else if (isAvailable ? !isAvailable(result) : result.status !== 0) {
    status = { available: false, reason: `${bin} ${versionArgs.join(" ")} exited with code ${result.status}` };
  } else {
    status = { available: true };
  }

  availabilityCache.set(bin, status);
  return status;
}

// Same "grab the real error line, not stack-trace noise" heuristic used by
// the original Mermaid integration.
export function extractErrorDetail(output) {
  const text = Buffer.isBuffer(output) ? output.toString("utf8") : String(output || "");
  const lines = text.trim().split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return "";
  const errorLine = lines.find((l) => /error[:\s]/i.test(l) && !l.startsWith("at "));
  return errorLine || lines.slice(0, 4).join(" ");
}

/**
 * Builds a descriptive "diagram unavailable" graphic and rasterizes it to
 * PNG via sharp — never returns raw SVG (pptxgenjs silently discards SVG
 * under Node; see the original src/diagrams module header for the full
 * story).
 */
export async function renderPlaceholder({ label, reason, installHint, firstLine, background }) {
  const bg = /^#?[0-9a-f]{3,8}$/i.test(background || "") ? `#${String(background).replace("#", "")}` : "#F0F9FF";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="450" viewBox="0 0 1200 450">
  <rect width="1200" height="450" fill="${bg}" rx="18"/>
  <rect x="2" y="2" width="1196" height="446" fill="none" stroke="#0EA5E9" stroke-width="3" rx="16"/>
  <text x="600" y="150" text-anchor="middle" font-family="Arial" font-size="72" fill="#0EA5E9" opacity="0.4">&#11041;</text>
  <text x="600" y="240" text-anchor="middle" font-family="Arial" font-size="27" font-weight="bold" fill="#0369A1">${escSvg(label)} diagram could not be rendered</text>
  <text x="600" y="285" text-anchor="middle" font-family="Arial" font-size="18" fill="#64748B">${escSvg(reason || "")}</text>
  <text x="600" y="315" text-anchor="middle" font-family="Arial" font-size="16" fill="#94A3B8">${escSvg(installHint || "")}</text>
  <text x="600" y="360" text-anchor="middle" font-family="Arial" font-size="15" fill="#94A3B8">${escSvg((firstLine || "").slice(0, 90))}</text>
</svg>`;

  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return `image/png;base64,${buf.toString("base64")}`;
}

function escSvg(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function logUnavailable(name, reason, installHint) {
  logger.warn(`${name} diagram skipped: ${reason}. ${installHint}`);
}
