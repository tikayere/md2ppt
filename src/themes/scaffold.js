// Theme-file authoring helpers behind `slidecraft theme init`/
// `slidecraft theme validate` (see src/cli/index.js).
//
// A hand-written `--theme-file` JSON is easy to get subtly wrong: a typo
// like "codeBackgorund" is silently swallowed by loadThemeFile's
// `{...base.colors, ...custom.colors}` spread (src/themes/index.js) — the
// file parses fine and just quietly does nothing, which is a hard bug to
// notice by eye. `theme init` scaffolds a file with every real key already
// filled in from a built-in theme, so there's nothing to name from
// scratch — you're only ever editing values on keys that already exist.
// `theme validate` catches the same class of mistake in a file someone
// hand-wrote or copied from an older/other version.
//
// See also schemas/theme.schema.json — a standalone JSON Schema covering
// the same shape, for editors/tools that want inline validation without
// installing slidecraft itself.

import fs from "fs";
import { THEMES, hasTheme } from "./index.js";

const TOP_LEVEL_KEYS = ["name", "displayName", "description", "extends", "colors", "fonts", "sizes", "spacing", "slideNumbers"];

/**
 * Writes a fully-populated theme JSON file to `outFile`, seeded from
 * `extendsName`'s actual values (default: "minimal") — every recognized
 * key already present, so there's nothing to misspell when scaffolding
 * from scratch.
 */
export function scaffoldTheme(outFile, extendsName = "minimal") {
  if (!hasTheme(extendsName)) {
    throw new Error(`Unknown theme "${extendsName}" to extend — one of: ${Object.keys(THEMES).join(", ")}`);
  }
  const base = THEMES[extendsName];
  const doc = {
    name: "my-theme",
    displayName: "My Theme",
    description: `Custom theme based on "${extendsName}"`,
    extends: extendsName,
    colors: { ...base.colors },
    fonts: { ...base.fonts },
    sizes: JSON.parse(JSON.stringify(base.sizes)),
    spacing: { ...base.spacing },
  };
  fs.writeFileSync(outFile, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
}

/**
 * Checks a theme JSON file's keys against the real theme shape (using the
 * `minimal` built-in theme as the reference key set — every built-in theme
 * shares the same shape). Returns a list of human-readable problem
 * strings; an empty list means no problems found. Only throws for
 * genuinely unreadable/unparseable JSON — a bad key is reported, not
 * fatal, so every problem in a file surfaces in one pass.
 */
export function validateThemeFile(filePath) {
  const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const problems = [];
  const base = THEMES.minimal;

  for (const key of Object.keys(doc)) {
    if (!TOP_LEVEL_KEYS.includes(key)) {
      problems.push(`Unknown top-level key "${key}" — ignored. Expected one of: ${TOP_LEVEL_KEYS.join(", ")}.`);
    }
  }

  if (doc.extends !== undefined && !hasTheme(doc.extends)) {
    problems.push(`"extends": "${doc.extends}" is not a built-in theme — one of: ${Object.keys(THEMES).join(", ")}.`);
  }

  checkKeys(doc.colors, base.colors, "colors", problems);
  checkKeys(doc.fonts, base.fonts, "fonts", problems);
  if (doc.sizes && typeof doc.sizes === "object") {
    checkKeys(doc.sizes, base.sizes, "sizes", problems);
    for (const sub of ["titleSlide", "sectionSlide", "contentSlide"]) {
      if (doc.sizes[sub]) checkKeys(doc.sizes[sub], base.sizes[sub], `sizes.${sub}`, problems);
    }
  }
  checkKeys(doc.spacing, base.spacing, "spacing", problems);

  for (const [key, value] of Object.entries(doc.colors || {})) {
    if (typeof value === "string" && !/^#?[0-9a-fA-F]{6}$/.test(value)) {
      problems.push(`colors.${key} = "${value}" doesn't look like a 6-digit hex color (e.g. "2563EB" or "#2563EB").`);
    }
  }

  return problems;
}

function checkKeys(obj, referenceObj, label, problems) {
  if (!obj || typeof obj !== "object") return;
  const known = Object.keys(referenceObj || {});
  for (const key of Object.keys(obj)) {
    if (!known.includes(key)) {
      problems.push(`Unknown key "${label}.${key}" — ignored (did you mean one of: ${known.join(", ")}?).`);
    }
  }
}
