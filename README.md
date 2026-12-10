# PDF Light for Figma

<img src="assets/icon-128.png" alt="PDF Light: a document with a lightning bolt" width="64" height="64">

Export selected Figma frames as smaller PDFs, or import PDF pages as editable layers and images. A small, local-first, open-source companion to [PDF Light for macOS](https://github.com/dkomov/pdf-light).

**Developer preview · v0.4.1 · MIT.** The PDF engine and browser interface are tested automatically. Selection loading has been verified in Figma desktop; the complete export acceptance checklist remains in progress before a stable release.

<p><img src="docs/ui-light.png" alt="PDF Light export settings in light mode" width="360"> <img src="docs/ui-dark.png" alt="PDF Light export settings in dark mode" width="360"></p>

## What it does

- Imports PDF files locally with page previews, page selection, editable layers or image mode, and a report of font substitutions and pages retained as images.
- Follows the frames or sections selected on the current page; reorder pages with the six-dot drag handle (or focus the handle and use ↑ / ↓).
- Exports one combined PDF, or separate PDFs in one ZIP download. The download name defaults to `Page name - First frame name`, following the frame order in the plugin; you can edit it.
- Exports **one multipage PDF per selected section** by default. Multiple documents download together in a ZIP; a single section downloads directly as a PDF. Each document is named `Page name - Section name`. You can turn this mode off to combine everything or export individual frames.
- Downsamples supported raster images to **288, 144, or 72 ppi**, based on their actual placement in the PDF. Never upscales small images.
- Keeps vector paths as vectors. Choose original coordinates, light optimization (`0.01`), or strong optimization (`0.1`). Large transforms retain extra digits to avoid magnifying rounding error.
- Calculates the file first, then displays its actual download size. A change to the selection, page contents, or settings invalidates the prepared file.
- Keeps the same 520 × 650 window across Export and Import, with scrolling for long content and a shared donation/language footer. Uses a single Figma-provided title bar.
- Uses a #CCFF00 lime accent and Figma's light/dark theme. English by default, with remembered Russian, German, French, Spanish, Italian, Simplified Chinese, Japanese, and Korean translations.
- Works locally: no document uploads, analytics, accounts, or backend. The optional **Say thanks** button opens PayPal in your browser.

## Install the preview

1. Download `pdf-light-figma-0.4.1.zip` from [Releases](https://github.com/dkomov/pdf-light-figma/releases) and extract it.
2. Open a design file in **Figma desktop**.
3. Choose **Plugins → Development → Import plugin from manifest…**, then select the extracted `manifest.json`.
4. Run **PDF Light** from the Development menu and select frames or sections.

The manifest includes the Figma-assigned ID for PDF Light. If you publish a fork as a separate plugin, create a new development plugin and replace this ID with your own. See [Figma's manifest documentation](https://developers.figma.com/docs/plugins/manifest/).

Each plugin launch starts with **144 ppi** and **Original** vector paths selected.

Click **Calculate** or **Export PDF** to prepare the output. Once the size appears, click **Download PDF** (or **Download ZIP**) to save the prepared bytes. The second click makes downloading an explicit action. Cancel stops subsequent work; Figma's currently running native export cannot be interrupted midway.

## Import a PDF

1. Open **Import** and choose or drop a PDF (up to 50 MB and 50 pages).
2. Select the pages using the previews. Password-protected PDFs prompt for their password.
3. Choose **Editable layers** or **Images**, then **Import into Figma**.
4. Selected pages are stacked vertically as frames in a new section placed to the right of existing content. Inspect the import report before editing.

Editable mode supports horizontal text runs, character spacing, solid-filled/stroked paths, decoded images, transforms and clipping masks. Available Figma fonts are matched by name; unavailable fonts are substituted and listed in the report. Embedded PDF fonts are used to render previews, but cannot be installed into Figma by the plugin. Text metrics may differ, especially after substitution. Text stays in PDF runs, not reconstructed semantic paragraphs or auto layout.

For unsupported effects (including complex transparency groups, patterns, shading, vertical/Type 3 text or non-link annotations), the **entire affected page** becomes an image, explicitly listed in the report. Other supported pages remain editable. Image mode renders all selected pages at up to 2× PDF point dimensions (144 ppi), capped at 16 million pixels and 8192 pixels per side. Scanned pages remain images; there is no OCR. Original components, auto layout, interactive forms, links and document structure are not restored. Pages over 16,000 PDF points on either side are rejected.

Cancel, a page switch, or an import error removes only the incomplete section. Existing design nodes are not changed. All parsing, bundled fonts/CMaps and image processing remain local; imported layers are then stored in your Figma document under Figma's own storage behavior.

<p><img src="docs/import-light.png" alt="PDF import with selected page previews" width="360"> <img src="docs/import-dark.png" alt="PDF import in Russian and dark mode" width="360"></p>

## Include or exclude pages

The window is 520 × 650 px (4:5) in both tabs. Its height only reduces when screen space is limited; switching tabs, loading pages and changing language do not resize it. Scrollbars remain visible on the right of the window and the page list in both themes. The page list sits in a separate bordered panel, with space between its cards and scrollbar.

Click the eye beside a page to exclude it from the download. The row stays in the list, dimmed with a crossed-out eye; click again to include it. Only included pages receive page numbers and contribute to the PDF count and calculated size. Changing inclusion clears the previously calculated result. The automatic filename follows the first included page or section; a name you entered stays unchanged.

The eye affects only export: it does not hide or delete anything in Figma. Exclusions remain while those frames stay selected during the current plugin run. A section with every page excluded produces no PDF. Export and Calculate are disabled when no pages are included.

## Export sections

Select one or more sections containing page frames. **One PDF per section** turns on automatically when you switch from selecting frames to selecting sections. The list shows each section and its pages; use the six-dot handle to reorder within a section. Keyboard users can focus that handle and press ↑ / ↓.

The initial order is top to bottom, then left to right when top edges are equal. Visible frames inside nested sections and groups are included, but layout frames inside a page frame are not exported separately. If both an outer section and its descendants are selected, the outer section owns those pages. Empty sections are reported and skipped. Independently selected frames outside the selected sections become individual PDFs. The limit of 100 exported pages applies across all included frames.

PDF names in a ZIP follow the section names, with numeric suffixes for duplicates. The file-name field controls the ZIP name (or the PDF name for a single document). Turning **One PDF per section** off restores the usual combined-PDF / separate-frame switch.

## Build from source

Requires Node.js 24 and npm.

```sh
npm ci
npm run check
npm run test:ui
npm run package
```

`npm run test:ui` uses installed Google Chrome on macOS locally. In CI it uses Playwright Chromium (`npx playwright install --with-deps chromium`). The build produces `dist/code.js` and a self-contained `dist/ui.html`. Import the repository's root `manifest.json` after building.

## Quality and limits

The ppi setting limits raster resolution; it does not force every image to change. Images already below the selected resolution stay unchanged, and a larger replacement is rejected. Text and vector paths are unaffected by the ppi setting.

Image compression and path rounding can change appearance. Inspect important work before sending it out. There is no promised compression ratio and no target-size guarantee.

The engine handles 8-bit DeviceRGB/DeviceGray images and Figma's recognized sRGB ICC profile, including single-element filter arrays and simple grayscale transparency masks. Unknown ICC profiles, CMYK/indexed colors, predictor-encoded images, inline images, and uncertain resource usage are retained conservatively. Images shared with mask, pattern, or annotation appearances are protected; unrelated images can still shrink. A message explains when some images were kept. Some documents will therefore shrink mainly through vector and PDF stream optimization.

Text follows Figma's native PDF export: this plugin does not deliberately outline or rasterize it. It cannot restore searchable text if Figma already exported outlines. The `0.001` option is labeled Original and preserves path operands without rounding; its label does not imply that Figma's original precision was exactly three decimal places.

The plugin accepts 1–100 selected **FRAME** nodes and at most 200 MB of raw exported PDFs per job. Individual images above 32 million pixels are retained to limit canvas memory. These limits reduce memory pressure but do not guarantee a large export will fit every computer.

The export optimizer supports newly exported static design PDFs. The import preview has the separate limitations listed above. This is not a general PDF editor: document-level metadata, bookmarks, forms, signatures, and cross-document destinations are outside its scope. URL links are covered by tests. See [architecture and PDF details](docs/ARCHITECTURE.md), [testing](docs/TESTING.md), and [privacy](docs/PRIVACY.md).

## Why this exists

The project began with a designer trying to bring a Figma-exported report below an upload limit without flattening the layout. That led to PDF Light for macOS, then to a smaller export workflow inside Figma. The plugin shares the product's principles and visual language; its browser-based PDF engine is a separate implementation, not the native app's Python/PDFium engine.

See [the project story and decisions](docs/HISTORY.md) and [the changelog](CHANGELOG.md). Contributions, translations, and reproducible bug reports are welcome: [contributing guide](CONTRIBUTING.md).

## License and support

Copyright © 2026 Daniil Komov. Released under the [MIT License](LICENSE). Bundled dependencies have their own notices; see [third-party notices](THIRD_PARTY_NOTICES.md).

If PDF Light helps your work, you can [say thanks through PayPal](https://www.paypal.com/donate/?hosted_button_id=V2NMP6RAC2EU2). Donations are optional; all functionality is available without payment.
