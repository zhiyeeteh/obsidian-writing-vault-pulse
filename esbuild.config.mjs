import esbuild from "esbuild";
import process from "process";
import builtins from "builtin-modules";
import { copyFileSync, mkdirSync } from "fs";
import { resolve } from "path";

// Output goes directly to your dev vault's plugin folder.
// Override the target vault by setting the VAULT env variable:
//   VAULT="/path/to/other-vault" npm run dev
const DEFAULT_VAULT =
  "/Users/zhiyeeteh/Library/Mobile Documents/iCloud~md~obsidian/Documents/FYP";
const vaultRoot = process.env.VAULT ?? DEFAULT_VAULT;
const VAULT_PLUGIN_DIR = resolve(vaultRoot, ".obsidian/plugins/vault-pulse");

const prod = process.argv[2] === "production";

// Ensure the plugin directory exists, then copy the manifest so Obsidian
// recognises the plugin. Only needs to happen once, but harmless to repeat.
mkdirSync(VAULT_PLUGIN_DIR, { recursive: true });
copyFileSync("manifest.json", resolve(VAULT_PLUGIN_DIR, "manifest.json"));

const context = await esbuild.context({
  entryPoints: ["main.ts", "styles.css"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtins,
  ],
  format: "cjs",
  target: "es2018",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  // outdir instead of outfile so both main.js and styles.css land in the vault.
  // esbuild watches both entry points, so CSS changes also trigger a rebuild.
  outdir: VAULT_PLUGIN_DIR,
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
