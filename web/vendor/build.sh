#!/usr/bin/env bash
# Rebuild web/vendor/vendor.js from pinned npm packages.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
cd "$tmp"
npm init -y >/dev/null
npm i -s @anthropic-ai/sdk@1.8.0 sigma@4.0.6 graphology@0.26.0 graphology-layout-forceatlas2@0.10.1 esbuild@0.24.2 @relate/relate-wasm@1.4.0
cat > entry.js <<'JS'
export { default as Anthropic } from "@anthropic-ai/sdk";
export { default as Sigma } from "sigma";
export { default as Graph } from "graphology";
export { default as forceAtlas2 } from "graphology-layout-forceatlas2";
JS
npx esbuild entry.js --bundle --format=esm --minify --platform=browser --outfile="$here/vendor.js"
cp node_modules/@relate/relate-wasm/{relate.js,relate_bg.wasm,trap.js,opfs.js,package.json} "$here/relate/"
cp -r node_modules/@relate/relate-wasm/snippets "$here/relate/"
