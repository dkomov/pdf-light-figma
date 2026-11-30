# Changelog

Changes follow the spirit of Keep a Changelog. Versions follow Semantic Versioning; 0.x releases are previews.

## 0.1.0 — 2026-11-30

### Added

- Native Figma frame PDF export controller with selection tracking and stale-job protection.
- Combined PDF or separate PDFs in a ZIP, reorder controls, actual prepared download size.
- Conservative raster downsampling at 288/144/72 ppi and vector path precision controls.
- Light/dark interface, nine languages, persisted language choice and optional donation link.
- Automated PDF, controller and browser tests; MIT license; architecture, privacy and contribution documentation.

### Known limitations

- Complete native Figma desktop acceptance is pending; not yet published to Figma Community.
- Complex image encodings/color spaces are retained. Large synchronous processing steps can delay cancellation.
- No automatic visual-equivalence check or target-size guarantee.
