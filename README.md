# 4D Pocket

A static developer toolbox for GitHub Pages and a Chrome extension. Both versions use the same files in `docs/` and process inputs locally.

- **Password generator** uses browser cryptography and lets you choose length, character groups, and whether to exclude visually similar characters.
- **List counter** splits items on commas or line breaks, trims surrounding whitespace, and produces JSON. Matching is case-sensitive by default.
- **Encode / decode** takes one pasted text and shows every format at once: Base64, Base64URL, URL percent-encoding, Unicode escapes, UTF-8 bytes as hex or `\x` escapes, HTML entities and JSON strings. Switch to Decode to read any of them back, or to read a JWT's header and payload. The JWT signature is not checked.
- **QR code** turns text or a link into a QR code as you type, with a choice of error correction, a PNG download and an image copy. A code holds up to 2,953 bytes at the lowest level.

## Website

[Open 4D Pocket](https://ck-johnny.github.io/dev-4d-pocket/) or open `docs/index.html` in a browser to run locally. GitHub Pages publishes the `/docs` folder from `main` over HTTPS.

The generator recommends at least 16 characters, with longer passwords for smaller character sets. You can still generate shorter passwords when a service requires them.

## Chrome extension

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Select **Load unpacked** and choose the project folder containing `manifest.json`.
3. Open **4D Pocket** from Chrome’s Extensions menu.
