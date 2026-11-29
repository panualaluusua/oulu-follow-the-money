Vendored browser dependencies (no build step needed to serve the site):

- `relate/` — `@relate/relate-wasm` 1.4.0 (Apache-2.0), copied unchanged from npm.
- `vendor.js` — one ESM bundle (esbuild 0.24.2, minified) of
  `@anthropic-ai/sdk` 1.8.0 (MIT), `sigma` 4.0.6 (MIT), `graphology` 0.26.0 (MIT)
  and `graphology-layout-forceatlas2` 0.10.1 (MIT). Rebuild with `web/vendor/build.sh`.
