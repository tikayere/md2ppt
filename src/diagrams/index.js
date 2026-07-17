// Mermaid diagram renderer
//
// Renders Mermaid code blocks to PNG using the mermaid-cli (`mmdc`) tool, which
// drives a headless Chrome/Chromium instance via Puppeteer. If `mmdc` is not
// installed, or the headless browser cannot launch, we fall back to a
// descriptive placeholder graphic instead of the raw diagram.
//
// IMPORTANT: pptxgenjs cannot embed SVG images when running under Node.js —
// its SVG code path only works in a browser (it rasterizes SVG → PNG via an
// HTML5 <canvas>, which doesn't exist in Node). Any SVG handed to
// `slide.addImage()` under Node silently becomes pptxgenjs's built-in
// "broken image" icon. Every image this module returns must therefore be a
// real PNG, produced by `sharp` when necessary — see `renderPlaceholder()`.

import { spawnSync } from "child_process";
import {
  writeFileSync,
  readFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import sharp from "sharp";
import { logger } from "../utils/logger.js";

// mmdc drives a full headless Chrome via Puppeteer. The *first* invocation
// in a process/session frequently has to cold-start that browser (locating
// the binary, warming font caches, etc.), which alone can take 15-30s on a
// modest machine — comfortably longer than this module's old 20s timeout.
// That mismatch is the most common cause of "some diagrams render, some
// don't": the first diagram in a deck would time out while later ones (with
// Chrome already warm) would succeed. A generous timeout plus one retry
// closes that gap.
const MERMAID_RENDER_TIMEOUT_MS = 60000;
const MERMAID_RENDER_RETRIES = 1;
const MERMAID_SCALE = 2; // supersample for crisp rendering on large screens/projectors

let mermaidCliStatus = null; // cached: { available: boolean, reason?: string }

// Renders are pure functions of (code, background/theme options) — cache
// them so repeated identical diagrams (or `--watch` rebuilds that touch an
// unrelated slide) don't re-pay the mmdc/Chrome cost.
const renderCache = new Map();

/**
 * Checks whether the `mmdc` (mermaid-cli) binary is installed and runnable.
 * Result is cached for the lifetime of the process — which is exactly why
 * this needs its own retry: a single transient hiccup (a slow shell spawn,
 * an antivirus scan of a freshly-resolved shim, …) on this one check would
 * otherwise poison every diagram in the deck with the "unavailable"
 * placeholder, even though `mmdc` is perfectly installed.
 */
function checkMermaidCli() {
  if (mermaidCliStatus !== null) return mermaidCliStatus;

  let result = runMmdc(["--version"], 10000);
  if (result.error || result.status !== 0) {
    result = runMmdc(["--version"], 10000); // one retry before giving up
  }

  if (result.error) {
    mermaidCliStatus = {
      available: false,
      reason: `mmdc not found on PATH (${result.error.code || result.error.message})`,
    };
  } else if (result.status !== 0) {
    mermaidCliStatus = {
      available: false,
      reason: `mmdc --version exited with code ${result.status}`,
    };
  } else {
    mermaidCliStatus = { available: true };
  }

  return mermaidCliStatus;
}

/**
 * Runs `mmdc` with the given args, cross-platform. `mmdc` on Windows is a
 * `.cmd` shim, which Windows can only execute through a shell (spawning it
 * directly without one fails with EINVAL) — so `shell: true` is required
 * there; macOS/Linux don't need it but tolerate it fine.
 *
 * Node's `spawnSync(cmd, argsArray, { shell: true })` form is deprecated
 * (DEP0190) because the shell doesn't escape array-style args, so the full
 * command line is built and quoted here instead, then passed as a single
 * string.
 */
function runMmdc(args, timeout) {
  const cmdLine = ["mmdc", ...args.map(quoteShellArg)].join(" ");
  return spawnSync(cmdLine, {
    encoding: "utf8",
    timeout,
    shell: true,
    windowsHide: true,
  });
}

function quoteShellArg(arg) {
  const str = String(arg);
  if (/^[A-Za-z0-9_.:\\/-]+$/.test(str)) return str;
  return `"${str.replace(/"/g, '\\"')}"`;
}

// mmdc failures are typically a Node/Puppeteer exception: a descriptive
// "Error: <message>" line near the top of stderr, followed by a long
// "at ..." call-stack. Grabbing the LAST few lines (as a naive
// "tail of the output" approach would) almost always gets pure stack-trace
// noise instead of that actual message — e.g. "at async CdpPage.$eval
// (.../Page.js:456:20)" tells a user nothing actionable. This prefers the
// real error line if one is present.
function extractErrorDetail(output) {
  const lines = output.trim().split("\n").map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return "";
  const errorLine = lines.find(l => /error[:\s]/i.test(l) && !l.startsWith("at "));
  return errorLine || lines.slice(0, 4).join(" ");
}

/**
 * Builds a temporary Puppeteer config file that disables the Chrome sandbox.
 * The sandbox requires certain kernel privileges that are unavailable when
 * running as root (the default user in most Docker/CI containers), which is
 * one of the most common reasons `mmdc` silently fails to launch Chrome in
 * automated pipelines. Passing these flags is a no-op — and harmless — on
 * normal developer machines.
 */
function writePuppeteerConfig(dir) {
  const configPath = join(dir, "puppeteer-config.json");
  writeFileSync(
    configPath,
    JSON.stringify({ args: ["--no-sandbox", "--disable-setuid-sandbox"] }),
    "utf8",
  );
  return configPath;
}

/**
 * Builds a Mermaid config file driving the "base" theme entirely via
 * `themeVariables`, so every rendered diagram picks up the host
 * presentation's own font and accent/background colors instead of always
 * looking like a plain white-background default-theme box dropped onto a
 * themed slide. `base` is mermaid's fully-customizable theme — the named
 * ones (`default`, `dark`, `neutral`, …) only partially honor overrides.
 *
 * NOTE: `base` must be set here, in the config file's own `theme` key —
 * mmdc's `-t/--theme` *CLI flag* validates against a fixed allow-list
 * (`default`, `forest`, `dark`, `neutral`) and rejects `base` outright, even
 * though the underlying mermaid engine supports it fine via config.
 */
function writeMermaidConfig(dir, themeVariables) {
  const configPath = join(dir, "mermaid-config.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      theme: "base",
      themeVariables,
    }),
    "utf8",
  );
  return configPath;
}

// Rough size hints per diagram type so e.g. a pie chart isn't forced into
// the same wide letterbox as a flowchart, and a sequence diagram gets the
// extra vertical room its lifelines need.
function guessDimensions(code) {
  const firstWord = (code.trim().split(/\s/)[0] || "").toLowerCase();
  if (firstWord === "pie") return { width: 900, height: 900 };
  if (firstWord.startsWith("sequencediagram")) return { width: 1100, height: 900 };
  if (firstWord === "gantt") return { width: 1600, height: 900 };
  if (firstWord.startsWith("gitgraph")) return { width: 1400, height: 700 };
  if (firstWord.startsWith("mindmap")) return { width: 1300, height: 1000 };
  return { width: 1300, height: 800 };
}

/**
 * Renders a Mermaid diagram code string to a base64-encoded PNG data URI
 * (format: `image/png;base64,<data>`), suitable for `pptxgenjs.addImage()`.
 *
 * @param {string} code - Raw Mermaid diagram source.
 * @param {object} [opts]
 * @param {string} [opts.background] - Hex/CSS background color to match the
 *   slide it will sit on, so the diagram doesn't look like a pasted-in white
 *   rectangle on dark or tinted themes.
 * @param {object} [opts.themeVariables] - Mermaid `themeVariables` overrides
 *   (fed into the "base" theme) for accent-color/font consistency with the
 *   presentation theme.
 *
 * Falls back to a descriptive placeholder graphic — still a real PNG — when
 * `mmdc` is unavailable or fails to render, and logs the reason so the
 * failure is visible instead of silently producing a placeholder.
 */
export async function renderMermaid(code, opts = {}) {
  const background = opts.background || "white";
  const themeVariables = opts.themeVariables || {};
  const cacheKey = JSON.stringify({ code, background, themeVariables });
  if (renderCache.has(cacheKey)) return renderCache.get(cacheKey);

  const status = checkMermaidCli();

  if (!status.available) {
    logger.warn(
      `Mermaid diagram skipped: ${status.reason}. Install with "npm i -g @mermaid-js/mermaid-cli".`,
    );
    const result = await renderPlaceholder(code, status.reason, background);
    renderCache.set(cacheKey, result);
    return result;
  }

  let result = null;
  let lastDetail = "";
  for (let attempt = 0; attempt <= MERMAID_RENDER_RETRIES && !result; attempt++) {
    const outcome = renderWithCli(code, background, themeVariables);
    if (outcome.data) {
      result = outcome.data;
    } else {
      lastDetail = outcome.detail;
      if (attempt < MERMAID_RENDER_RETRIES) {
        logger.verbose(`Mermaid render attempt ${attempt + 1} failed, retrying: ${outcome.detail}`);
      }
    }
  }

  if (!result) {
    logger.warn(`Mermaid render failed after retry: ${lastDetail}`);
    result = await renderPlaceholder(code, lastDetail || "mmdc failed to render this diagram", background);
  }

  renderCache.set(cacheKey, result);
  return result;
}

function renderWithCli(code, background, themeVariables) {
  const workDir = mkdtempSync(join(tmpdir(), "md2ppt-mmd-"));
  const inFile = join(workDir, "diagram.mmd");
  const outFile = join(workDir, "diagram.png");
  const puppeteerConfig = writePuppeteerConfig(workDir);
  const mermaidConfig = writeMermaidConfig(workDir, themeVariables);
  const { width, height } = guessDimensions(code);

  try {
    writeFileSync(inFile, code, "utf8");

    const result = runMmdc(
      [
        "-i", inFile,
        "-o", outFile,
        "-b", background,
        "-c", mermaidConfig,
        "-s", String(MERMAID_SCALE),
        "--width", String(width),
        "--height", String(height),
        "-p", puppeteerConfig,
        "-q",
      ],
      MERMAID_RENDER_TIMEOUT_MS,
    );

    if (existsSync(outFile)) {
      const buf = readFileSync(outFile);
      return { data: `image/png;base64,${buf.toString("base64")}` };
    }

    if (result.error) {
      return { detail: `${result.error.code || result.error.message}${result.signal === "SIGTERM" ? " (timed out)" : ""}` };
    }

    const detail = extractErrorDetail(result.stderr || result.stdout || "") || `exit code ${result.status}`;
    return { detail };
  } catch (err) {
    return { detail: err.message };
  } finally {
    try {
      rmSync(workDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * Builds a descriptive "diagram unavailable" graphic and rasterizes it to
 * PNG via sharp. Returning raw SVG here would silently break in Node
 * pptxgenjs (see module header comment).
 */
async function renderPlaceholder(code, reason, background) {
  const firstLine = code.split("\n")[0].trim();
  const type = firstLine.split(/\s/)[0] || "diagram";
  const label = type.charAt(0).toUpperCase() + type.slice(1);
  const bg = /^#?[0-9a-f]{3,8}$/i.test(background) ? `#${background.replace('#','')}` : '#F0F9FF';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="450" viewBox="0 0 1200 450">
  <rect width="1200" height="450" fill="${bg}" rx="18"/>
  <rect x="2" y="2" width="1196" height="446" fill="none" stroke="#0EA5E9" stroke-width="3" rx="16"/>
  <text x="600" y="150" text-anchor="middle" font-family="Arial" font-size="72" fill="#0EA5E9" opacity="0.4">&#11041;</text>
  <text x="600" y="240" text-anchor="middle" font-family="Arial" font-size="27" font-weight="bold" fill="#0369A1">${escSvg(label)} diagram could not be rendered</text>
  <text x="600" y="285" text-anchor="middle" font-family="Arial" font-size="18" fill="#64748B">${escSvg(reason || "mermaid-cli (mmdc) is required to render diagrams")}</text>
  <text x="600" y="315" text-anchor="middle" font-family="Arial" font-size="16" fill="#94A3B8">npm i -g @mermaid-js/mermaid-cli</text>
  <text x="600" y="360" text-anchor="middle" font-family="Arial" font-size="15" fill="#94A3B8">${escSvg(firstLine.slice(0, 90))}</text>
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
