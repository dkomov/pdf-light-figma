# Contributing

Bug reports, translations, documentation and focused improvements are welcome.

1. Open an issue for substantial behavior or architecture changes.
2. Fork the repository and make a branch from `main`.
3. Use Node.js 24, run `npm ci`, then `npm run check` and `npm run test:ui`.
4. Run `npm run format` before submitting a pull request.
5. Explain the problem, resulting behavior and validation. Include screenshots for UI changes and generated, non-confidential fixtures for PDF changes.

Use concise English [Conventional Commit](https://www.conventionalcommits.org/) messages, such as `fix: preserve shared image resolution` or `docs: explain development installation`. Keep unrelated changes separate.

Translations live in `src/locales.json`. Preserve placeholders and translate complete sentences. Do not translate user-generated frame names. Check long labels, empty/error states, keyboard navigation and both themes.

For PDF changes, test transparency, nested transforms, reused images and unsupported encodings. Never claim lossless behavior without proving it. Do not upload private client documents, access tokens, or personal data in issues or fixtures.

By contributing, you agree that your contributions may be distributed under the repository's MIT license. Be respectful; see [Code of Conduct](CODE_OF_CONDUCT.md).
