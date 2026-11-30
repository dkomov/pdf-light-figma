# Testing and release checklist

## Automated checks

`npm run check`: TypeScript; content lexer and path precision; transforms and PPI; locale keys/placeholders; filename collisions; merge order and dimensions; URL links; alpha masks; unsupported colors; cancellation; controller selection validation and stale-result rejection; production build.

`npm run test:ui`: Chromium/Chrome runs the actual bundled iframe. Covers all nine languages, light/dark rendering, empty state, language keyboard navigation, page reorder, PDF optimization and download, and cancellation. Fixtures are generated from source and contain no user documents. Screenshots in `docs/` are UI captures with synthetic frame labels; they do not show a claimed real-world compression result.

A local additional check rendered the generated source and optimized transparency fixture in PDFium at 2× resolution. Both pages had matching geometry and visible text; mean absolute channel difference was approximately 0.15/255. This is one controlled fixture, not a universal quality guarantee. Such render checks should be expanded before a stable release.

## Native Figma acceptance — in progress for v0.1.1

The automated browser and simulated-controller checks do not replace this checklist. The initial 0.1.0 import completed on the user’s computer but exposed a message-bridge bug that the flat browser harness missed. Version 0.1.1 adds a nested-iframe regression test and per-run channel validation. A real selected frame is now confirmed visible in Figma desktop. Complete export acceptance remains pending.

- [ ] Import the release manifest in Figma desktop; supply a Figma-assigned plugin ID if required.
- [ ] Start empty; select and deselect frames; switch pages; verify no original nodes change.
- [ ] Reorder three different-size frames and verify downloaded PDF page order and dimensions.
- [ ] Test 288/144/72 ppi with a large photograph, rotated/cropped image, transparent PNG, nested instance and repeated image at different sizes.
- [ ] Check original/light/strong vectors at high zoom, gradients, clipping paths and type.
- [ ] Follow URL links and check any internal destinations used in the design.
- [ ] Open in Preview, Quick Look, Acrobat and a browser; inspect first and last page images.
- [ ] Disable merge; unzip output and confirm unique frame filenames.
- [ ] Change the document during export; cancel; retry; ensure stale files cannot download.
- [ ] Switch Figma theme and all languages; restart to check persisted language.
- [ ] Confirm no outgoing requests and no upload prompts. Open the optional donation link only deliberately.

Report bugs with Figma version, operating system, selected settings, and a minimal non-confidential reproduction. Do not post private client PDFs in public issues.
