"use strict";

const groups = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.<>?"
};

function generatePassword(length, pools) {
  const alphabet = pools.join("");
  const poolMasks = pools.flatMap((pool, index) => Array(pool.length).fill(1 << index));
  const requiredMask = (1 << pools.length) - 1;
  const bytes = new Uint8Array(256);
  const limit = 256 - (256 % alphabet.length);
  let offset = bytes.length;

  // Reject out-of-range bytes and candidates that omit a required group.
  // This keeps the distribution uniform over all valid passwords.
  for (;;) {
    let password = "";
    let seenGroups = 0;
    while (password.length < length) {
      if (offset === bytes.length) {
        crypto.getRandomValues(bytes);
        offset = 0;
      }
      const byte = bytes[offset++];
      if (byte < limit) {
        const index = byte % alphabet.length;
        password += alphabet[index];
        seenGroups |= poolMasks[index];
      }
    }
    if (seenGroups === requiredMask) return password;
  }
}

function countItems(list, ignoreCase) {
  const counts = new Map();
  let total = 0;
  for (const rawItem of list.split(/[,\r\n]/)) {
    const item = rawItem.trim();
    if (!item) continue;
    const key = ignoreCase ? item.toLowerCase() : item;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    total++;
  }
  return { counts, total };
}

// A conversion that does not apply to the text. Its message is shown beside that format.
class Unconvertible extends Error {}

const utf8 = new TextEncoder();
// ignoreBOM keeps a leading U+FEFF, so decoded text matches what was encoded.
const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const base64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function requireWellFormed(text) {
  if (/\p{Cs}/u.test(text)) {
    throw new Unconvertible("This text has an unpaired surrogate, so it has no UTF-8 bytes.");
  }
}

// TextEncoder alone would silently replace an unpaired surrogate with U+FFFD.
function textBytes(text) {
  requireWellFormed(text);
  return utf8.encode(text);
}

function bytesText(bytes) {
  try {
    return strictUtf8.decode(bytes);
  } catch {
    throw new Unconvertible("These bytes are not UTF-8 text.");
  }
}

function toBase64(bytes) {
  let encoded = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    encoded += base64Alphabet[chunk >> 18] + base64Alphabet[(chunk >> 12) & 63]
      + (i + 1 < bytes.length ? base64Alphabet[(chunk >> 6) & 63] : "=")
      + (i + 2 < bytes.length ? base64Alphabet[chunk & 63] : "=");
  }
  return encoded;
}

// Accepts the standard and URL-safe alphabets, with or without padding.
function fromBase64(input) {
  const body = input.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/").replace(/={1,2}$/, "");
  if (!body || /[^A-Za-z0-9+/]/.test(body) || body.length % 4 === 1) {
    throw new Unconvertible("Not valid Base64.");
  }
  const bytes = new Uint8Array(Math.floor(body.length * 3 / 4));
  let buffer = 0;
  let bits = 0;
  let length = 0;
  for (const char of body) {
    buffer = ((buffer << 6) | base64Alphabet.indexOf(char)) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[length++] = (buffer >> bits) & 255;
    }
  }
  return bytes;
}

function toHex(bytes, prefix = "", separator = " ") {
  return Array.from(bytes, (byte) => prefix + byte.toString(16).padStart(2, "0")).join(separator);
}

// Accepts plain hex and the 0x, \x, space, comma, colon and dash forms people paste.
function fromHex(input) {
  const digits = input.replace(/0x|\\x|[\s,:;-]/gi, "");
  if (!digits || /[^0-9a-f]/i.test(digits)) throw new Unconvertible("Not hex bytes.");
  if (digits.length % 2) throw new Unconvertible("Hex bytes need an even number of digits.");
  return Uint8Array.from(digits.match(/../g), (pair) => parseInt(pair, 16));
}

const htmlEscapes = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
// Common names only. A full list has over two thousand entries.
const htmlNames = new Map(Object.entries({
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•",
  middot: "·", deg: "°", euro: "€", pound: "£", yen: "¥", cent: "¢", times: "×", divide: "÷",
  laquo: "«", raquo: "»", larr: "←", rarr: "→",
}));

function decodeHtmlEntities(text) {
  let skipped = false;
  const value = text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g, (entity, decimal, hex, name) => {
    if (name) {
      if (htmlNames.has(name)) return htmlNames.get(name);
    } else {
      const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
      const isCharacter = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
      if (isCharacter) return String.fromCodePoint(code);
    }
    skipped = true;
    return entity;
  });
  return { value, note: skipped ? "Entities this tool does not recognise are left as written." : "" };
}

// Re-indents valid JSON without re-serialising its values, so long numbers stay exact.
function indentJson(json) {
  const emptyContainer = /\s*([}\]])/y;
  let indented = "";
  let depth = 0;
  const newline = () => "\n" + "  ".repeat(depth);
  for (let i = 0; i < json.length; i++) {
    const char = json[i];
    if (char === '"') {
      let end = i + 1;
      while (end < json.length && json[end] !== '"') end += json[end] === "\\" ? 2 : 1;
      indented += json.slice(i, end + 1);
      i = end;
    } else if (char === "{" || char === "[") {
      emptyContainer.lastIndex = i + 1;
      const empty = emptyContainer.exec(json);
      if (empty) {
        indented += char + empty[1];
        i = emptyContainer.lastIndex - 1;
      } else {
        depth++;
        indented += char + newline();
      }
    } else if (char === "}" || char === "]") {
      depth--;
      indented += newline() + char;
    } else if (char === ",") {
      indented += char + newline();
    } else if (char === ":") {
      indented += ": ";
    } else if (!/\s/.test(char)) {
      indented += char;
    }
  }
  return indented;
}

function jwtParts(text) {
  const parts = text.trim().split(".");
  if (parts.length === 5) {
    throw new Unconvertible("This token is encrypted (five parts), so it cannot be read without its key.");
  }
  if (parts.length !== 3) throw new Unconvertible("Not a JWT. It needs three parts separated by dots.");
  return ["header", "payload"].map((name, index) => {
    try {
      const json = bytesText(fromBase64(parts[index]));
      const parsed = JSON.parse(json);
      if (typeof parsed !== "object" || parsed === null) throw new Unconvertible();
      return { json, parsed };
    } catch {
      throw new Unconvertible(`Not a JWT. The ${name} is not Base64URL-encoded JSON.`);
    }
  });
}

function decodeJwt(text) {
  const [header, payload] = jwtParts(text);
  return {
    value: indentJson(`{"header":${header.json},"payload":${payload.json}}`),
    note: "The signature is not checked.",
  };
}

// Each format converts the whole text. A missing direction hides that format's row.
// A converter returns the result, or { value, note }, or throws Unconvertible.
const converters = {
  base64: {
    encode: (text) => toBase64(textBytes(text)),
    decode(text) {
      const bytes = fromBase64(text);
      try {
        return strictUtf8.decode(bytes);
      } catch {
        return { value: toHex(bytes), note: `Not UTF-8 text, so the ${bytes.length} decoded bytes are shown as hex.` };
      }
    },
  },
  base64url: {
    encode: (text) => toBase64(textBytes(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  },
  url: {
    encode(text) {
      requireWellFormed(text);
      return encodeURIComponent(text);
    },
    decode(text) {
      try {
        return decodeURIComponent(text);
      } catch {
        throw new Unconvertible("Not valid percent-encoding.");
      }
    },
  },
  unicode: {
    // Only non-ASCII is escaped, so existing backslashes and escapes pass through.
    encode: (text) => text.replace(/[^\x00-\x7f]/g, (unit) => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0")),
    decode: (text) => text.replace(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})|\\U([0-9a-fA-F]{8})/g, (escape, braced, short, long) => {
      const code = parseInt(braced ?? short ?? long, 16);
      if (code > 0x10ffff) throw new Unconvertible(`${escape} is beyond the last code point, U+10FFFF.`);
      return String.fromCodePoint(code);
    }),
  },
  hex: {
    encode: (text) => toHex(textBytes(text)),
    decode: (text) => bytesText(fromHex(text)),
  },
  hexescape: {
    encode: (text) => toHex(textBytes(text), "\\x", ""),
  },
  html: {
    encode(text) {
      requireWellFormed(text);
      return text.replace(/[&<>"']|[^\x00-\x7f]/gu, (char) =>
        htmlEscapes.get(char) ?? `&#x${char.codePointAt(0).toString(16).toUpperCase()};`);
    },
    decode: decodeHtmlEntities,
  },
  json: {
    encode: (text) => JSON.stringify(text),
    // Text pasted without its quotes is read as the inside of a string.
    decode(text) {
      const trimmed = text.trim();
      try {
        return JSON.parse(trimmed.startsWith('"') ? trimmed : `"${text}"`);
      } catch {
        throw new Unconvertible("Not a valid JSON string.");
      }
    },
  },
  jwt: {
    decode: decodeJwt,
  },
};

document.body.classList.toggle("popup", location.protocol === "chrome-extension:");

const count = (number) => number.toLocaleString("en-US");

// Result boxes grow to show all of their text. The stylesheet caps the height.
const resultBoxes = document.querySelectorAll("textarea[readonly]");
function fitToText(box) {
  box.style.height = "auto";
  // A box in a hidden tool has no height to measure. It is fitted when its tool opens.
  if (box.scrollHeight) box.style.height = `${box.scrollHeight + 2}px`;
}

function fitResults() {
  for (const box of resultBoxes) fitToText(box);
}

const toolLinks = document.querySelectorAll(".tool-nav a");
const toolKey = "4d-pocket-tool";

// Storage can be switched off. The tools work the same without it.
function lastTool() {
  try {
    return localStorage.getItem(toolKey);
  } catch {
    return null;
  }
}

function showActiveTool() {
  const targets = Array.from(toolLinks, (link) => link.getAttribute("href"));
  // An address that names a tool wins. Otherwise the last tool opened, then the first one.
  const active = [location.hash, lastTool(), targets[0]].find((target) => targets.includes(target));
  for (const link of toolLinks) {
    const target = link.getAttribute("href");
    const isActive = target === active;
    document.querySelector(target).hidden = !isActive;
    if (isActive) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  document.title = `${document.querySelector(`${active}-title`).textContent} · 4D Pocket`;
  // Only the tool's name is kept. Nothing typed into a tool is ever stored.
  try {
    localStorage.setItem(toolKey, active);
  } catch {
    // The next visit opens the first tool.
  }
  fitResults();
}

window.addEventListener("hashchange", showActiveTool);
window.addEventListener("resize", fitResults);
showActiveTool();

const search = document.querySelector("#tool-search");
const suggestions = document.querySelector("#suggestions");
const results = document.querySelector("#tool-results");
const noResults = document.querySelector("#no-results");
const catalogue = Array.from(toolLinks, (link) => {
  const target = link.getAttribute("href");
  const title = document.querySelector(`${target}-title`).textContent;
  const names = searchWords(title);
  return { link, title, names, words: names.concat(searchWords(link.dataset.keywords)) };
});

function searchWords(text) {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

let matches = [];
let selectedIndex = 0;
function selectResult(index) {
  selectedIndex = index;
  for (const [i, child] of Array.from(results.children).entries()) {
    child.setAttribute("aria-selected", String(i === index));
  }
  const selected = results.children[index];
  if (selected) {
    search.setAttribute("aria-activedescendant", selected.id);
    selected.scrollIntoView({ block: "nearest" });
  } else {
    search.removeAttribute("aria-activedescendant");
  }
}

function openResult(tool) {
  search.blur();
  tool.link.focus();
  tool.link.click();
}

function findTools() {
  const query = searchWords(search.value);
  // Every term must start a name or an explicit keyword. Prefer whole names and words.
  const rank = ({ names, words }) => query.reduce((score, term) =>
    score + (names.includes(term) ? 2 : words.includes(term) ? 1 : 0), 0);
  matches = search.value.trim() && !query.length ? [] : catalogue
    .filter(({ words }) => query.every((term) => words.some((word) => word.startsWith(term))))
    .sort((a, b) => rank(b) - rank(a));
  suggestions.hidden = false;
  noResults.hidden = matches.length > 0;
  search.setAttribute("aria-expanded", "true");
  results.replaceChildren(...matches.map((tool, i) => {
    const option = document.createElement("div");
    option.id = `result-${i}`;
    option.setAttribute("role", "option");
    option.textContent = tool.title;
    // Keep focus on the input through the click, including when a result is already active.
    option.addEventListener("mousedown", (event) => event.preventDefault());
    option.addEventListener("click", () => openResult(tool));
    return option;
  }));
  selectResult(0);
}

search.addEventListener("focus", findTools);
search.addEventListener("input", findTools);
search.addEventListener("blur", () => {
  suggestions.hidden = true;
  search.value = "";
  search.setAttribute("aria-expanded", "false");
  search.removeAttribute("aria-activedescendant");
});
search.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    search.blur();
  } else if (event.key === "Enter" && matches.length) {
    event.preventDefault();
    openResult(matches[selectedIndex]);
  } else if (["ArrowDown", "ArrowUp"].includes(event.key) && matches.length) {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    selectResult((selectedIndex + step + matches.length) % matches.length);
  }
});
window.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.defaultPrevented || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey || event.target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)) return;
  event.preventDefault();
  search.focus();
});

const passwordForm = document.querySelector("#password-form");
const passwordLength = document.querySelector("#length");
const lengthError = document.querySelector("#length-error");
const passwordError = document.querySelector("#password-error");
const passwordStrength = document.querySelector("#password-strength");
const passwordOutput = document.querySelector("#password-output");
const passwordStatus = document.querySelector("#password-status");
const passwordCopy = document.querySelector('[data-copy="password-output"]');

document.querySelector("#symbol-set").textContent = groups.symbols;

function selectedPools() {
  const options = new FormData(passwordForm);
  return options.getAll("group").map((group) =>
    options.has("omit") ? groups[group].replace(/[0Oo1IilL]/g, "") : groups[group]
  );
}

// Every change makes a new password, so an old one can never be copied by mistake.
function updatePassword() {
  const pools = selectedPools();
  const length = passwordLength.valueAsNumber;
  const lengthFits = passwordLength.validity.valid;
  const ready = pools.length > 0 && lengthFits;
  let strength = "";
  let weak = false;
  if (ready) {
    const alphabetSize = pools.join("").length;
    // Aim for at least 16 characters and roughly 80 bits before group requirements.
    const recommended = Math.max(16, Math.ceil(80 / Math.log2(alphabetSize)));
    const bits = Math.floor(length * Math.log2(alphabetSize));
    weak = length < recommended;
    strength = weak
      ? `About ${bits} bits of randomness. For a stronger password with these settings, use at least ${recommended} characters.`
      : `Strong: about ${bits} bits of randomness.`;
  }
  passwordOutput.value = ready ? generatePassword(length, pools) : "";
  fitToText(passwordOutput);
  passwordStrength.textContent = strength;
  passwordStrength.classList.toggle("warning", weak);
  passwordError.textContent = pools.length ? "" : "Select at least one character group.";
  lengthError.textContent = lengthFits ? "" : "Use a whole number from 4 to 128.";
  passwordCopy.disabled = !ready;
  passwordStatus.textContent = "";
}

updatePassword();
passwordForm.addEventListener("input", updatePassword);
passwordForm.addEventListener("submit", (event) => {
  event.preventDefault();
  updatePassword();
});

const counterForm = document.querySelector("#counter-form");
const listInput = document.querySelector("#list-input");
const counterSummary = document.querySelector("#counter-summary");
const countTable = document.querySelector("#count-table");
const countRows = document.querySelector("#count-rows");
const countMore = document.querySelector("#count-more");
const countOutput = document.querySelector("#count-output");
const counterStatus = document.querySelector("#counter-status");
const counterCopy = document.querySelector('[data-copy="count-output"]');
// A very long list would otherwise redraw thousands of rows on every keystroke.
const countRowLimit = 200;

function updateCounter() {
  const { counts, total } = countItems(listInput.value, new FormData(counterForm).has("ignore-case"));
  // Most frequent first. Ties keep the order the items first appeared in.
  const ranked = [...counts].sort((a, b) => b[1] - a[1]).slice(0, countRowLimit);
  countRows.replaceChildren(...ranked.map(([item, times]) => {
    const row = document.createElement("tr");
    for (const text of [item, count(times)]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  }));
  countTable.hidden = !total;
  counterSummary.textContent = total
    ? `${count(total)} ${total === 1 ? "item" : "items"} · ${count(counts.size)} unique`
    : "Counts appear here as you type.";
  counterSummary.classList.toggle("idle", !total);
  countMore.textContent = counts.size > countRowLimit
    ? `The table shows the ${countRowLimit} most frequent of ${count(counts.size)}. The JSON has them all.`
    : "";
  countOutput.value = total ? JSON.stringify(Object.fromEntries(counts), null, 2) : "";
  fitToText(countOutput);
  counterCopy.disabled = !total;
  counterStatus.textContent = "";
}

updateCounter();
counterForm.addEventListener("input", updateCounter);
counterForm.addEventListener("submit", (event) => event.preventDefault());

const convertForm = document.querySelector("#convert-form");
const convertInput = document.querySelector("#convert-input");
const convertHeading = document.querySelector("#convert-heading");
const conversionList = document.querySelector("#conversions");
const unmatchedHeading = document.querySelector("#convert-unmatched");
const conversions = Object.entries(converters).map(([id, converter]) => ({
  ...converter,
  row: document.querySelector(`#convert-${id}-row`),
  output: document.querySelector(`#convert-${id}`),
  note: document.querySelector(`#convert-${id}-note`),
  copy: document.querySelector(`[data-copy="convert-${id}"]`),
  status: document.querySelector(`#convert-${id}-status`),
}));

// Every row is rewritten on each change, so no result can outlive the text it came from.
function updateConversions() {
  const text = convertInput.value;
  const decoding = new FormData(convertForm).get("direction") === "decode";
  let unmatched = 0;
  convertHeading.textContent = decoding ? "Decoded from" : "Encoded as";
  // With no text, each row shows only what its format is for. This comes first, because a
  // result box can only be fitted to its text once it is on show.
  conversionList.classList.toggle("idle", !text);
  for (const format of conversions) {
    const convert = decoding ? format.decode : format.encode;
    let value = "";
    let note = "";
    if (convert && text) {
      try {
        const result = convert(text);
        ({ value, note = "" } = typeof result === "string" ? { value: result } : result);
        if (decoding && value === text) {
          // A converter's own note, such as skipped entities, says more than the general one.
          value = "";
          note ||= "No change. Nothing in the text uses this encoding.";
        } else if (!value) {
          note ||= "The result is empty text.";
        }
      } catch (error) {
        // One format failing must not stop the others from updating.
        note = error instanceof Unconvertible ? error.message : "This format could not be converted.";
      }
    }
    // A format with nothing to show shrinks to its name and reason, after the ones with a result.
    const missed = Boolean(convert && text && !value);
    if (missed) unmatched++;
    format.row.hidden = !convert;
    format.row.classList.toggle("unmatched", missed);
    format.output.value = value;
    fitToText(format.output);
    format.note.textContent = note;
    format.copy.disabled = !value;
    format.status.textContent = "";
  }
  unmatchedHeading.textContent = decoding ? "Not found in this text" : "Could not be encoded";
  unmatchedHeading.hidden = !unmatched;
}

updateConversions();
convertForm.addEventListener("input", updateConversions);
convertForm.addEventListener("submit", (event) => event.preventDefault());

const qrForm = document.querySelector("#qr-form");
const qrInput = document.querySelector("#qr-input");
const qrCanvas = document.querySelector("#qr-canvas");
const qrNote = document.querySelector("#qr-note");
const qrLevelNote = document.querySelector("#qr-level-note");
const qrDownload = document.querySelector("#qr-download");
const qrCopy = document.querySelector("#qr-copy");
const qrStatus = document.querySelector("#qr-status");
// Scanners expect four light modules around the code.
const qrQuietZone = 4;
// The preview is 300px wide. Past this many modules across, each one would be under 3px.
const qrDenseSide = 100;
// From the least to the most damage a code survives. Each step up holds less text.
const qrLevels = {
  L: { name: "Low", survives: 7, use: "Best for clean screens, and makes the smallest code." },
  M: { name: "Medium", survives: 15, use: "A good default." },
  Q: { name: "Quartile", survives: 25, use: "For print that may get scuffed." },
  H: { name: "High", survives: 30, use: "For stickers, outdoor use or a logo on top." },
};

// Says which level would hold the text, or that none can.
function tooLong(length, level) {
  const fits = Object.keys(qrLevels).filter((other) => qrCode.capacity(other) >= length);
  if (!fits.length) {
    return `Too long for a QR code: ${count(length)} bytes, and the most one holds is ${count(qrCode.capacity("L"))}, at Low.`;
  }
  // The highest level that still fits keeps the most error correction.
  const best = fits.at(-1);
  return `Too long for ${qrLevels[level].name}: ${count(length)} bytes, and it holds ${count(qrCode.capacity(level))}. `
    + `Switch to ${qrLevels[best].name}, which holds ${count(qrCode.capacity(best))}.`;
}

function drawQr({ size, modules }) {
  const scale = Math.max(4, Math.floor(640 / (size + qrQuietZone * 2)));
  const side = (size + qrQuietZone * 2) * scale;
  qrCanvas.width = qrCanvas.height = side;
  // The stylesheet uses this to show a whole number of pixels per module.
  qrCanvas.style.setProperty("--modules", size + qrQuietZone * 2);
  const context = qrCanvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, side, side);
  context.fillStyle = "#000";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y * size + x]) {
        context.fillRect((x + qrQuietZone) * scale, (y + qrQuietZone) * scale, scale, scale);
      }
    }
  }
}

function updateQr() {
  const text = qrInput.value;
  const level = new FormData(qrForm).get("level") ?? "M";
  const limit = qrCode.capacity(level);
  let code = null;
  let note = "";
  let failed = false;
  if (text) {
    try {
      const bytes = textBytes(text);
      if (bytes.length > limit) throw new Unconvertible(tooLong(bytes.length, level));
      code = qrCode.encode(bytes, level);
      note = `${count(bytes.length)} of ${count(limit)} bytes used. The code is ${code.size} squares wide.`;
      if (code.size + qrQuietZone * 2 > qrDenseSide) note += " A code this dense scans best from the downloaded image.";
    } catch (error) {
      failed = true;
      note = error instanceof Unconvertible ? error.message : "Could not make a QR code.";
    }
  }
  if (code) drawQr(code);
  // Emptying the canvas means an old code cannot be saved after the text changes.
  else qrCanvas.width = qrCanvas.height = 0;
  qrCanvas.hidden = !code;
  // A dense code is shown as wide as the page allows.
  qrCanvas.classList.toggle("dense", Boolean(code) && code.size + qrQuietZone * 2 > qrDenseSide);
  qrNote.textContent = note;
  qrNote.classList.toggle("error", failed);
  const { name, survives, use } = qrLevels[level];
  qrLevelNote.textContent = `${name} still scans with about ${survives}% of the code damaged or covered. ${use} It holds up to ${count(limit)} bytes.`;
  qrDownload.disabled = !code;
  qrCopy.disabled = !code;
  qrStatus.textContent = "";
}

function qrImage() {
  return new Promise((resolve, reject) => {
    qrCanvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png");
  });
}

updateQr();
qrCopy.hidden = typeof ClipboardItem === "undefined";
qrForm.addEventListener("input", updateQr);
qrForm.addEventListener("submit", (event) => event.preventDefault());

qrDownload.addEventListener("click", async () => {
  try {
    const url = URL.createObjectURL(await qrImage());
    const link = document.createElement("a");
    link.href = url;
    link.download = "qr-code.png";
    link.click();
    // Revoking at once can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    qrStatus.textContent = "Download started: qr-code.png.";
  } catch {
    qrStatus.textContent = "Could not save the image.";
  }
});

qrCopy.addEventListener("click", async () => {
  try {
    // The item takes a promise so the clipboard call stays inside the click.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": qrImage() })]);
    qrStatus.textContent = "Copied.";
  } catch {
    qrStatus.textContent = "Could not copy the image. Use Download PNG.";
  }
});

function setResult(id, value) {
  const box = document.getElementById(id);
  box.value = value;
  fitToText(box);
  document.querySelector(`[data-copy="${id}"]`).disabled = !value;
  document.getElementById(`${id}-status`).textContent = "";
}

function showFacts(id, entries) {
  const list = document.getElementById(id);
  list.replaceChildren(...entries.flatMap(([label, value]) => {
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = value;
    return [term, description];
  }));
}

function updateUrl() {
  const input = document.querySelector("#url-input").value.trim();
  let url;
  try {
    if (input) url = new URL(input);
  } catch {
    // The address is incomplete. Clear all parts of the previous result below.
  }
  document.querySelector("#url-error").textContent = input && !url ? "Enter a complete URL, including its scheme." : "";
  const params = url ? [...url.searchParams] : [];
  showFacts("url-params", params.map(([name, value]) => [name || "(empty name)", value || "(empty value)"]));
  document.querySelector("#url-note").textContent = url && !params.length
    ? "This URL has no query parameters." : "Decoded names and values appear here in order.";
  setResult("url-output", url ? JSON.stringify({
    origin: url.origin, protocol: url.protocol, username: url.username, password: url.password,
    hostname: url.hostname, port: url.port, pathname: url.pathname, search: url.search, hash: url.hash,
  }, null, 2) : "");
}

function updateJwt() {
  const token = document.querySelector("#jwt-input").value.trim().replace(/^Bearer\s+/i, "");
  const times = [];
  let header = "";
  let payload = "";
  let error = "";
  if (token) {
    try {
      const [rawHeader, rawPayload] = jwtParts(token);
      const claims = rawPayload.parsed;
      if (Array.isArray(claims) || Array.isArray(rawHeader.parsed)) {
        throw new Unconvertible("The header and payload must be JSON objects.");
      }
      for (const [key, label] of [["iat", "Issued"], ["nbf", "Valid from"], ["exp", "Expires"]]) {
        if (!Object.hasOwn(claims, key)) continue;
        const seconds = claims[key];
        const date = new Date(Number.isFinite(seconds) ? seconds * 1000 : NaN);
        const time = Number.isNaN(date.getTime()) ? "Invalid timestamp" : date.toISOString().replace("T", " ").replace(".000Z", " UTC");
        times.push([`${label} (${key})`, time]);
      }
      header = indentJson(rawHeader.json);
      payload = indentJson(rawPayload.json);
    } catch (reason) {
      error = reason instanceof Unconvertible ? reason.message : "Could not read the token.";
    }
  }
  document.querySelector("#jwt-error").textContent = error;
  document.querySelector("#jwt-note").textContent = payload && !times.length
    ? "This payload has no iat, nbf or exp claims." : "Issued, valid from and expiry times appear here in UTC.";
  showFacts("jwt-times", times);
  setResult("jwt-header", header);
  setResult("jwt-payload", payload);
}

function updateUuids() {
  const quantity = document.querySelector("#uuid-count");
  let error = "";
  let value = "";
  if (!quantity.validity.valid) error = "Use a whole number from 1 to 100.";
  else if (!crypto.randomUUID) error = "Open the local file or use HTTPS to generate UUIDs.";
  else value = Array.from({ length: quantity.valueAsNumber }, () => crypto.randomUUID()).join("\n");
  document.querySelector("#uuid-error").textContent = error;
  setResult("uuid-output", value);
}

function updateCron() {
  const text = document.querySelector("#cron-input").value.trim();
  let schedule;
  let error = "";
  try {
    if (text) schedule = parseCron(text);
  } catch (reason) {
    error = reason.message;
  }
  document.querySelector("#cron-error").textContent = error;
  document.querySelector("#cron-note").textContent = schedule?.eitherDay
    ? "A run can match either the day of the month or the day of the week." : "";
  showFacts("cron-fields", schedule ? schedule.fields.map(({ label, description }) => [label, description]) : []);
  setResult("cron-output", schedule ? schedule.runs.join("\n") : "");
}

function updateCases() {
  const text = document.querySelector("#case-input").value;
  const cases = textCases(text.trim() ? text : "");
  for (const [key, value] of Object.entries(cases)) setResult(`case-output-${key}`, value);
  document.querySelector("#case-error").textContent = text.trim() && !cases.snake
    ? "Include letters or numbers for styles that use words." : "";
}

const localTime = document.querySelector("#timezone-input");
const fromZone = document.querySelector("#timezone-from");
const toZone = document.querySelector("#timezone-to");
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const zones = new Set(["UTC", deviceZone, ...(Intl.supportedValuesOf?.("timeZone") ?? [])]);
document.querySelector("#zones").replaceChildren(...Array.from(zones, (zone) => {
  const option = document.createElement("option");
  option.value = zone;
  return option;
}));
fromZone.value = deviceZone;
toZone.value = deviceZone === "UTC" ? "America/New_York" : "UTC";

function updateTimezone() {
  let times = [];
  let error = "";
  try {
    times = convertTime(localTime.value, fromZone.value, toZone.value);
  } catch (reason) {
    error = reason.message;
  }
  document.querySelector("#timezone-error").textContent = error;
  document.querySelector("#timezone-note").textContent = times.length > 1
    ? "This source time occurs twice as clocks move back. Both possibilities appear in chronological order." : "";
  setResult("timezone-output", times.join("\n"));
}

function useCurrentTime() {
  try {
    localTime.value = timeInZone(zoneFormatter(fromZone.value), new Date()).local.slice(0, 16);
  } catch {
    // The same zone error is reported by updateTimezone.
  }
  updateTimezone();
}

document.querySelector("#timezone-now").addEventListener("click", useCurrentTime);
useCurrentTime();
updateUuids();

for (const [id, update] of [
  ["url", updateUrl], ["jwt", updateJwt], ["uuid", updateUuids],
  ["cron", updateCron], ["case", updateCases], ["timezone", updateTimezone],
]) {
  const form = document.getElementById(`${id}-form`);
  form.addEventListener("input", update);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (id === "uuid") updateUuids();
  });
}

for (const [inputId, update] of [
  ["list-input", updateCounter], ["convert-input", updateConversions], ["qr-input", updateQr],
  ["url-input", updateUrl], ["jwt-input", updateJwt], ["cron-input", updateCron], ["case-input", updateCases],
]) {
  const input = document.getElementById(inputId);
  document.querySelector(`[data-clear="${inputId}"]`).addEventListener("click", () => {
    input.value = "";
    update();
    input.focus();
  });
}

for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const output = document.getElementById(button.dataset.copy);
    const status = button.parentElement.querySelector('[role="status"]');
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = "Copied.";
    } catch {
      output.focus();
      output.select();
      status.textContent = "Selected. Use your keyboard to copy.";
    }
  });
}
