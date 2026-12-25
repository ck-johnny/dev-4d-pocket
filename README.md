# 4D Pocket

A static developer toolbox for GitHub Pages and a Chrome extension. Both versions use the same files in `docs/` and process inputs locally. Every tool updates as you type.

- **Password generator** uses browser cryptography. It makes a password as soon as it opens and a new one whenever you change the length, the character groups, or whether to exclude visually similar characters. Regenerate makes another with the same settings.
- **List counter** splits items on commas or line breaks and trims surrounding whitespace. It shows the total, a table with the most frequent items first, and the counts as JSON. Matching is case-sensitive by default.
- **Encode / decode** takes one pasted text and shows every format at once: Base64, Base64URL, URL percent-encoding, Unicode escapes, UTF-8 bytes as hex or `\x` escapes, HTML entities and JSON strings. Each format says what it is for and shows an example. Switch to Decode to read any of them back, or to read a JWT's header and payload. The JWT signature is not checked.
- **QR code** turns text or a link into a QR code, with a PNG download and an image copy. Each error correction level says how much damage it survives and how much text it holds. A code holds up to 2,953 bytes at the lowest level.

## Website

[Open 4D Pocket](https://ck-johnny.github.io/dev-4d-pocket/) or open `docs/index.html` in a browser to run locally. GitHub Pages publishes the `/docs` folder from `main` over HTTPS.

The generator recommends at least 16 characters, with longer passwords for smaller character sets. You can still generate shorter passwords when a service requires them.

The site reopens the tool you used last. That tool's name is the only thing it stores, and it stays on your device. Nothing you type or generate is stored or sent. The colours follow your system's light or dark setting.

## Chrome extension

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Select **Load unpacked** and choose the project folder containing `manifest.json`.
3. Open **4D Pocket** from Chrome’s Extensions menu.

## Icon

`icons/` holds three candidates. `docs/icon.svg` is a copy of the one in use, `icons/a-monogram.svg`, with PNG copies at 32 and 180 pixels beside it.
