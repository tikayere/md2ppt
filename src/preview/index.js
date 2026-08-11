// Renders a generated .pptx to per-slide PNGs for a quick look without
// opening PowerPoint/LibreOffice/Keynote — wired into `--preview` (see
// src/cli/index.js), which re-runs after every regenerate in `--watch`
// mode too, and the standalone `slidecraft preview <file.pptx>` command.
//
// Needs headless LibreOffice ("soffice"/"libreoffice") on the machine —
// there's no pure-JS way to rasterize a real .pptx (fonts, layout, master
// slides, etc. all need an actual rendering engine). Splitting the result
// into one PNG per slide additionally needs `pdftoppm` (part of
// poppler-utils, commonly already installed alongside PDF tooling); without
// it this still succeeds, just leaves the reader with one combined PDF
// instead of individual images (see `note` in the returned result).

import { spawnSync } from "child_process";
import { mkdtempSync, rmSync, readdirSync, existsSync, mkdirSync, copyFileSync } from "fs";
import { tmpdir } from "os";
import { join, basename, extname } from "path";
import { findExecutable, quoteShellArg } from "../utils/cli.js";

const SOFFICE_ENV_VARS = ["SLIDECRAFT_SOFFICE", "SOFFICE_PATH"];
const SOFFICE_COMMANDS = ["soffice", "libreoffice"];
const SOFFICE_PATHS = [
  "/usr/bin/soffice",
  "/usr/bin/libreoffice",
  "/snap/bin/libreoffice",
  "/opt/libreoffice/program/soffice",
  "/Applications/LibreOffice.app/Contents/MacOS/soffice",
  "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
  "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
];

let sofficePath; // cached: string | null | undefined (not yet looked up)
let pdftoppmPath; // cached: string | null | undefined

/** Best-effort search for a LibreOffice binary already on the machine. */
export function findSoffice() {
  if (sofficePath !== undefined) return sofficePath;
  return (sofficePath = findExecutable({ envVars: SOFFICE_ENV_VARS, paths: SOFFICE_PATHS, commands: SOFFICE_COMMANDS }));
}

function findPdftoppm() {
  if (pdftoppmPath !== undefined) return pdftoppmPath;
  // pdftoppm has no long-option parsing — "--version" is read as an input
  // filename and fails; "-v" is its actual version flag.
  return (pdftoppmPath = findExecutable({ commands: ["pdftoppm"], versionFlag: "-v" }));
}

/** Test-only: clears the cached soffice/pdftoppm lookups so a test file can
 * exercise more than one PATH/env-var scenario in the same process (the
 * lookups themselves cache, same as mermaid.js's `systemChromePath` —
 * there's no reason to re-probe the filesystem/PATH on every call in
 * normal use, but that's exactly what makes more than one scenario need
 * this in a test). */
export function _resetCacheForTests() {
  sofficePath = undefined;
  pdftoppmPath = undefined;
}

/** True if slide preview generation has any chance of working — cheap
 * enough to call before deciding whether to even attempt it. */
export function previewAvailable() {
  return !!findSoffice();
}

// Pads-or-not depending on total page count is a LibreOffice/poppler
// implementation detail; sort on the extracted page number instead of the
// raw filename so "slide-2.png" still sorts before "slide-10.png".
function byPageNumber(a, b) {
  const na = Number((a.match(/-(\d+)\.png$/) || [])[1] || 0);
  const nb = Number((b.match(/-(\d+)\.png$/) || [])[1] || 0);
  return na - nb;
}

/**
 * Converts `pptxPath` to per-slide PNGs (or, without `pdftoppm`, one
 * combined PDF) written into `outDir`.
 *
 * @returns {{ok: true, kind: "png"|"pdf", files: string[], note?: string} | {ok: false, reason: string}}
 */
export function renderPreview(pptxPath, outDir) {
  const soffice = findSoffice();
  if (!soffice) {
    return {
      ok: false,
      reason: 'LibreOffice ("soffice"/"libreoffice") not found on PATH. Install it (e.g. "apt install libreoffice-impress"), ' +
        "or point SLIDECRAFT_SOFFICE at its binary.",
    };
  }
  if (!existsSync(pptxPath)) {
    return { ok: false, reason: `"${pptxPath}" does not exist.` };
  }

  const workDir = mkdtempSync(join(tmpdir(), "slidecraft-preview-"));

  try {
    // LibreOffice's own "--convert-to png" only ever produces the *first*
    // slide — going through PDF first is the standard workaround to get
    // every slide out of a headless conversion.
    const convert = spawnSync(
      `${quoteShellArg(soffice)} --headless --convert-to pdf --outdir ${quoteShellArg(workDir)} ${quoteShellArg(pptxPath)}`,
      { encoding: "utf8", timeout: 120000, shell: true, windowsHide: true },
    );

    const stem = basename(pptxPath, extname(pptxPath));
    const pdfPath = join(workDir, `${stem}.pdf`);
    if (!existsSync(pdfPath)) {
      const detail = extractDetail(convert) || `exit code ${convert.status}`;
      return { ok: false, reason: `LibreOffice PDF conversion failed: ${detail}` };
    }

    mkdirSync(outDir, { recursive: true });

    const pdftoppm = findPdftoppm();
    if (!pdftoppm) {
      const dest = join(outDir, `${stem}.pdf`);
      copyFileSync(pdfPath, dest);
      return {
        ok: true,
        kind: "pdf",
        files: [dest],
        note: 'Install poppler-utils ("pdftoppm") to get individual per-slide PNGs instead of one combined PDF.',
      };
    }

    const prefix = join(workDir, "slide");
    const split = spawnSync(
      `${quoteShellArg(pdftoppm)} -png -r 110 ${quoteShellArg(pdfPath)} ${quoteShellArg(prefix)}`,
      { encoding: "utf8", timeout: 60000, shell: true, windowsHide: true },
    );
    const pngs = readdirSync(workDir).filter((f) => /^slide-\d+\.png$/.test(f)).sort(byPageNumber);
    if (pngs.length === 0) {
      const detail = extractDetail(split) || `exit code ${split.status}`;
      return { ok: false, reason: `pdftoppm produced no output: ${detail}` };
    }

    const files = pngs.map((f, i) => {
      const dest = join(outDir, `slide-${i + 1}.png`);
      copyFileSync(join(workDir, f), dest);
      return dest;
    });
    return { ok: true, kind: "png", files };
  } catch (err) {
    return { ok: false, reason: err.message };
  } finally {
    try {
      rmSync(workDir, { recursive: true, force: true });
    } catch {}
  }
}

function extractDetail(result) {
  if (result.error) return result.error.code || result.error.message;
  const lines = String(result.stderr || result.stdout || "").trim().split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.slice(-4).join(" ");
}
