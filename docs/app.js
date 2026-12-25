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

function decodeJwt(text) {
  const parts = text.trim().split(".");
  if (parts.length === 5) {
    throw new Unconvertible("This token is encrypted (five parts), so it cannot be read without its key.");
  }
  if (parts.length !== 3) throw new Unconvertible("Not a JWT. It needs three parts separated by dots.");
  const [header, payload] = ["header", "payload"].map((name, index) => {
    try {
      const json = bytesText(fromBase64(parts[index]));
      const parsed = JSON.parse(json);
      if (typeof parsed !== "object" || parsed === null) throw new Unconvertible();
      return json;
    } catch {
      throw new Unconvertible(`Not a JWT. The ${name} is not Base64URL-encoded JSON.`);
    }
  });
  return {
    value: indentJson(`{"header":${header},"payload":${payload}}`),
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

const toolLinks = document.querySelectorAll(".tool-nav a");
function showActiveTool() {
  const targets = Array.from(toolLinks, (link) => link.getAttribute("href"));
  const active = targets.includes(location.hash) ? location.hash : "#password";
  for (const link of toolLinks) {
    const target = link.getAttribute("href");
    const isActive = target === active;
    document.querySelector(target).hidden = !isActive;
    if (isActive) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

window.addEventListener("hashchange", showActiveTool);
showActiveTool();

const passwordForm = document.querySelector("#password-form");
const passwordLength = document.querySelector("#length");
const passwordWarning = document.querySelector("#password-warning");
const passwordOutput = document.querySelector("#password-output");
const passwordStatus = document.querySelector("#password-status");
const passwordCopy = document.querySelector('[data-copy="password-output"]');

function selectedPools() {
  const options = new FormData(passwordForm);
  return options.getAll("group").map((group) =>
    options.has("omit") ? groups[group].replace(/[0Oo1IilL]/g, "") : groups[group]
  );
}

function updatePasswordWarning() {
  const alphabetSize = selectedPools().join("").length;
  if (!alphabetSize || !passwordLength.validity.valid) {
    passwordWarning.textContent = "";
    return;
  }
  // Aim for at least 16 characters and roughly 80 bits before group requirements.
  const recommended = Math.max(16, Math.ceil(80 / Math.log2(alphabetSize)));
  passwordWarning.textContent = passwordLength.valueAsNumber < recommended
    ? `For a stronger password with these settings, use at least ${recommended} characters.`
    : "";
}

updatePasswordWarning();
passwordForm.addEventListener("input", () => {
  updatePasswordWarning();
  passwordOutput.value = "";
  passwordCopy.disabled = true;
  passwordStatus.textContent = "";
});

passwordForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const pools = selectedPools();
  if (pools.length === 0) {
    passwordStatus.textContent = "Select at least one character group.";
    return;
  }
  const length = passwordLength.valueAsNumber;
  passwordOutput.value = generatePassword(length, pools);
  passwordCopy.disabled = false;
  passwordStatus.textContent = `Generated ${length} characters.`;
});

const counterForm = document.querySelector("#counter-form");
const countOutput = document.querySelector("#count-output");
const counterStatus = document.querySelector("#counter-status");
const counterCopy = document.querySelector('[data-copy="count-output"]');

counterForm.addEventListener("input", () => {
  countOutput.value = "";
  counterCopy.disabled = true;
  counterStatus.textContent = "";
});

counterForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const list = document.querySelector("#list-input").value;
  const { counts, total } = countItems(list, new FormData(counterForm).has("ignore-case"));
  countOutput.value = JSON.stringify(Object.fromEntries(counts), null, 2);
  counterCopy.disabled = false;
  const itemLabel = total === 1 ? "item" : "items";
  const keyLabel = counts.size === 1 ? "key" : "keys";
  counterStatus.textContent = `${total} ${itemLabel} · ${counts.size} unique ${keyLabel}`;
});

const convertForm = document.querySelector("#convert-form");
const convertInput = document.querySelector("#convert-input");
const convertHeading = document.querySelector("#convert-heading");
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
  convertHeading.textContent = decoding ? "Decoded from" : "Encoded as";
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
    format.row.hidden = !convert;
    format.output.value = value;
    format.note.textContent = note;
    format.copy.disabled = !value;
    format.status.textContent = "";
  }
}

updateConversions();
convertForm.addEventListener("input", updateConversions);
convertForm.addEventListener("submit", (event) => event.preventDefault());

const qrForm = document.querySelector("#qr-form");
const qrInput = document.querySelector("#qr-input");
const qrCanvas = document.querySelector("#qr-canvas");
const qrNote = document.querySelector("#qr-note");
const qrDownload = document.querySelector("#qr-download");
const qrCopy = document.querySelector("#qr-copy");
const qrStatus = document.querySelector("#qr-status");
// Scanners expect four light modules around the code.
const qrQuietZone = 4;
// The preview is 300px wide. Past this many modules across, each one would be under 3px.
const qrDenseSide = 100;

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
  let code = null;
  let note = "";
  if (text) {
    try {
      const bytes = textBytes(text);
      const limit = qrCode.capacity(level);
      if (bytes.length > limit) {
        throw new Unconvertible(`Too long for a QR code at this level: ${bytes.length} bytes, and the limit is ${limit}.`);
      }
      code = qrCode.encode(bytes, level);
      note = `${code.size} × ${code.size} modules for ${bytes.length} ${bytes.length === 1 ? "byte" : "bytes"}.`;
      if (code.size + qrQuietZone * 2 > qrDenseSide) note += " A code this dense scans best from the downloaded image.";
    } catch (error) {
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
