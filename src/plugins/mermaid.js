// Mermaid diagram plugin.
//
// Renders Mermaid code blocks to PNG using the mermaid-cli (`mmdc`) tool,
// which drives a headless Chrome/Chromium instance via Puppeteer. If `mmdc`
// is not installed, or the headless browser cannot launch, falls back to a
// descriptive placeholder graphic instead of the raw diagram.
//
// IMPORTANT: pptxgenjs cannot embed SVG images when running under Node.js —
// its SVG code path only works in a browser (it rasterizes SVG → PNG via an
// HTML5 <canvas>, which doesn't exist in Node). Any SVG handed to
// `slide.addImage()` under Node silently becomes pptxgenjs's built-in
// "broken image" icon. Every image this module returns must therefore be a
// real PNG, produced by `sharp` when necessary — see `renderPlaceholder()`
// in src/plugins/shell.js.

import { spawnSync } from "child_process";
import { writeFileSync, readFileSync, existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { logger } from "../utils/logger.js";
import { renderPlaceholder } from "./shell.js";

// mmdc drives a full headless Chrome via Puppeteer. The *first* invocation
// in a process/session frequently has to cold-start that browser (locating
// the binary, warming font caches, etc.), which alone can take 15-30s on a
// modest machine — comfortably longer than a short timeout. That mismatch
// is the most common cause of "some diagrams render, some don't": the
// first diagram in a deck would time out while later ones (with Chrome
// already warm) would succeed. A generous timeout plus one retry closes
// that gap.
const MERMAID_RENDER_TIMEOUT_MS = 60000;
const MERMAID_RENDER_RETRIES = 1;
const MERMAID_SCALE = 2; // supersample for crisp rendering on large screens/projectors

let mermaidCliStatus = null; // cached: { available: boolean, reason?: string }
const renderCache = new Map();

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
    mermaidCliStatus = { available: false, reason: `mmdc --version exited with code ${result.status}` };
  } else {
    mermaidCliStatus = { available: true };
  }

  return mermaidCliStatus;
}

// `mmdc` on Windows is a `.cmd` shim, which Windows can only execute through
// a shell (spawning it directly without one fails with EINVAL) — so
// `shell: true` is required there; macOS/Linux don't need it but tolerate
// it fine. `spawnSync(cmd, argsArray, { shell: true })` is deprecated
// (DEP0190, doesn't escape array-style args under a shell), so the full
// command line is built and quoted here instead.
function runMmdc(args, timeout) {
  const cmdLine = ["mmdc", ...args.map(quoteShellArg)].join(" ");
  return spawnSync(cmdLine, { encoding: "utf8", timeout, shell: true, windowsHide: true });
}

function quoteShellArg(arg) {
  const str = String(arg);
  if (/^[A-Za-z0-9_.:\\/-]+$/.test(str)) return str;
  return `"${str.replace(/"/g, '\\"')}"`;
}

function extractErrorDetail(output) {
  const lines = output.trim().split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return "";
  const errorLine = lines.find((l) => /error[:\s]/i.test(l) && !l.startsWith("at "));
  return errorLine || lines.slice(0, 4).join(" ");
}

function writePuppeteerConfig(dir) {
  const configPath = join(dir, "puppeteer-config.json");
  writeFileSync(configPath, JSON.stringify({ args: ["--no-sandbox", "--disable-setuid-sandbox"] }), "utf8");
  return configPath;
}

// NOTE: `base` must be set in the config file's own `theme` key — mmdc's
// `-t/--theme` *CLI flag* validates against a fixed allow-list (`default`,
// `forest`, `dark`, `neutral`) and rejects `base` outright, even though the
// underlying mermaid engine supports it fine via config. `base` is mermaid's
// fully-customizable theme, so every rendered diagram picks up the host
// presentation's own font/accent/background instead of a default white box.
function writeMermaidConfig(dir, themeVariables) {
  const configPath = join(dir, "mermaid-config.json");
  writeFileSync(configPath, JSON.stringify({ theme: "base", themeVariables }), "utf8");
  return configPath;
}

function guessDimensions(code) {
  const firstWord = (code.trim().split(/\s/)[0] || "").toLowerCase();
  if (firstWord === "pie") return { width: 900, height: 900 };
  if (firstWord.startsWith("sequencediagram")) return { width: 1100, height: 900 };
  if (firstWord === "gantt") return { width: 1600, height: 900 };
  if (firstWord.startsWith("gitgraph")) return { width: 1400, height: 700 };
  if (firstWord.startsWith("mindmap")) return { width: 1300, height: 1000 };
  return { width: 1300, height: 800 };
}

function renderWithCli(code, background, themeVariables) {
  const workDir = mkdtempSync(join(tmpdir(), "slidecraft-mmd-"));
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

// Builds Mermaid `themeVariables` from the active presentation theme so
// every rendered diagram picks up the deck's own font, accent color, and
// background instead of a plain white-background default-theme box.
function buildMermaidThemeVariables(theme) {
  const c = theme.colors;
  return {
    fontFamily: theme.fonts.body,
    background: `#${c.background}`,
    primaryColor: `#${c.accentLight}`,
    primaryTextColor: `#${c.body}`,
    primaryBorderColor: `#${c.accent}`,
    secondaryColor: `#${c.accentLight}`,
    tertiaryColor: `#${c.background}`,
    lineColor: `#${c.accent}`,
    textColor: `#${c.body}`,
    titleColor: `#${c.title}`,
    mainBkg: `#${c.accentLight}`,
    nodeTextColor: `#${c.body}`,
    nodeBorder: `#${c.accent}`,
    clusterBkg: `#${c.accentLight}`,
    clusterBorder: `#${c.accent}`,
    edgeLabelBackground: `#${c.background}`,
    actorBkg: `#${c.accentLight}`,
    actorBorder: `#${c.accent}`,
    actorTextColor: `#${c.body}`,
    actorLineColor: `#${c.accent}`,
    signalColor: `#${c.body}`,
    signalTextColor: `#${c.body}`,
    labelBoxBkgColor: `#${c.accentLight}`,
    labelBoxBorderColor: `#${c.accent}`,
    labelTextColor: `#${c.body}`,
    noteBkgColor: `#${c.calloutInfo}`,
    noteBorderColor: `#${c.calloutInfoBorder}`,
    noteTextColor: `#${c.body}`,
    pie1: `#${c.accent}`,
    pie2: `#${c.accentLight}`,
    pieOuterStrokeColor: `#${c.accent}`,
    pieTitleTextColor: `#${c.title}`,
    pieSectionTextColor: `#${c.body}`,
    pieOpacity: "1",
  };
}

/**
 * Renders a Mermaid diagram to a base64-encoded PNG data URI
 * (`image/png;base64,<data>`), suitable for `pptxgenjs.addImage()`.
 * Falls back to a descriptive placeholder graphic when `mmdc` is
 * unavailable or fails, and logs the reason so the failure is visible.
 */
async function render(code, theme) {
  const background = `#${theme.colors.background}`;
  const themeVariables = buildMermaidThemeVariables(theme);
  const cacheKey = JSON.stringify({ code, background, themeVariables });
  if (renderCache.has(cacheKey)) return renderCache.get(cacheKey);

  const status = checkMermaidCli();

  if (!status.available) {
    logger.warn(`Mermaid diagram skipped: ${status.reason}. Install with "npm i -g @mermaid-js/mermaid-cli".`);
    const result = await renderPlaceholder({
      label: "Mermaid",
      reason: status.reason,
      installHint: "npm i -g @mermaid-js/mermaid-cli",
      firstLine: code.split("\n")[0],
      background,
    });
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
    result = await renderPlaceholder({
      label: "Mermaid",
      reason: lastDetail || "mmdc failed to render this diagram",
      installHint: "npm i -g @mermaid-js/mermaid-cli",
      firstLine: code.split("\n")[0],
      background,
    });
  }

  renderCache.set(cacheKey, result);
  return result;
}

export const mermaidPlugin = {
  name: "mermaid",
  fenceLangs: ["mermaid"],
  render,
};
