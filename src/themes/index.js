// Theme engine — defines colors, fonts, spacing for each built-in theme

import fs from 'fs';

export const THEMES = {
  minimal: {
    name: 'minimal',
    displayName: 'Minimal',
    description: 'Clean white background with blue accents',
    colors: {
      background: 'FFFFFF',
      titleSlideBackground: '1E3A5F',
      accent: '2563EB',
      accentLight: 'EFF6FF',
      title: '0F172A',
      body: '334155',
      muted: '64748B',
      white: 'FFFFFF',
      codeBackground: 'F8FAFC',
      codeBorder: 'E2E8F0',
      tableHeader: '1E3A5F',
      tableHeaderText: 'FFFFFF',
      tableAlt: 'F8FAFC',
      tableBorder: 'E2E8F0',
      calloutInfo: 'EFF6FF',
      calloutInfoBorder: '2563EB',
      calloutWarning: 'FFFBEB',
      calloutWarningBorder: 'F59E0B',
      calloutSuccess: 'F0FDF4',
      calloutSuccessBorder: '22C55E',
      calloutDanger: 'FEF2F2',
      calloutDangerBorder: 'EF4444',
      quoteBackground: 'F8FAFC',
      quoteBorder: '2563EB',
    },
    fonts: {
      title: 'Calibri',
      body: 'Calibri',
      code: 'Courier New',
    },
    sizes: {
      titleSlide: { title: 44, subtitle: 22 },
      sectionSlide: { title: 40, subtitle: 18 },
      contentSlide: { title: 32, body: 16, caption: 12 },
      code: 13,
      table: 13,
    },
    spacing: {
      margin: 0.5,
      titleY: 0.4,
      contentY: 1.2,
      lineHeight: 1.15,
    },
    slideNumbers: true,
  },

  professional: {
    name: 'professional',
    displayName: 'Professional',
    description: 'Corporate look with navy and gold',
    colors: {
      background: 'FFFFFF',
      titleSlideBackground: '1E2761',
      accent: '1E2761',
      accentLight: 'EEF2FF',
      title: '1E2761',
      body: '1F2937',
      muted: '6B7280',
      white: 'FFFFFF',
      codeBackground: 'F9FAFB',
      codeBorder: 'E5E7EB',
      tableHeader: '1E2761',
      tableHeaderText: 'FFFFFF',
      tableAlt: 'F9FAFB',
      tableBorder: 'E5E7EB',
      calloutInfo: 'EEF2FF',
      calloutInfoBorder: '1E2761',
      calloutWarning: 'FFFBEB',
      calloutWarningBorder: 'D97706',
      calloutSuccess: 'F0FDF4',
      calloutSuccessBorder: '15803D',
      calloutDanger: 'FFF1F2',
      calloutDangerBorder: 'BE123C',
      quoteBackground: 'F9FAFB',
      quoteBorder: '1E2761',
    },
    fonts: {
      title: 'Cambria',
      body: 'Calibri',
      code: 'Courier New',
    },
    sizes: {
      titleSlide: { title: 44, subtitle: 22 },
      sectionSlide: { title: 40, subtitle: 18 },
      contentSlide: { title: 32, body: 16, caption: 12 },
      code: 13,
      table: 13,
    },
    spacing: {
      margin: 0.5,
      titleY: 0.4,
      contentY: 1.2,
      lineHeight: 1.15,
    },
    slideNumbers: true,
  },

  dark: {
    name: 'dark',
    displayName: 'Dark',
    description: 'Premium dark background with vibrant accents',
    colors: {
      background: '0F172A',
      titleSlideBackground: '020617',
      accent: '38BDF8',
      accentLight: '1E293B',
      title: 'F1F5F9',
      body: 'CBD5E1',
      muted: '94A3B8',
      white: 'FFFFFF',
      codeBackground: '1E293B',
      codeBorder: '334155',
      tableHeader: '1E293B',
      tableHeaderText: 'F1F5F9',
      tableAlt: '1E293B',
      tableBorder: '334155',
      calloutInfo: '1E293B',
      calloutInfoBorder: '38BDF8',
      calloutWarning: '1C1917',
      calloutWarningBorder: 'FBBF24',
      calloutSuccess: '052E16',
      calloutSuccessBorder: '4ADE80',
      calloutDanger: '1C0000',
      calloutDangerBorder: 'F87171',
      quoteBackground: '1E293B',
      quoteBorder: '38BDF8',
    },
    fonts: {
      title: 'Calibri',
      body: 'Calibri',
      code: 'Courier New',
    },
    sizes: {
      titleSlide: { title: 44, subtitle: 22 },
      sectionSlide: { title: 40, subtitle: 18 },
      contentSlide: { title: 32, body: 16, caption: 12 },
      code: 13,
      table: 13,
    },
    spacing: {
      margin: 0.5,
      titleY: 0.4,
      contentY: 1.2,
      lineHeight: 1.15,
    },
    slideNumbers: true,
  },

  academic: {
    name: 'academic',
    displayName: 'Academic',
    description: 'Scholarly style with serif fonts and warm tones',
    colors: {
      background: 'FAFAF8',
      titleSlideBackground: '3D2B1F',
      accent: '7C3D2B',
      accentLight: 'FDF8F3',
      title: '2D1B0E',
      body: '3D2B1F',
      muted: '8B7355',
      white: 'FFFFFF',
      codeBackground: 'F7F3EE',
      codeBorder: 'E0D5C5',
      tableHeader: '3D2B1F',
      tableHeaderText: 'FAFAF8',
      tableAlt: 'F7F3EE',
      tableBorder: 'E0D5C5',
      calloutInfo: 'F0F4FF',
      calloutInfoBorder: '4A6FA5',
      calloutWarning: 'FFF9F0',
      calloutWarningBorder: 'C97C2B',
      calloutSuccess: 'F0FAF0',
      calloutSuccessBorder: '3D7A3D',
      calloutDanger: 'FFF0F0',
      calloutDangerBorder: 'B03030',
      quoteBackground: 'F7F3EE',
      quoteBorder: '7C3D2B',
    },
    fonts: {
      title: 'Cambria',
      body: 'Cambria',
      code: 'Courier New',
    },
    sizes: {
      titleSlide: { title: 44, subtitle: 22 },
      sectionSlide: { title: 40, subtitle: 18 },
      contentSlide: { title: 32, body: 16, caption: 12 },
      code: 13,
      table: 13,
    },
    spacing: {
      margin: 0.5,
      titleY: 0.4,
      contentY: 1.2,
      lineHeight: 1.15,
    },
    slideNumbers: true,
  },

  modern: {
    name: 'modern',
    displayName: 'Modern Gradient',
    description: 'Contemporary teal-to-blue with clean sans-serif',
    colors: {
      background: 'FFFFFF',
      titleSlideBackground: '0F766E',
      accent: '0D9488',
      accentLight: 'F0FDFA',
      title: '0F172A',
      body: '1E293B',
      muted: '475569',
      white: 'FFFFFF',
      codeBackground: 'F0FDFA',
      codeBorder: 'CCFBF1',
      tableHeader: '0F766E',
      tableHeaderText: 'FFFFFF',
      tableAlt: 'F0FDFA',
      tableBorder: 'CCFBF1',
      calloutInfo: 'F0FDFA',
      calloutInfoBorder: '0D9488',
      calloutWarning: 'FEFCE8',
      calloutWarningBorder: 'CA8A04',
      calloutSuccess: 'F0FDF4',
      calloutSuccessBorder: '16A34A',
      calloutDanger: 'FFF1F2',
      calloutDangerBorder: 'E11D48',
      quoteBackground: 'F0FDFA',
      quoteBorder: '0D9488',
    },
    fonts: {
      title: 'Calibri',
      body: 'Calibri',
      code: 'Courier New',
    },
    sizes: {
      titleSlide: { title: 44, subtitle: 22 },
      sectionSlide: { title: 40, subtitle: 18 },
      contentSlide: { title: 32, body: 16, caption: 12 },
      code: 13,
      table: 13,
    },
    spacing: {
      margin: 0.5,
      titleY: 0.4,
      contentY: 1.2,
      lineHeight: 1.15,
    },
    slideNumbers: true,
  },
};

export function getTheme(name) {
  const theme = THEMES[name] || THEMES.minimal;
  return theme;
}

export function hasTheme(name) {
  return Object.prototype.hasOwnProperty.call(THEMES, name);
}

export function listThemes() {
  return Object.values(THEMES).map(t => ({
    name: t.name,
    displayName: t.displayName,
    description: t.description,
  }));
}

/**
 * Loads a fully custom theme from a JSON file (`--theme-file`/`config.themeFile`),
 * for teams that need to match brand colors/fonts more precisely than the
 * `--accent-color`/`--font-*` overrides allow. The file only needs to
 * specify what it wants to change — everything else is inherited from
 * `extends` (or the `minimal` theme if omitted), the same way
 * `applyConfigOverrides` layers CLI flags on top of a base theme.
 *
 * Expected shape (all keys optional):
 * ```json
 * {
 *   "extends": "professional",
 *   "colors": { "accent": "#0D9488", "title": "#0F172A" },
 *   "fonts": { "title": "Georgia", "body": "Georgia" },
 *   "sizes": { "contentSlide": { "title": 30 } }
 * }
 * ```
 */
// Every built-in theme stores colors as bare 6-digit hex ("2563EB", no
// "#") — pptxgenjs's own color options expect that bare form, and other
// code (e.g. buildMermaidOptions in src/ppt/renderer.js) prepends its own
// "#" when a CSS-style color string is needed. A hand-written theme JSON
// very naturally writes colors the normal CSS way ("#2563EB"), so that
// leading "#" is stripped here to keep every theme — built-in or custom —
// in the same bare-hex convention. Without this, a color ends up
// double-hashed ("##2563EB") wherever it's later interpolated into a CSS
// string, which several tools (mermaid among them) reject outright.
function normalizeColors(colors) {
  const out = {};
  for (const [key, value] of Object.entries(colors)) {
    out[key] = typeof value === 'string' ? value.replace(/^#+/, '') : value;
  }
  return out;
}

export function loadThemeFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  let custom;
  try {
    custom = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Could not parse theme file ${filePath}: ${err.message}`);
  }

  const base = getTheme(custom.extends || 'minimal');
  return {
    ...base,
    ...custom,
    name: custom.name || base.name,
    colors: { ...base.colors, ...normalizeColors(custom.colors || {}) },
    fonts: { ...base.fonts, ...(custom.fonts || {}) },
    sizes: {
      ...base.sizes,
      ...(custom.sizes || {}),
      titleSlide: { ...base.sizes.titleSlide, ...(custom.sizes?.titleSlide || {}) },
      sectionSlide: { ...base.sizes.sectionSlide, ...(custom.sizes?.sectionSlide || {}) },
      contentSlide: { ...base.sizes.contentSlide, ...(custom.sizes?.contentSlide || {}) },
    },
    spacing: { ...base.spacing, ...(custom.spacing || {}) },
  };
}

export function applyConfigOverrides(theme, config) {
  const t = { ...theme, colors: { ...theme.colors }, fonts: { ...theme.fonts } };
  if (config.accentColor) {
    const hex = config.accentColor.replace(/^#+/, '');
    t.colors.accent = hex;
    t.colors.tableHeader = hex;
  }
  if (config.fontTitle) t.fonts.title = config.fontTitle;
  if (config.fontBody) t.fonts.body = config.fontBody;
  if (config.slideNumbers !== undefined) t.slideNumbers = config.slideNumbers;
  return t;
}
