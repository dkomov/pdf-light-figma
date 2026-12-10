# Changelog

Changes follow the spirit of Keep a Changelog. Versions follow Semantic Versioning; 0.x releases are previews.

## 0.4.1 — 2026-12-10

### Fixed

- Use one shared footer for Export and Import, with the same Say thanks button and keyboard-accessible language menu.
- Keep the window at 520 × 650 across tab changes, PDF loading and translations; reduce height only for limited screen space.
- Keep the shared footer at the bottom of short views and let long content scroll.

## 0.4.0 — 2026-12-10

### Added

- Local PDF import with file drop, page previews and selection, password entry, and separate Export / Import tabs.
- Editable horizontal text, supported vector paths, raster images, transforms and clipping masks; character spacing and Cyrillic extraction with embedded subset fonts.
- Image import mode and conservative whole-page image fallback for unsupported effects, with a page report. Missing fonts are substituted and listed.
- One section per document, one frame per selected page, and rollback of incomplete imports on error, cancellation or page switch.
- All import labels in nine languages. PDF.js, CMaps, standard fonts and image decoder resources are bundled for offline operation.

### Limits

- Import preview: maximum 50 MB, 50 pages and 16,000 pt per page side; up to 1500 editable paint operations per page before image fallback. No OCR, component/auto-layout reconstruction or guaranteed original text metrics.
- Synthetic native Figma layer creation verified, including editable text, vectors, image placement and clipping masks. Broader real-document desktop acceptance remains pending.

## 0.3.2 — 2026-12-01

### Changed

- Visually separated the scrollable page list from the plugin window using a bordered, inset panel with distinct light/dark backgrounds.
- Added a 10 px gap between page cards and the list scrollbar, plus padding around the panel contents.

## 0.3.1 — 2026-12-01

### Fixed

- Preserve page-list and window scroll positions when eye toggles, thumbnails or other interface updates rebuild the content.

### Changed

- Widened the window to 520 px and capped its height at 650 px for a 4:5 layout. Short content and smaller screens can still reduce its height.
- Visible, themed scrollbars with reserved space on the right of both the window and the page list, including on macOS with automatically hidden system scrollbars.

## 0.3.0 — 2026-12-01

### Added

- Eye toggles exclude or restore individual pages without removing them from the list or changing Figma layers. Counts, page numbers, filenames and calculated sizes use included pages only.
- Page exclusion works with combined PDFs, individual PDFs and section exports. Fully excluded sections are skipped; an all-excluded selection cannot export.
- Labels, tooltips and empty-export guidance in all nine languages.

### Changed

- Replaced up/down row buttons with the eye toggle. The six-dot handle supports drag-and-drop and keyboard ↑ / ↓, keeping focus after reordering.

## 0.2.0 — 2026-12-01

### Added

- Select sections to export one multipage PDF per section, with a ZIP when there are multiple documents. A single section downloads directly as a PDF.
- Grouped page previews, reordering within each section, and a switch back to combined or individual-frame exports in all nine languages.
- Section PDFs use `Page name - Section name`; equal names receive numeric suffixes. Empty sections are reported and skipped, and separately selected frames are retained as individual PDFs.
- Section traversal follows visible frames through groups and nested sections, stopping at each page frame. Selecting an ancestor section and its descendants does not duplicate pages.

### Changed

- Synced the designer's updated refresh SVG from Figma.
- Included the assigned Community plugin ID in the manifest.

## 0.1.7 — 2026-11-30

### Fixed

- Recognized sRGB images now optimize inside Figma's nested iframe even when browser Web Crypto is unavailable. Profile fingerprints use bundled SHA-256 instead of `crypto.subtle`.
- Added an isolated-iframe regression check without browser crypto. Verified a native Figma 72 ppi export and opened both pages in Acrobat without a warning; the earlier intermittent Acrobat warning could not be reproduced and is not claimed fixed.

## 0.1.6 — 2026-11-30

### Changed

- Download names now default to `Page name - First frame name` for PDFs and ZIPs. Automatic names follow frame reordering and selection changes; manually entered names are preserved.

## 0.1.5 — 2026-11-30

### Fixed

- Raster resolution settings now handle Figma's single-filter arrays and its recognized sRGB ICC profile, retaining the original profile in the output.
- Vector gradients and soft masks no longer disable every image in the document. Images shared with unmeasured mask, pattern, or annotation appearances remain protected.
- Downsampled JPEG images with transparency retain JPEG color data and a separate alpha mask instead of growing into lossless RGB and being rejected as larger.
- Added regression coverage for all three resolutions, transparent JPEGs, shared appearance images, and unknown ICC profiles.

## 0.1.4 — 2026-11-30

### Changed

- Start with 144 ppi and Original vector paths selected by default, preserving vector coordinates unless optimization is explicitly selected.

## 0.1.3 — 2026-11-30

### Changed

- Vector precision controls now show `0.001`, `0.01`, and `0.1` in every language. Original mode still preserves coordinates without rounding.

## 0.1.2 — 2026-11-30

### Changed

- Adopted the #CCFF00 lime accent in light and dark themes and selected the document/lightning icon.
- Removed the duplicate title and close button inside the plugin iframe; Figma supplies the window header.

### Fixed

- Window height now follows content changes, including frame selection, translations and progress messages, instead of leaving blank space below the footer. Tall content remains scrollable with a bounded window height.

## 0.1.1 — 2026-11-30

### Fixed

- Selection messages now reach the UI through Figma's nested sandbox bridge. The previous direct-parent check incorrectly discarded valid host messages.
- Both message directions use a per-run channel identifier so messages from other plugin runs are ignored.
- Added nested-frame and channel regression tests; confirmed a selected frame appears in the Figma desktop plugin.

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
