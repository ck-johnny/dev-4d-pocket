# dev-4d-pocket regression guide

## Scope and ownership

The [static website](docs/index.html) and [Chrome popup](manifest.json) share [one implementation](docs/app.js), [case, cron and time utilities](docs/utilities.js) and [one QR encoder](docs/qr.js). Inputs and results stay local. Keep developer files outside the published docs directory.

## Regression checks

Use [the change workflow](AGENTS.md) before editing. Start with the affected IDs and trace adjacent consumers. These scenarios cover priority risks. Follow the linked requirements for the full behavior.

| ID | Behavior to preserve | Regression check | Evidence |
| --- | --- | --- | --- |
| DEV1 | Each selected character group contributes to the requested password length. A password is made on open and replaced on every change, so an old one cannot be copied. Generation stays local. | Open the tool and expect a password. Change the length and a group, and check each change replaces it. Deselect all groups, then enter a length of 3, and check each message sits beside its cause with Copy disabled. Use a valid subset with similar characters excluded. | [Tool checks](tests/tools.test.mjs) |
| DEV2 | The counter splits commas and newlines, trims whitespace and keeps case by default. It counts as you type. The table lists the most frequent items first and the JSON keeps the order typed. | Try A, a and blank lines. Toggle case folding and compare the total, unique count, table order and JSON including a literal __proto__ key. Clear the list and check Copy JSON is disabled. | [Counter tests](tests/tools.test.mjs) |
| DEV3 | Both entry points expose the same tools. A link that names a tool opens it. Any other address reopens the last tool, or the password tool on a first visit. Only that tool's name is stored. Copy failure leaves the result selectable. | Visit all ten tabs and return. Reopen the page with no address and expect the last tool. Open an unknown address in a fresh profile and expect the password tool. Check storage holds one entry. Deny clipboard access, then verify the visible selection and keyboard copy instructions. | [Navigation and copy tests](tests/tools.test.mjs), [Use both surfaces](README.md) |
| DEV4 | One pasted text converts to every format at once, in the chosen direction. Every format says what it is for, with an example the converter really produces. A format with no result says why in one line after the others, and leaves the others working. No result outlives its text. | Paste 你好 and compare each row. Switch to Decode and paste each result back. Try malformed Base64, percent and hex input, a JWT, and plain text. Check a long result is shown in full. Clear the text and check only the explanations remain. | [Converter tests](tests/tools.test.mjs) |
| DEV5 | The QR code holds exactly the typed text inside a four-module quiet zone. Each level says what it survives and holds. Text over the limit gets a message that names a level that fits, never a stale or partial code. | Scan a link and 你好 with a phone, on screen and from the downloaded PNG. Change the level and compare its explanation. Exceed the limit of 2,953 bytes at Low, then clear the text and check both buttons are disabled. | [QR tests](tests/tools.test.mjs) |

## Tool and search checks

These requirements apply to both entry points. Run the [tool tests](tests/tools.test.mjs) and repeat the checks below on the website and popup.

| ID | Tool and first version | Acceptance check |
| --- | --- | --- |
| DEV6 | URL Parser splits an absolute URL into its components and lists decoded query parameters in order. Never visit the address. | Try `https://example.com:8080/a?tag=a+b&tag=b#top`. Check the port, both tags, the space and the fragment. Replace the URL with invalid text and check that all old values disappear. |
| DEV7 | JWT Inspector separates the header and payload, explains time claims and keeps the DEV4 signature warning. | Paste a disposable token with a large integer and an expiry. Check the exact digits, UTC time and warning. Try a broken payload and a five-part encrypted token. |
| DEV8 | UUID Generator defaults to one random version 4 UUID and accepts batches of 1 to 100 using browser cryptography. | Check the version and variant, regenerate and copy the new value. Try an empty count and 101. |
| DEV9 | Cron Parser explains a five-field schedule and previews upcoming runs in UTC. | Check `0 9 * * 1-5` across a weekend, a step, an invalid minute and an impossible date. |
| DEV10 | Text Case Converter shows common programming and prose cases together. | Check `HTTPServer ID` becomes `http_server_id`, `httpServerId` and `http-server-id`. Clear the input and check Copy is disabled. |
| DEV11 | Timezone Converter starts at the device time and converts to UTC, or to America/New_York if the device uses UTC. It uses the browser's time zone rules. | Check a date change across midnight and both a missing and a repeated local time. |
| DEV12 | Search opens with `/` or a visible control. Each query word must start a word in the title or the link's `data-keywords`, ignoring case. Prefer exact title words, then exact keywords, then prefixes. Break ties in navigation order. | Check `token`, `unique` and `snake` against the decisions below. Try mixed case, a misspelling, no match, arrows, Enter and Escape. Type `/` inside a URL. Check that opening and cancelling search leaves the current tool and storage unchanged. |

## Verification

Record results by ID with revision, environment, commands, observed outcomes and remaining gaps. Recheck affected behavior after changes.

On 2026-12-31, working changes over `c766565` on macOS, Node 25.5.0 and Chrome for Testing (Playwright build 1255).

- **DEV1–DEV12.** `node --test tests/tools.test.mjs` passed 31 of 31. The 21 previous checks passed before the change. The new [duplicate ID check](tests/tools.test.mjs) and the existing control check both caught the [Title Case collision](LESSONS.md#l1--2026-12-31--dev3-dev10--candidate--project) before the fix.
- **DEV1–DEV5, DEV12.** Opened the local HTML file, reloaded the unpacked extension in a temporary profile and tested its page. Password changes, list counts, the existing JWT decoder, QR limits and whole module widths passed. Checked typed slashes, keyword searches, no match, click, arrows, Enter, Escape, unknown addresses and reopening. Only the tool name was in storage. All requests were local. No page errors or horizontal overflow across ten tools at nine website widths from 320 to 1600px and at 410px in the extension.
- **DEV6–DEV11.** On both pages checked duplicate query parameters and invalid URLs, a Bearer token with a large number and a timestamp, an encrypted token, UUID regeneration and batch limits, weekday and impossible cron schedules, case conversion and clearing, and skipped and repeated Berlin times. Clipboard stubs checked the copied Title Case value and selection on denial.
- **DEV3, DEV10, DEV12, toolbar popup.** Opened the actual 410px popup and dispatched keyboard and input events for one keyword per tool. Each opened its intended tool without sideways scrolling. Checked Title Case, a refused copy and storage. The full form checks ran in the extension tab. System clipboard writes, a screen reader, the hosted site and other browsers were not tested.

The redesign on top of `5aad399`, checked on 2026-12-25 with Node 25.5.0 and Chrome for Testing (Playwright build 1255) on macOS. The website only: the extension was not opened.

- **DEV1 to DEV5, Node:** `node --test tests/tools.test.mjs` passed 21 of 21 with simulated form controls. Thirty-three deliberate breaks in a scratch copy each failed the suite.
- **DEV1 and DEV2, website:** served from localhost and driven with real typing and clicks. The password tool opened with a 20-character password, replaced it on a length change and on Regenerate, and showed each message beside its cause with Copy disabled. The counter updated as text was typed, sorted its table and cleared.
- **DEV3, website:** a first visit opened the password tool, and a visit with no address or an unknown one reopened the last tool. Storage held one entry, the tool's name. The page's own icons loaded, and an image from a `data:` address or another site was refused. There were no other console or policy messages.
- **DEV4, website:** on the first key the result boxes fitted their text. A long link showed in full in every box but one, which reached its height limit and scrolled. A pasted JWT showed its whole payload first, with the six formats that did not match listed below it. Clear left only the explanations.
- **DEV5, website:** every code measured a whole number of device pixels per module at 1280px and 880px wide, and at 1280px and 390px at double density, from 36 to 2,953 bytes. On a standard screen a code of 101 modules was 606px wide and one of 185 was 555px, which is what the previous 668px column gives. The message for text over the limit named the level that fits.
- **Layout, website:** no sideways scrolling from 320px to 1600px wide on any tool. Light and dark were both checked by eye. The error correction levels moved with the arrow keys and showed a focus outline.

Remaining gaps for the redesign: the extension shares these files and was not rechecked. No phone has scanned a code and no captured code was decoded after the layout change. Copy, Copy image and Download PNG were not clicked. Only one browser was used and no screen reader. At three times pixel density and phone width, the largest code gets 4.5 device pixels per module, under a rule this change did not touch.

Earlier checks on top of `93cc7cb`, on the same day and tools. The encoder and converters have not changed since. The layout results are replaced by the list above.

- **DEV1 to DEV5, Node:** `node --test tests/tools.test.mjs` passed 14 of 14 with simulated form controls. Sixteen deliberate breaks in a scratch copy each failed the suite.
- **DEV5, encoder:** all 2,560 combinations of size, level and mask matched the npm `qrcode` 1.5.4 encoder module for module. `jsQR` 1.4.0 read back 318 of 320 automatically masked codes. Its two misses were size 23 at Low, where it also fails on the reference encoder's identical output.
- **DEV3 to DEV5, website:** served from localhost and driven with real typing and clicks. Every converter row matched, tabs switched, an unknown address opened the password tool, and Copy, Download PNG and Copy image worked. There were no console or policy errors and only four same-origin requests. Downloaded PNGs decoded at every size tried, up to 177 modules. On-screen captures decoded at every size at the website width.
- **DEV1 and DEV2, website:** a password was generated and cleared when the length changed. The counter matched its test sample.
- **DEV1, DEV3 to DEV5, extension:** loaded unpacked with no warnings. The extension page ran at 410px with the converter, the QR download and the password tool working. The toolbar popup opened 410px wide without sideways scrolling. At double pixel density, on-screen captures decoded at every size at popup width, and at website width with the popup class removed from the extension page.

Remaining gaps: no phone has scanned a code. Clipboard denial is simulated only. Copy and Copy image were not exercised inside the extension. The page was opened over localhost, not from a file or GitHub Pages. At popup width on a standard-density screen only, on-screen decoding was unreliable from about 1,200 bytes, so the tool points to the download. Screens scaled between those two densities were not tried. Four tabs wrap to two rows in the popup, which makes every tool 43px taller there.

Run `node --test tests/tools.test.mjs`, open the local HTML file, and reload the unpacked extension. Repeat the privacy and clipboard checks on both surfaces with disposable inputs.

## Decisions

Keep the website and extension local and aligned. Record changes to validation and defaults in the shared guide. Keep IDs stable. Explain intentional changes, replacements and compatibility effects with the affected requirement.

- **2026-12-31 · DEV6–DEV11 · Website and Chrome popup.** Implement all six planned tools together with DEV12 in this change. The tool plan now covers working URL Parser (DEV6), JWT Inspector (DEV7), UUID Generator (DEV8), Cron Parser (DEV9), Text Case Converter (DEV10) and Timezone Converter (DEV11) tabs. Keep JWT decoding in Encode / decode (DEV4).
- **2026-12-31 · DEV3, DEV12 · Website and Chrome popup.** Add `/` search now for all ten tools by name and explicit feature keywords. Match `token` to JWT Inspector, `unique` to UUID Generator and `snake` to Text Case Converter. Exclude fuzzy guesses so results reflect what each tool does. Preserve typing in fields and store only the last opened tool.
- **Every tool updates as you type.** Each result is rewritten on each change. On 2026-12-25 this replaced the Generate and Count buttons, so a changed setting now replaces a password instead of clearing it.
- **DEV1 strength** is always shown. The threshold is unchanged: at least 16 characters and about 80 bits.
- **DEV2 table** shows at most 200 rows, most frequent first, so a long list stays quick to type in. The JSON always has every item.
- **DEV3 storage** holds one entry, the name of the last tool opened. Nothing typed or generated is stored. A browser that blocks storage opens the password tool.
- **DEV4 Unicode escape** changes only non-ASCII characters and leaves backslashes alone. Text that already contains `\u` escapes therefore does not round-trip.
- **DEV4 HTML entities** decode numeric and common named entities. Others stay as written, with a note.
- **DEV4 Decode** shows a note and no result when a format leaves the text unchanged, so real matches stand out.
- **DEV4 rows** with no result shrink to one line of name and reason, after the rows that have one. With no text, a row shows only its explanation.
- **Explanations are checked against the tool.** The tests compare each format example with the converter's output and each level's limit with the encoder's. Change the wording in the page and the tests together.
- **Result boxes** grow to fit their text up to 17rem, then scroll.
- **DEV4 Base64** that decodes to bytes that are not UTF-8 text shows those bytes as hex.
- **DEV4 JWT** decoding never checks the signature. It re-indents the token's own JSON so long numbers stay exact.
- **DEV5 encoder** is our own byte-mode implementation, so the project keeps no dependencies. The golden values in the tests come from npm `qrcode` 1.5.4. Regenerate them from a reference encoder, never from `docs/qr.js`.
- **DEV5 preview** shows a whole number of pixels per module, because uneven module widths stopped dense codes from decoding. The stylesheet does this from a custom property the script sets. A dense code takes the full width of the page, up to 668px, which keeps the sizes it had before the two-column layout.
- **Content-Security-Policy** allows images from the site itself, for the icon, and nothing else new. The QR code is drawn on a canvas, which needs no image or network permission.
- **Icon candidates** live in `icons/`, outside the published folder. `docs/icon.svg` is a copy of the one in use, with PNG copies at 32 and 180 pixels.
