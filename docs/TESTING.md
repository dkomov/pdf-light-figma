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

## Raster regression verification (0.1.5)

Automated tests cover singleton filter arrays at 288/144/72 ppi, vector-only gradients and masks alongside images, images shared with mask/pattern/annotation appearances, unknown ICC profiles, and the complete UI export path for JPEG images with alpha at all three resolutions.

A local two-page Figma export was also inspected without publishing its content. The previous engine skipped both color images at every setting. The corrected engine retained them at 288 ppi when downsampling was unnecessary or increased encoded size; at 144 and 72 ppi it resized both images and their masks. The large image changed from 2048 × 1116 to 1584 × 864 and 792 × 432 respectively. Approximate file sizes with Original vector paths were 1.75, 1.73, and 1.63 MB. Poppler renders of both pages differed only inside the two raster-image bounds; page layout, vector content and text outside those bounds were unchanged. No private document content is included in the repository or release.

These checks exercise the bundled optimizer on native Figma-exported PDFs. They do not replace the remaining interactive Figma export acceptance checklist.

## Native Figma verification (0.1.7)

The 0.1.5 standalone-browser test did not cover the actual nested plugin environment: its Web Crypto dependency caused recognized ICC images to be retained inside Figma. Version 0.1.7 removes that dependency and adds an isolated-iframe hash regression with `window.crypto` unavailable.

Verified in Figma desktop with two selected 1200 × 1700 frames, combined PDF, 72 ppi and Original vectors. The UI reported 1.63 MB; the downloaded PDF was 1,630,772 bytes with two pages. Color images and masks measured 792 × 432 and 81 × 81. The automatic page/frame filename was present in the save dialog. Both downloaded pages were opened and viewed in Adobe Acrobat without a warning. The user's earlier intermittent Acrobat warning was not reproduced on the earlier 288 ppi file either; no fix for that warning is asserted. Native ZIP and broader export acceptance remain pending.

## Page inclusion verification (0.3.0)

Automated controller tests verify that only requested included pages are exported, in order, and that empty/duplicate/unselected ID requests remain invalid. Browser tests use the production bundle to toggle inclusion, drag and keyboard-reorder rows, retain exclusions across revisions, reset them when frames leave selection, and check translated labels in all nine languages. Downloaded PDFs and ZIPs are parsed to verify excluded pages are absent in combined, individual-frame and section modes. Fully excluded sections produce no empty PDF; all-excluded selections disable export. Toggling inclusion invalidates cached size and download bytes.

- [ ] In Figma desktop, exclude a middle page and an entire section; download and inspect the resulting documents.
- [ ] Restore a page, reorder it using the handle, recalculate and confirm page order.

These new interactions are automatically verified; their native Figma acceptance remains pending.

## Scroll and window regression verification (0.3.1)

Browser checks scroll a 30-page list, toggle a visible eye twice, deliver a thumbnail and change language, verifying that both nested-list and document scroll offsets remain unchanged. Layout checks verify the 650 px height cap, reduced height on a shorter screen, reserved 10 px scrollbar gutters and opaque thumbs in light/dark themes. Native Figma verification of the new sizing remains pending.

## PDF import verification (0.4.0)

Browser checks exercise the production bundle with synthetic PDFs: separate text/vector/image layers, page selection, rotated page dimensions, whole-page fallback, invalid-file recovery, cancellation, all nine locales, clipping masks and character spacing, Cyrillic text from an embedded subset font, and encrypted PDFs with wrong-password retry. An opaque sandbox iframe test verifies offline previews without Web Crypto. Runtime HTTP requests are checked in the basic import test. Host tests verify transactional creation, font reporting, invalid transforms, sequential pages, cancellation during font loading and target-page changes.

Native Figma API validation imported a synthetic page as an image rectangle, editable text and vector paths, and another as editable text with a clipping mask and spacing. Helvetica was unavailable in that environment and correctly reported as replaced by Inter. The temporary verification sections were removed after visual inspection. This validates native layer creation, not the entire desktop file-picker workflow.

A local two-page Figma export completed the browser import path with both pages retained as images. Its soft masks, transparency groups, patterns and luminosity blending are outside the editable converter's current support. This check confirms the fallback path on a working design document; it does not demonstrate editable reconstruction of that document. No private PDF content is included in the repository or release.

Remaining acceptance: desktop file drop/password entry; a varied corpus of Figma, InDesign and Illustrator PDFs; rotated/skewed typography; CJK/RTL typography; visual comparisons of complex clipping/transparency and substituted fonts. Unsupported effects fall back by whole page.

## Shared footer verification (0.4.1)

Browser checks verify one shared donation action and language control across both tabs, keyboard language selection/Escape, all nine import translations, a stable 650 px window height across modes/content/languages and adaptation to shorter screens. Existing export, import and scroll-position tests remain part of the suite.
