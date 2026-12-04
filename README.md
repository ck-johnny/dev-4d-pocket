# 4D Pocket

A static developer toolbox for GitHub Pages and a Chrome extension. Both versions use the same files in `docs/` and process inputs locally.

- **Password generator** uses browser cryptography and lets you choose length, character groups, and whether to exclude visually similar characters.
- **List counter** splits items on commas or line breaks, trims surrounding whitespace, and produces JSON. Matching is case-sensitive by default.

## Website

Open `docs/index.html` in a browser to run locally. On GitHub, set **Settings → Pages → Build and deployment** to deploy from the `main` branch and the `/docs` folder.

## Chrome extension

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Select **Load unpacked** and choose the project folder containing `manifest.json`.
3. Open **4D Pocket** from Chrome’s Extensions menu.
