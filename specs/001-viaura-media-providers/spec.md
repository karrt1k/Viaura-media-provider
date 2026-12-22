# Feature Specification: Viaura Media Providers (MovieNation & MultiMovies)

## Summary
Provide production-ready Viaura media providers in `karrt1k/Viaura-media-provider` for:
1. `movienation` (`https://movienation.mom`)
2. `multimovies` (`https://m1.multimovies.bar`)

## Functional Requirements
- **Catalog & Search**: Browse categories, OTT platforms, genres, and search with pagination.
- **Metadata & Multi-Season Merging**: Clean titles, posters, cast, IMDb/TMDB IDs, `webUrl`, and all seasons under one series entry.
- **Direct Play & Download Streams**:
  - `movienation`: Resolve BollyDrive, DD BollyDrive, VCloud, GDFlix, R2 Direct, 10Gbps, and PixelDrain links with exact file sizes (`MB`/`GB`) for both play and download.
  - `multimovies`: Resolve multi-audio `.m3u8` streams (EarnVids, Vidara, Orion/Vidout, InsertUnit), external subtitles (`VTT`/`SRT`), estimated sizes (`~MB`/`~GB`), and IntroDB skip intervals.
- **Hermes/RN Sandbox Compatibility**: Zero forbidden Node built-ins (`Buffer`, `new URL`, `new URLSearchParams`, `atob`, `fs`, `path`).
