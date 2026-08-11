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
import { findExecutable } from "../utils/cli.js";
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

// The single most common real-world "mermaid is installed but diagrams
// still don't render" report: `npm i -g @mermaid-js/mermaid-cli` installs
// the `mmdc` CLI itself (so checkMermaidCli() below reports it as
// available — it genuinely is), but mmdc drives Puppeteer, which needs its
// *own* separate ~200MB Chromium download that a global/CI/sandboxed
// install frequently fails to fetch silently (network restrictions, a
// non-interactive postinstall, `PUPPETEER_SKIP_DOWNLOAD`, …). `mmdc
// --version` doesn't touch the browser at all, so that gap is invisible
// until the first real render, where it surfaces as an opaque Puppeteer
// stack trace. Recognize that specific failure so the warning names the
// real cause and the real fix, and try a system-installed Chrome/Chromium
// as a fallback before giving up.
const MISSING_BROWSER_RE = /could not find (chrome(-headless-shell)?|chromium|expected browser)|browser was not found|failed to launch the browser process/i;

const CHROME_ENV_VARS = ["PUPPETEER_EXECUTABLE_PATH", "CHROME_PATH", "CHROMIUM_PATH"];
const CHROME_COMMANDS = ["google-chrome-stable", "google-chrome", "chromium-browser", "chromium", "chrome"];
const CHROME_PATHS = [
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

let systemChromePath; // cached: string | null | undefined (not yet looked up)

/**
 * Best-effort search for a Chrome/Chromium binary already on the machine,
 * so a missing Puppeteer-managed browser doesn't have to be a hard failure
 * when the user has a regular browser install to point at instead. Resolved
 * to an absolute path (see findExecutable's doc comment) because Puppeteer's
 * `executablePath` does its own `existsSync()` check — it does NOT search
 * PATH itself, so a bare command name like "chromium" would fail that check
 * even though it runs fine from a shell.
 */
function findSystemChrome() {
  if (systemChromePath !== undefined) return systemChromePath;
  return (systemChromePath = findExecutable({ envVars: CHROME_ENV_VARS, paths: CHROME_PATHS, commands: CHROME_COMMANDS }));
}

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

function writePuppeteerConfig(dir, executablePath) {
  const configPath = join(dir, "puppeteer-config.json");
  const config = { args: ["--no-sandbox", "--disable-setuid-sandbox"] };
  if (executablePath) config.executablePath = executablePath;
  writeFileSync(configPath, JSON.stringify(config), "utf8");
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

function renderWithCli(code, background, themeVariables, executablePath) {
  const workDir = mkdtempSync(join(tmpdir(), "slidecraft-mmd-"));
  const inFile = join(workDir, "diagram.mmd");
  const outFile = join(workDir, "diagram.png");
  const puppeteerConfig = writePuppeteerConfig(workDir, executablePath);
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
  let executablePath = null;
  let triedSystemChrome = false;
  for (let attempt = 0; attempt <= MERMAID_RENDER_RETRIES && !result; attempt++) {
    const outcome = renderWithCli(code, background, themeVariables, executablePath);
    if (outcome.data) {
      result = outcome.data;
      break;
    }

    lastDetail = outcome.detail;

    // Puppeteer's own bundled Chromium is missing — mmdc is installed and
    // working, it's just missing the ~200MB browser it drives. Before
    // giving up, try a Chrome/Chromium already on the machine instead of
    // burning the normal retry budget on the exact same failure twice.
    if (!triedSystemChrome && MISSING_BROWSER_RE.test(lastDetail)) {
      triedSystemChrome = true;
      const chrome = findSystemChrome();
      if (chrome) {
        logger.verbose(`Mermaid: Puppeteer's Chromium is missing, retrying with system browser at "${chrome}"`);
        executablePath = chrome;
        attempt--; // this attempt doesn't count against the normal retry budget
        continue;
      }
    }

    if (attempt < MERMAID_RENDER_RETRIES) {
      logger.verbose(`Mermaid render attempt ${attempt + 1} failed, retrying: ${outcome.detail}`);
    }
  }

  if (!result && MISSING_BROWSER_RE.test(lastDetail)) {
    logger.warn(
      `Mermaid render failed: Puppeteer's headless Chromium is not installed${triedSystemChrome && executablePath ? ` (and the system browser at "${executablePath}" couldn't render it either)` : ""}. ` +
      `Fix with "npx puppeteer browsers install chrome-headless-shell", or point PUPPETEER_EXECUTABLE_PATH at an existing Chrome/Chromium install.`,
    );
    result = await renderPlaceholder({
      label: "Mermaid",
      reason: "Puppeteer's headless Chromium is not installed",
      installHint: 'npx puppeteer browsers install chrome-headless-shell',
      firstLine: code.split("\n")[0],
      background,
    });
  } else if (!result && executablePath?.includes("/snap/") && /ERR_ACCESS_DENIED/i.test(lastDetail)) {
    // Ubuntu's default `chromium` is a snap package, and snap's own sandbox
    // — separate from Puppeteer's `--no-sandbox` flag, which doesn't touch
    // it — routinely blocks headless Chromium from navigating to a local
    // file:// URL at all, which is exactly how mmdc loads its rendering
    // page. This is common enough (it's the default browser on stock
    // Ubuntu) to name directly rather than surface as a raw ERR_ACCESS_DENIED.
    logger.warn(
      `Mermaid render failed: the system Chromium at "${executablePath}" is a snap package, whose sandbox blocks headless local-file access. ` +
      `Fix with "npx puppeteer browsers install chrome-headless-shell", or install a non-snap Chrome/Chromium (e.g. "apt install chromium-browser" from a non-snap repo, or download Google Chrome directly).`,
    );
    result = await renderPlaceholder({
      label: "Mermaid",
      reason: "system Chromium is a snap package (sandboxed, blocks headless rendering)",
      installHint: 'npx puppeteer browsers install chrome-headless-shell',
      firstLine: code.split("\n")[0],
      background,
    });
  } else if (!result) {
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
