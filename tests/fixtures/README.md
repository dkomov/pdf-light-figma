# Synthetic import fixtures

`password.pdf` contains one blank 200 × 300 pt page, protected with the test password `pdf-light` (owner password: `test-owner`). It contains no user data. Generated with pypdf:

```python
from pypdf import PdfWriter
w = PdfWriter()
w.add_blank_page(width=200, height=300)
w.add_metadata({'/Title': 'PDF Light password test'})
w.encrypt('pdf-light', owner_password='test-owner', algorithm='RC4-128')
w.write('password.pdf')
```

This legacy encryption is used only to test password entry, not as a security recommendation. Other fixtures are generated during tests with pdf-lib and test-only fontkit; embedded-font tests use PDF.js's bundled Liberation Sans with its included font license.
