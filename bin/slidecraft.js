#!/usr/bin/env node
// Thin bin/ entry point — the actual CLI implementation lives in
// src/cli/index.js (Commander setup, options, compile() call). Keeping a
// dedicated bin/ script (rather than pointing package.json's "bin" straight
// at a file under src/) is the conventional npm package shape: it's the one
// file guaranteed to exist at a stable path regardless of how src/ is
// organized, and it's what npm chmod's +x on install.
import "../src/cli/index.js";
