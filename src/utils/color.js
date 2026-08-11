// Small shared color helpers. Bare 6-digit hex in, no "#" required — matches
// the convention every theme's `colors` object already uses (see
// src/themes/index.js's normalizeColors header note).

/**
 * Relative luminance (ITU-R BT.601 perceived-brightness approximation),
 * 0 (black) .. 1 (white). Good enough for a light/dark background decision;
 * not colorimetrically exact (that would need sRGB gamma correction), which
 * this use case doesn't need.
 */
export function luminance(hexColor) {
  const hex = String(hexColor || "").replace(/^#/, "");
  const r = parseInt(hex.slice(0, 2), 16) || 0;
  const g = parseInt(hex.slice(2, 4), 16) || 0;
  const b = parseInt(hex.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** True if `hexColor` reads as a dark background (needs light foreground text). */
export function isDarkHex(hexColor) {
  return luminance(hexColor) < 0.5;
}
