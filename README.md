# 4D Pocket

A static developer toolbox for GitHub Pages and a Chrome extension. Both versions use the same files in `docs/` and process inputs locally. Every tool updates as you type.

## Find a tool

Press **/** outside an input or click **Search tools**. Type a tool name or a feature, then use **↑** and **↓** to choose a result and **Enter** to open it. You can also click a match. **Escape** closes search without switching tools.

Try `token` for JWT Inspector, `unique` for UUID Generator or `snake` for Text Case Converter. Each word must match the beginning of a name or keyword, ignoring case. Search makes no spelling guesses. Inside a text field, `/` types normally.

## Tools

- **Password generator** uses browser cryptography. It makes a password as soon as it opens and a new one whenever you change the length, the character groups, or whether to exclude visually similar characters. Regenerate makes another with the same settings.
- **List counter** splits items on commas or line breaks and trims surrounding whitespace. It shows the total, a table with the most frequent items first, and the counts as JSON. Matching is case-sensitive by default.
- **Encode / decode** takes one pasted text and shows every format at once: Base64, Base64URL, URL percent-encoding, Unicode escapes, UTF-8 bytes as hex or `\x` escapes, HTML entities and JSON strings. Each format says what it is for and shows an example. Switch to Decode to read any of them back, or to read a JWT's header and payload. The JWT signature is not checked.
- **QR code** turns text or a link into a QR code, with a PNG download and an image copy. Each error correction level says how much damage it survives and how much text it holds. A code holds up to 2,953 bytes at the lowest level.
- **URL Parser** breaks a complete URL into copyable JSON without visiting it. It lists decoded query parameters separately, keeping their order and repeated keys.
- **JWT Inspector** shows the header and payload separately and translates `iat`, `nbf` and `exp` into UTC. It accepts a Bearer prefix. It does not verify the signature or establish that a token is trustworthy.
- **UUID Generator** creates 1 to 100 random version 4 UUIDs at a time. Regenerate replaces the batch. Copy gives you one UUID per line.
- **Cron Parser** explains a five-field expression and previews the next five runs in UTC. Try `0 9 * * MON-FRI` for 09:00 on weekdays. Use lists, ranges, steps on wildcards or ranges, and three-letter month or weekday names. It never schedules a job.
- **Text Case Converter** shows snake_case, camelCase, PascalCase, kebab-case, CONSTANT_CASE, Title Case, lowercase and UPPERCASE together. For example, `HTTPServer ID` becomes `http_server_id`.
- **Timezone Converter** converts a date and time between named zones. It flags skipped local times and shows both possible results when a clock change repeats an hour. **Now** fills in the current time in the source zone.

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
