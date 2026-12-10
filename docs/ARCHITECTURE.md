# Architecture

## Runtime boundaries

`src/code.ts` runs in Figma's plugin sandbox. It reads selection and exports each selected FRAME using `exportAsync({ format: 'PDF', contentsOnly: true, colorProfile: 'SRGB' })`. The export path never edits document nodes. The import path delegates to `src/import-host.ts` and creates only its new section and descendants; incomplete imports remove that section. Current-page `nodechange`, `selectionchange`, and `currentpagechange` events increment a revision and invalidate the UI's cached result. PNG thumbnails are read-only exports, limited to the first 40 frames.

`src/ui.ts` runs in Figma's iframe. It owns order, the set of excluded frame IDs, language, settings, progress, cancellation, optimized bytes, and download links. Figma may relay host messages through multiple nested sandbox frames, so direct `MessageEvent.source === parent` checks are not reliable. A per-run channel identifier is injected into the iframe HTML and checked in both message directions. Frame names are escaped before rendering. The controller validates the requested IDs as a nonempty subset of the current selection and rejects duplicates, stale revisions, and requests over 100 frames. Excluded pages are never sent for native PDF export. Exclusion is session-local and pruned when an ID leaves the selection. Download requires a fresh revision acknowledgement.

`src/pdf.ts` uses pdf-lib to inspect, transform, merge, and serialize PDFs. `src/raster.ts` uses the browser's Canvas API to resample pixels. `fflate` creates ZIP archives when merge is disabled. Everything is bundled into the iframe, including design icons. No network requests are needed at runtime.

## Import pipeline

`src/import-ui.ts` owns file/password input, previews, page selection, progress and host acknowledgements. `src/import-pdf.ts` uses pinned PDF.js 6.5.438 with its bundled main-thread worker handler; it does not fetch a worker script or use a backend. A build-time resource map supplies CMaps, standard fonts and wasm decoder bytes through `LocalDataFactory`. PDF JavaScript actions are never requested or executed.

Each selected page is rendered first to resolve font/image resources and retain a fallback. The PDF.js operator list is translated into a bounded serializable model: SVG path paints, native-image bytes and transforms, and editable text runs with Unicode, font names, color, baseline position and spacing. PDF.js operator formats are version-specific; the dependency is pinned and covered by fixtures. Clipping is carried as SVG masks. Supported operations retain paint order. Unsupported operators/effects discard that page's partial model and replace it with a rendered image, reported by page number. Fallback is deliberately page-wide; isolated rasterization of arbitrary blend groups is not implemented.

`src/import-host.ts` validates payload bounds, matches available fonts and builds Figma nodes inside a transaction-owned section. Begin/page/finish messages use a per-run channel, job IDs and sequential acknowledgements. Import/export cannot run concurrently. Cancellation, target-page change and errors remove the incomplete section and restore the prior selection when still on the same page. Font substitutions are reported. Import mutations suppress export selection notifications until the transaction finishes. Image data is sent as typed byte arrays to avoid number-array memory amplification.

Limits: 50 MB input, 50 PDF pages, 16,000 pt maximum page side, 1500 editable paints/page, 16 MP / 8192 px render cap and bounded host payloads. Parsing can still be CPU-intensive; cancellation is cooperative between operations and interrupts rendering, but cannot preempt arbitrary synchronous parser work. Fonts embedded in the PDF render previews; editable Figma text requires an available font. Baseline/spacing reconstruction is approximate and no paragraph, component or auto-layout semantics are claimed.

## PDF export pipeline

1. Resolve selected sections into visible page frames by walking sections/groups and stopping at each frame. Deduplicate selected descendants of selected sections; preserve section IDs/names in selection and PDF messages. Export one native PDF per resolved frame, in requested order. Abort subsequent exports if the document revision changes.
2. Parse page content streams and follow nested Form XObjects. Track `q`, `Q`, `cm`, image `Do` operations, and form matrices to compute image placement in PDF points.
3. For each shared image, retain the largest usage in each axis. Compute `max(display_width × ppi / 72 / pixels_width, display_height × ppi / 72 / pixels_height)`, capped at 1. Round output dimensions upward.
4. Decode supported 8-bit RGB/gray streams. Downsample using high-quality Canvas interpolation. Opaque results use JPEG quality 0.88. Transparent JPEG sources retain JPEG color data and a separately resampled grayscale alpha mask. Transparent raw RGB/gray sources use Flate-compressed RGB and alpha. Before JPEG encoding, resampled color pixels are made opaque while their alpha is stored separately, avoiding flattening against a background.
5. Keep the old image if its replacement and mask are not smaller. Unsupported images stay intact. Images reachable from unmeasured mask, tiling-pattern, or annotation appearance resources are protected, including images shared with normal page content. Vector-only gradients/masks do not disable unrelated raster images. If content traversal itself is uncertain, raster optimization is disabled for that document rather than guessing scale.
6. Round only path construction operands (`m`, `l`, `c`, `v`, `y`, `re`). Text strings, text positioning, colors, widths, matrices and other operands remain unchanged. Original mode bypasses rounding. Additional digits are retained under large transforms.
7. Recompress changed content streams. Copy reachable pages/resources to a fresh PDF, removing superseded objects. Keep the input PDF when the optimized per-frame result is larger.
8. `src/export.ts` groups pages by section ID in section mode, combines each group in the chosen page order, and packages distinct, sanitized filenames into a ZIP. A single section produces a PDF directly. Existing combined and individual-frame modes remain available. Display the size of these exact prepared download bytes.

PDF stream decoding uses pdf-lib's exported low-level API. Predictor parameters are deliberately not treated as plain Flate image bytes. Single filters may be names or one-element arrays. ICC, indexed and CMYK color conversions are not attempted. A recognized sRGB ICC profile is handled as sRGB samples, preserving its original ColorSpace object in the replacement. Recognition uses bundled SHA-256 (`@noble/hashes`) of the decoded profile, never a description string or channel count. It does not rely on `crypto.subtle`, which may be unavailable in Figma's nested iframe. Currently supported: HP sRGB IEC61966-2.1 (`2b3aa1645779a9e634744faf9b01e9102b0c9b88fd6deced7934df86b949af7e`), observed in native Figma SRGB exports. Unknown profiles retain the original image.

Soft masks, patterns and annotation appearances protect only their reachable images. Cyclic forms, malformed content and inline images still trigger document-wide raster retention where usage cannot be established. Profile descriptions alone are insufficient: the ICC documents multiple [sRGB profile variants](https://registry.color.org/rgb-registry/srgbprofiles).

## Cancellation and consistency

The host's native export promise cannot be cancelled; the result is discarded if cancelled or stale. Browser work checks `AbortSignal` between operations and images. A large synchronous parse or ZIP step can delay cancellation. Results from old request IDs are ignored. Settings, inclusion and order changes invalidate the result. Changes elsewhere on the current page also invalidate it conservatively.

A browser-based preview is not proof of integration with Figma. Controller contract tests use a simulated Figma host; the release checklist separately requires native desktop import, selection, theme, PDF download and ZIP checks.

## Window sizing

The iframe requests a stable 650 px height on startup and checks available screen space on window resize. Only a shorter screen can reduce that height. Content, tab changes, translations and progress do not change the window size. The controller validates requests, fixes width at 520 px and caps height at 650 px (4:5). Overflowing content scrolls. Identical height requests are deduplicated. Figma supplies the sole window title bar and close button. The iframe uses explicit 10 px scrollbars for the document and bounded page list, with a stable gutter in both themes. Rendering saves and restores the list scroll offset and window scroll position after replacing DOM content and restoring focus, avoiding jumps when pages are excluded or thumbnails arrive.

## Localization and assets

Export and Import share one footer outside both panels, including the donation action, contextual count and language menu with keyboard navigation.

`src/locales.json` is the single translation catalog. Count-based labels use placeholders instead of English plural rules. Tests enforce key and placeholder parity. English is the initial locale; valid explicit choices are saved in `figma.clientStorage`.

Names of frames and output files are user content and are never translated. The theme follows Figma through `themeColors: true` and the `figma-dark` class. Design icons are local SVG assets, including exports from the approved PDF Light mockup and the eye toggles. Previews are real frame thumbnails when available; the small placeholder page is used while they load.

## Build and dependencies

TypeScript, vanilla DOM/CSS, esbuild, pdf-lib, PDF.js and fflate. No framework runtime, external font requests, or service process. npm's lockfile pins transitive versions. CI runs type checking, PDF/controller tests, browser checks, formatting, build, and package generation. Runtime dependency notices ship with the archive.

## Future work

- Complete native Figma acceptance testing and publish to Community with an assigned plugin ID.
- Support PNG predictors and additional color spaces with visual regression coverage.
- Add a PDF render comparison and adjustable visual-error budget before stronger optimization.
- Explore worker-based processing for very large documents and better cancellation responsiveness.
- Add thumbnails for larger selections incrementally.
