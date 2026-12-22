# Viaura Media Providers

Production-ready media providers for **Viaura** (and Vega-compatible players):

- **MovieNation** (`https://movienation.mom`) — `India` — Direct R2/10Gbps/GDFlix/VCloud/PixelDrain playback & downloads, unified multi-season merging, top-level quality & file sizes.
- **MultiMovies** (`https://m1.multimovies.bar`) — `India` — Movies, TV series, and Hindi-dubbed anime with multi-audio `.m3u8` streams (EarnVids, Vidara, Orion, InsertUnit), external subtitles, intro/outro skip intervals, and stream/download support.
- **AniPM** (`https://anipm.pk` / `ani.vg` / `ani.pm` / `ani.nz`) — `global` — Japanese (Sub) & English (Dub) anime with multi-language VTT subtitles, skip intro/outro intervals, and mirror failover.

## Commands

```bash
npm install
npx tsc --noEmit && npm run build
node scripts/check_sandbox.mjs providers/movienation
node scripts/check_sandbox.mjs providers/multimovies
node scripts/check_sandbox.mjs providers/anipm
node --test tests/provider-build-metadata.test.js
npm test
```
