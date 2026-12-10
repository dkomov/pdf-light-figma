# Privacy

PDF Light runs in the Figma plugin sandbox and its local iframe. The manifest declares `networkAccess.allowedDomains: ["none"]`. It contains no analytics, tracking SDK, remote processing, API keys, or account login.

Selected frame names, native PDF bytes and small thumbnails are passed from the Figma sandbox to the plugin iframe on the same device. The iframe processes them in memory and creates a browser download. Cached bytes are cleared when selection/settings change or the plugin closes. Figma itself remains subject to its own service and document-storage behavior.

Imported PDF bytes, entered passwords and previews are held in memory while the file is open in the plugin. Loading another file or closing the plugin releases them. PDF.js resources are bundled; no PDF bytes are uploaded to an external conversion service. Imported layers are written to the current Figma document and follow Figma’s normal storage and collaboration behavior. The plugin does not persist PDF passwords.

Only the chosen interface language is stored in Figma client storage. File names, PDFs and selected frame IDs are not persisted by the plugin. Downloads are saved wherever Figma/browser/the OS asks you to save them.

“Say thanks” deliberately opens the author's PayPal donation page in the default browser. It does not send document contents. PayPal's own privacy policies apply to that page. Donations are optional.
