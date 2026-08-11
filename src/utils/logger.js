// Simple logger with verbose support

let verboseMode = false;

export function setVerbose(v) { verboseMode = !!v; }

export const logger = {
  info:  (...args) => console.log('[slidecraft]', ...args),
  warn:  (...args) => console.warn('[slidecraft] ⚠', ...args),
  error: (...args) => console.error('[slidecraft] ✖', ...args),
  verbose: (...args) => { if (verboseMode) console.log('[slidecraft] ▸', ...args); },
  success: (...args) => console.log('[slidecraft] ✔', ...args),
};
