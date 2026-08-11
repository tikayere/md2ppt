// Diagram plugin registry. Each plugin renders one family of fenced code
// blocks (see the `engine`/`fenceLangs` mapping below) to a PNG data URI —
// see src/plugins/shell.js for the shared CLI-shelling/fallback machinery
// every plugin follows, and each plugin's own file for its specifics.

import { mermaidPlugin } from "./mermaid.js";
import { plantumlPlugin } from "./plantuml.js";
import { graphvizPlugin } from "./graphviz.js";
import { d2Plugin } from "./d2.js";

const PLUGINS = [mermaidPlugin, plantumlPlugin, graphvizPlugin, d2Plugin];

const byFenceLang = new Map();
for (const plugin of PLUGINS) {
  for (const lang of plugin.fenceLangs) byFenceLang.set(lang, plugin);
}

/** All fence languages any registered plugin claims (used by the parser). */
export function diagramFenceLangs() {
  return [...byFenceLang.keys()];
}

/**
 * Renders a `mermaid` or `diagram` block (see src/parser/index.js) to a PNG
 * data URI via the plugin registered for its language.
 * @param {{type: string, engine?: string, code: string}} block
 * @param {object} theme
 */
export async function renderDiagramBlock(block, theme) {
  const lang = block.type === "mermaid" ? "mermaid" : block.engine;
  const plugin = byFenceLang.get(lang);
  if (!plugin) throw new Error(`No diagram plugin registered for "${lang}"`);
  return plugin.render(block.code, theme);
}
