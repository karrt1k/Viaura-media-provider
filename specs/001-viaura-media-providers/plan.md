# Implementation Plan: Viaura Media Providers

## Architecture
- `providers/movienation/`: DLE scraper for `https://movienation.mom` supporting BollyDrive, DD BollyDrive, VCloud, GDFlix, R2 Direct, 10Gbps, and PixelDrain with multi-season merging.
- `providers/multimovies/`: Scraper for `https://m1.multimovies.bar` supporting catalog/genres/search, multi-season episodes, JSON-LD metadata, EarnVids, Vidara, Orion/Vidout, InsertUnit HLS extraction, subtitles, and IntroDB skip intervals.
- `build-bundled.js`: Bundles each module via `esbuild` + `terser` into `dist/<provider>/<module>.js` stamped with `provider-build-metadata.js`.

## Verification Gates
1. `node scripts/check_sandbox.mjs providers/movienation` & `providers/multimovies`
2. `npx tsc --noEmit && npm run build`
3. `node --test tests/provider-build-metadata.test.js`
4. `npm test` (`tests/test-providers.js`)
5. Live multi-season series + movie smoke test (Play & Download)
