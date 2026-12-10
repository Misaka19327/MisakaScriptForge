import esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve(".test-dist");
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [
    "tests/scriptParser.test.ts",
    "tests/llmHelpers.test.ts",
    "tests/mermaidAndQuick.test.ts",
    "tests/statEditor.test.ts",
  ],
  outdir: outDir,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
});

const result = spawnSync(
  process.execPath,
  [
    "--test",
    path.join(outDir, "scriptParser.test.js"),
    path.join(outDir, "llmHelpers.test.js"),
    path.join(outDir, "mermaidAndQuick.test.js"),
    path.join(outDir, "statEditor.test.js"),
  ],
  { stdio: "inherit" }
);

fs.rmSync(outDir, { recursive: true, force: true });
process.exit(result.status ?? 1);
