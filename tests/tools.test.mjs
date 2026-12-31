import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext, runInNewContext } from "node:vm";

const source = readFileSync(new URL("../docs/app.js", import.meta.url), "utf8");
const utilities = readFileSync(new URL("../docs/utilities.js", import.meta.url), "utf8");
const qrSource = readFileSync(new URL("../docs/qr.js", import.meta.url), "utf8");
const page = readFileSync(new URL("../docs/index.html", import.meta.url), "utf8");

// Exercise the real form handlers with isolated controls and no clipboard or network.
// Pass a Map as storage to carry it from one visit to the next, or null for a browser that blocks it.
function openTools({ hash = "", clipboard, storage = new Map() } = {}) {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) {
      const classes = new Set();
      elements.set(selector, Object.assign(new EventTarget(), {
        value: "", fields: new URLSearchParams(), children: [],
        classList: {
          contains: (name) => classes.has(name),
          toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
        },
        style: { setProperty(name, value) { this[name] = String(value); } },
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        removeAttribute(name) { delete this.attributes[name]; },
        focus() { this.dispatchEvent(new Event("focus")); },
        blur() { this.dispatchEvent(new Event("blur")); },
        replaceChildren(...nodes) { this.children = nodes; },
      }));
    }
    return elements.get(selector);
  }
  Object.assign(element("#length"), { validity: { valid: true }, valueAsNumber: 20 });
  Object.assign(element("#uuid-count"), { validity: { valid: true }, valueAsNumber: 1 });
  // Tool names are read from the real page, as the tab title is.
  for (const [, id, name] of page.matchAll(/<h2 id="([^"]+)"[^>]*>([^<]*)<\/h2>/g)) {
    element(`#${id}`).textContent = name;
  }

  // Links and copy buttons are read from the real page, so a renamed control fails here.
  const links = [...page.match(/<nav class="tool-nav"[\s\S]*?<\/nav>/)[0].matchAll(/href="([^"]+)" data-keywords="([^"]+)"/g)]
    .map(([, href, keywords]) => ({
      dataset: { keywords },
      focus() {},
      click() {
        location.hash = href;
        window.dispatchEvent(new Event("hashchange"));
      },
      attributes: {},
      getAttribute: () => href,
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; },
    }));
  const copyButtons = [...page.matchAll(/data-copy="([^"]+)"[^>]*>[^<]*<\/button>\s*<span id="([^"]+)" role="status">/g)]
    .map(([, output, status]) => Object.assign(element(`[data-copy="${output}"]`), {
      dataset: { copy: output },
      parentElement: { querySelector: () => element(`#${status}`) },
    }));

  // Like a real canvas, resizing clears what was drawn.
  const drawn = [];
  let side = 0;
  Object.defineProperty(element("#qr-canvas"), "width", {
    get: () => side,
    set(value) { side = value; drawn.length = 0; },
  });
  element("#qr-canvas").getContext = () => ({
    fillRect(x, y, width, height) { drawn.push({ colour: this.fillStyle, x, y, width, height }); },
  });

  const location = { protocol: "https:", hash };
  const window = new EventTarget();
  const document = {
    title: "",
    body: { classList: { toggle() {} } },
    querySelector: element,
    querySelectorAll: (selector) => ({ ".tool-nav a": links, "[data-copy]": copyButtons })[selector] ?? [],
    getElementById: (id) => element(`#${id}`),
    createElement: (tagName) => Object.assign(new EventTarget(), {
      tagName, textContent: "", children: [],
      setAttribute(name, value) { this[name] = value; },
      scrollIntoView() {},
      append(...nodes) { this.children.push(...nodes); },
    }),
  };
  const sandbox = {
    crypto: webcrypto,
    document,
    FormData: class {
      constructor(form) { return form.fields; }
    },
    location,
    navigator: { clipboard },
    TextDecoder,
    TextEncoder,
    URL,
    window,
  };
  // A browser that blocks storage throws as soon as the page touches it.
  Object.defineProperty(sandbox, "localStorage", {
    get() {
      if (!storage) throw new Error("Storage is blocked.");
      return { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) };
    },
  });
  const context = createContext(sandbox);
  runInContext(utilities, context);
  runInContext(qrSource, context);
  runInContext(source, context);
  const lookedUp = [...elements.keys()];
  return Object.assign(element, { document, drawn, links, location, lookedUp, storage, window });
}

test("DEV1 makes a new password on every change, and none without a character group or a valid length", () => {
  const get = openTools();
  const form = get("#password-form");
  const output = get("#password-output");
  const copy = get('[data-copy="password-output"]');
  // Nothing is ticked in this simulated form, so the page opens with the reason and no password.
  assert.equal(get("#password-error").textContent, "Select at least one character group.");
  assert.equal(get("#password-strength").textContent, "");
  assert.equal(output.value, "");
  assert.equal(copy.disabled, true);

  form.fields.append("group", "upper");
  form.fields.append("group", "digits");
  form.fields.set("omit", "on");
  form.dispatchEvent(new Event("input"));
  assert.match(output.value, /^(?=.*[A-Z])(?=.*[2-9])[A-HJ-KM-NP-Z2-9]{20}$/);
  assert.equal(get("#password-error").textContent, "");
  assert.equal(copy.disabled, false);

  // A change replaces the password at once, so the old one cannot be copied.
  get("#password-status").textContent = "Copied.";
  get("#length").valueAsNumber = 24;
  form.dispatchEvent(new Event("input"));
  assert.match(output.value, /^[A-HJ-KM-NP-Z2-9]{24}$/);
  assert.equal(get("#password-status").textContent, "");
  assert.equal(copy.disabled, false);

  // Regenerate keeps the settings and still replaces the password.
  const previous = output.value;
  let prevented = false;
  form.dispatchEvent(Object.assign(new Event("submit"), { preventDefault() { prevented = true; } }));
  assert.equal(prevented, true);
  assert.match(output.value, /^[A-HJ-KM-NP-Z2-9]{24}$/);
  assert.notEqual(output.value, previous);

  get("#length").validity.valid = false;
  form.dispatchEvent(new Event("input"));
  assert.equal(output.value, "");
  assert.equal(copy.disabled, true);
  assert.equal(get("#length-error").textContent, "Use a whole number from 4 to 128.");
  assert.equal(get("#password-strength").textContent, "");
  assert.match(page, /<input id="length" type="number" min="4" max="128" /);

  get("#length").validity.valid = true;
  form.fields.delete("group");
  form.dispatchEvent(new Event("input"));
  assert.equal(get("#length-error").textContent, "");
  assert.equal(get("#password-error").textContent, "Select at least one character group.");
  assert.equal(output.value, "");
  assert.equal(copy.disabled, true);
});

test("DEV1 shows the symbols it uses and how strong the settings are", () => {
  const get = openTools();
  const form = get("#password-form");
  const strength = get("#password-strength");
  assert.equal(get("#symbol-set").textContent, "!@#$%^&*()-_=+[]{};:,.<>?");

  // All four groups are 87 characters, so 20 of them carry 128 bits.
  for (const group of ["upper", "lower", "digits", "symbols"]) form.fields.append("group", group);
  form.dispatchEvent(new Event("input"));
  assert.equal(strength.textContent, "Strong: about 128 bits of randomness.");
  assert.equal(strength.classList.contains("warning"), false);

  get("#length").valueAsNumber = 8;
  form.dispatchEvent(new Event("input"));
  assert.equal(strength.textContent, "About 51 bits of randomness. For a stronger password with these settings, use at least 16 characters.");
  assert.equal(strength.classList.contains("warning"), true);

  // A smaller set needs more characters to reach the same strength.
  get("#length").valueAsNumber = 20;
  form.fields.delete("group");
  form.fields.append("group", "digits");
  form.dispatchEvent(new Event("input"));
  assert.equal(strength.textContent, "About 66 bits of randomness. For a stronger password with these settings, use at least 25 characters.");
  get("#length").valueAsNumber = 25;
  form.dispatchEvent(new Event("input"));
  assert.equal(strength.textContent, "Strong: about 83 bits of randomness.");
  assert.equal(strength.classList.contains("warning"), false);
});

test("DEV1 a four-character password includes every selected group", () => {
  const get = openTools();
  const form = get("#password-form");
  get("#length").valueAsNumber = 4;
  for (const group of ["upper", "lower", "digits", "symbols"]) {
    form.fields.append("group", group);
  }
  form.dispatchEvent(new Event("submit"));
  const password = get("#password-output").value;
  assert.equal(password.length, 4);
  for (const group of [/[A-Z]/, /[a-z]/, /[0-9]/, /[^a-zA-Z0-9]/]) {
    assert.match(password, group);
  }
});

const countedRows = (get) => get("#count-rows").children.map((row) => row.children.map((cell) => cell.textContent));

test("DEV2 counts as you type, trims entries and preserves literal JSON keys across case changes", () => {
  const get = openTools();
  const form = get("#counter-form");
  const output = get("#count-output");
  const copy = get('[data-copy="count-output"]');
  assert.equal(get("#counter-summary").textContent, "Counts appear here as you type.");
  assert.equal(get("#count-table").hidden, true);
  assert.equal(output.value, "");
  assert.equal(copy.disabled, true);

  get("#list-input").value = " A, a , A\r\n ,\n __proto__ ,";
  form.dispatchEvent(new Event("input"));
  assert.deepEqual(JSON.parse(output.value), { A: 2, a: 1, ["__proto__"]: 1 });
  assert.equal(get("#counter-summary").textContent, "4 items · 3 unique");
  assert.deepEqual(countedRows(get), [["A", "2"], ["a", "1"], ["__proto__", "1"]]);
  assert.equal(get("#count-table").hidden, false);
  assert.equal(copy.disabled, false);

  get("#counter-status").textContent = "Copied.";
  form.fields.set("ignore-case", "on");
  form.dispatchEvent(new Event("input"));
  assert.deepEqual(JSON.parse(output.value), { a: 3, ["__proto__"]: 1 });
  assert.equal(get("#counter-summary").textContent, "4 items · 2 unique");
  assert.deepEqual(countedRows(get), [["a", "3"], ["__proto__", "1"]]);
  assert.equal(get("#counter-status").textContent, "");

  // Separators alone are not items, so there is nothing to copy.
  get("#list-input").value = " ,\n, ";
  form.dispatchEvent(new Event("input"));
  assert.equal(get("#counter-summary").textContent, "Counts appear here as you type.");
  assert.equal(get("#counter-summary").classList.contains("idle"), true);
  assert.equal(output.value, "");
  assert.equal(copy.disabled, true);
  assert.deepEqual(countedRows(get), []);
});

test("DEV2 lists the most frequent items first and keeps the JSON in the order typed", () => {
  const get = openTools();
  const form = get("#counter-form");
  const output = get("#count-output");
  get("#list-input").value = "pear, apple, fig, apple, fig, apple, plum";
  form.dispatchEvent(new Event("input"));
  // Equal counts stay in the order they first appeared.
  assert.deepEqual(countedRows(get), [["apple", "3"], ["fig", "2"], ["pear", "1"], ["plum", "1"]]);
  assert.deepEqual(Object.keys(JSON.parse(output.value)), ["pear", "apple", "fig", "plum"]);
  assert.equal(get("#counter-summary").textContent, "7 items · 4 unique");
  assert.equal(get("#counter-summary").classList.contains("idle"), false);
  assert.equal(get("#count-more").textContent, "");

  get("#list-input").value = "only";
  form.dispatchEvent(new Event("input"));
  assert.equal(get("#counter-summary").textContent, "1 item · 1 unique");

  // A long list draws a bounded table, while the JSON keeps every item.
  get("#list-input").value = `${Array.from({ length: 1205 }, (_, i) => `item${i}`).join("\n")}\nitem7`;
  form.dispatchEvent(new Event("input"));
  assert.equal(countedRows(get).length, 200);
  assert.deepEqual(countedRows(get).slice(0, 2), [["item7", "2"], ["item0", "1"]]);
  assert.equal(get("#counter-summary").textContent, "1,206 items · 1,205 unique");
  assert.equal(get("#count-more").textContent, "The table shows the 200 most frequent of 1,205. The JSON has them all.");
  assert.equal(Object.keys(JSON.parse(output.value)).length, 1205);

  get('[data-clear="list-input"]').dispatchEvent(new Event("click"));
  assert.equal(get("#list-input").value, "");
  assert.equal(output.value, "");
  assert.equal(get("#count-table").hidden, true);
  assert.equal(get("#count-more").textContent, "");
  assert.equal(get('[data-copy="count-output"]').disabled, true);
});

const formats = ["base64", "base64url", "url", "unicode", "hex", "hexescape", "html", "json", "jwt"];

function convert(get, text, direction) {
  const form = get("#convert-form");
  get("#convert-input").value = text;
  form.fields.set("direction", direction);
  form.dispatchEvent(new Event("input"));
  return Object.fromEntries(formats.map((id) => [id, get(`#convert-${id}`).value]));
}

test("DEV4 one pasted text is encoded into every format at once", () => {
  const get = openTools();
  assert.deepEqual(convert(get, "你好", "encode"), {
    base64: "5L2g5aW9",
    base64url: "5L2g5aW9",
    url: "%E4%BD%A0%E5%A5%BD",
    unicode: "\\u4f60\\u597d",
    hex: "e4 bd a0 e5 a5 bd",
    hexescape: "\\xe4\\xbd\\xa0\\xe5\\xa5\\xbd",
    html: "&#x4F60;&#x597D;",
    json: '"你好"',
    jwt: "",
  });
  assert.equal(get("#convert-heading").textContent, "Encoded as");
  assert.equal(get("#convert-jwt-row").hidden, true);
  for (const id of formats.slice(0, -1)) {
    assert.equal(get(`#convert-${id}-row`).hidden, false, id);
    assert.equal(get(`[data-copy="convert-${id}"]`).disabled, false, id);
  }

  // Characters that separate the alphabets, need escaping, or sit outside the basic plane.
  const text = 'a?>~ <b class="x">&\'😀\n';
  const encoded = convert(get, text, "encode");
  assert.equal(encoded.base64, Buffer.from(text).toString("base64"));
  assert.match(encoded.base64, /[+/].*=$/);
  assert.equal(encoded.base64url, Buffer.from(text).toString("base64url"));
  assert.equal(encoded.url, "a%3F%3E~%20%3Cb%20class%3D%22x%22%3E%26'%F0%9F%98%80%0A");
  assert.equal(encoded.unicode, 'a?>~ <b class="x">&\'\\ud83d\\ude00\n');
  assert.equal(encoded.hex, Buffer.from(text).toString("hex").match(/../g).join(" "));
  assert.equal(encoded.html, "a?&gt;~ &lt;b class=&quot;x&quot;&gt;&amp;&#39;&#x1F600;\n");
  assert.equal(encoded.json, JSON.stringify(text));
});

test("DEV4 each format decodes back, including the variants people paste", () => {
  const get = openTools();
  const samples = [
    "plain ascii",
    "你好，世界",
    "emoji 😀👍🏽 mixed",
    "line\nbreak\ttab",
    "quotes \" ' and back\\slash \\你",
    "a+b%20c=d&e <tag>",
    "\ufeffleading byte order mark",
    "x".repeat(3000),
  ];
  // Encode-only rows are read back through the row that accepts their output.
  const decodedBy = { base64url: "base64", hexescape: "hex" };
  for (const sample of samples) {
    const encoded = convert(get, sample, "encode");
    for (const id of formats.filter((format) => format !== "jwt")) {
      const row = decodedBy[id] ?? id;
      const decoded = convert(get, encoded[id], "decode")[row];
      if (encoded[id] === sample) {
        assert.equal(decoded, "", `${id} unchanged`);
        assert.match(get(`#convert-${row}-note`).textContent, /^No change/, id);
      } else {
        assert.equal(decoded, sample, `${id} round trip`);
      }
    }
  }

  assert.equal(get("#convert-heading").textContent, "Decoded from");
  assert.equal(get("#convert-jwt-row").hidden, false);
  assert.equal(get("#convert-base64url-row").hidden, true);
  assert.equal(get("#convert-hexescape-row").hidden, true);

  assert.equal(convert(get, " 5L2g\n5aW9 ", "decode").base64, "你好");
  assert.equal(convert(get, "8J-YgA", "decode").base64, "😀");
  assert.equal(convert(get, "0xE4,0xBD,0xA0", "decode").hex, "你");
  assert.equal(convert(get, "E4:BD:A0 e5-a5-bd", "decode").hex, "你好");
  assert.equal(convert(get, "\\u4f60\\u{597d} \\U0001F600 \\ud83d\\ude00 \\n", "decode").unicode, "你好 😀 😀 \\n");
  assert.equal(convert(get, "&#20320;&#x597d; &lt;b&gt; &copy;&nbsp;&amp;amp;", "decode").html, "你好 <b> ©\u00a0&amp;");
  assert.equal(convert(get, 'tab\\there \\"quoted\\"', "decode").json, 'tab\there "quoted"');
  assert.equal(convert(get, ' "\\u4f60\\n" ', "decode").json, "你\n");
});

test("DEV4 a format that does not fit explains itself and leaves the others working", () => {
  const get = openTools();
  const note = (id) => get(`#convert-${id}-note`).textContent;
  const copy = (id) => get(`[data-copy="convert-${id}"]`);

  let decoded = convert(get, "%E4%BD and 100%", "decode");
  assert.equal(decoded.url, "");
  assert.equal(note("url"), "Not valid percent-encoding.");
  assert.equal(copy("url").disabled, true);
  assert.equal(note("base64"), "Not valid Base64.");
  assert.equal(note("hex"), "Not hex bytes.");
  assert.match(note("jwt"), /^Not a JWT/);
  assert.match(note("html"), /^No change/);
  assert.equal(decoded.html, "");

  decoded = convert(get, "abc", "decode");
  assert.equal(note("hex"), "Hex bytes need an even number of digits.");
  assert.equal(convert(get, "ff fe", "decode").hex, "");
  assert.equal(note("hex"), "These bytes are not UTF-8 text.");

  // Binary Base64 is still useful, so the bytes are shown instead of an error.
  decoded = convert(get, "/+8=", "decode");
  assert.equal(decoded.base64, "ff ef");
  assert.match(note("base64"), /Not UTF-8 text, so the 2 decoded bytes/);
  assert.equal(copy("base64").disabled, false);

  assert.equal(convert(get, "\\u{110000}", "decode").unicode, "");
  assert.match(note("unicode"), /beyond the last code point/);
  assert.equal(convert(get, "&bogus; &#xD800; &constructor; &lt;", "decode").html, "&bogus; &#xD800; &constructor; <");
  assert.match(note("html"), /does not recognise/);
  // With nothing decoded, the row still says why instead of claiming no entity was found.
  assert.equal(convert(get, "&bogus;", "decode").html, "");
  assert.match(note("html"), /does not recognise/);
  assert.equal(convert(get, '""', "decode").json, "");
  assert.equal(note("json"), "The result is empty text.");
  assert.equal(copy("json").disabled, true);
  assert.equal(convert(get, 'say "hi"', "decode").json, "");
  assert.equal(note("json"), "Not a valid JSON string.");

  // Half of a surrogate pair has no bytes, but the escaping formats can still show it.
  const encoded = convert(get, "a\ud800b", "encode");
  for (const id of ["base64", "base64url", "url", "hex", "hexescape", "html"]) {
    assert.equal(encoded[id], "", id);
    assert.match(note(id), /unpaired surrogate/, id);
    assert.equal(copy(id).disabled, true, id);
  }
  assert.equal(encoded.unicode, "a\\ud800b");
  assert.equal(encoded.json, '"a\\ud800b"');
  assert.equal(copy("unicode").disabled, false);
});

test("DEV4 results never outlive the text or direction they came from", () => {
  const get = openTools();
  const form = get("#convert-form");
  for (const id of formats) {
    assert.equal(get(`#convert-${id}`).value, "", id);
    assert.equal(get(`[data-copy="convert-${id}"]`).disabled, true, id);
  }

  assert.equal(convert(get, "aGk=", "encode").base64, "YUdrPQ==");
  get("#convert-base64-status").textContent = "Copied.";
  form.fields.set("direction", "decode");
  form.dispatchEvent(new Event("input"));
  assert.equal(get("#convert-base64").value, "hi");
  assert.equal(get("#convert-base64-status").textContent, "");
  assert.equal(get("#convert-base64url").value, "");
  assert.equal(get('[data-copy="convert-base64url"]').disabled, true);

  const cleared = convert(get, "", "decode");
  for (const id of formats) {
    assert.equal(cleared[id], "", id);
    assert.equal(get(`#convert-${id}-note`).textContent, "", id);
    assert.equal(get(`[data-copy="convert-${id}"]`).disabled, true, id);
  }

  let prevented = false;
  form.dispatchEvent(Object.assign(new Event("submit"), { preventDefault() { prevented = true; } }));
  assert.equal(prevented, true);
});

test("DEV4 every format says what it is for, with an example the converter really produces", () => {
  const plain = (html) => html.replace(/&(amp|lt|gt|quot);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[name]);
  const sample = plain(page.match(/<code id="convert-sample">([^<]*)<\/code>/)[1]);
  assert.equal(sample, "a&b 你");
  assert.equal(page.includes(`id="convert-input" rows="6" placeholder="a&amp;b 你"`), true);

  // Each example is checked against the real converter, so the wording cannot drift from the tool.
  const get = openTools();
  const examples = [...page.matchAll(/<code data-example="([^"]+)"(?: data-text="([^"]*)")?>([^<]*)<\/code>/g)];
  assert.deepEqual(examples.map(([, id]) => id), formats.filter((id) => id !== "jwt"));
  for (const [, id, text, shown] of examples) {
    const encoded = convert(get, text === undefined ? sample : plain(text), "encode")[id];
    assert.equal(plain(shown), encoded, id);
  }

  for (const id of formats) {
    // The purpose is the sentence before the example, with its markup removed.
    const about = page.match(new RegExp(`<p class="about" id="convert-${id}-about">(.+)</p>`))[1];
    const purpose = about.replace(/<[^>]+>/g, "").split("Example:")[0].trim();
    assert.equal(purpose.length >= 30, true, id);
    assert.equal(page.includes(`id="convert-${id}" rows="1" readonly spellcheck="false" aria-describedby="convert-${id}-about convert-${id}-note"`), true, id);
  }
});

test("DEV4 a format with no result shrinks to its reason, and no text leaves only the explanations", () => {
  const get = openTools();
  const list = get("#conversions");
  const heading = get("#convert-unmatched");
  const shrunk = () => formats.filter((id) => get(`#convert-${id}-row`).classList.contains("unmatched"));
  assert.equal(list.classList.contains("idle"), true);
  assert.equal(heading.hidden, true);
  assert.deepEqual(shrunk(), []);

  // Base64 is the only format that reads this text. The rest keep their reason on show.
  assert.equal(convert(get, "5L2g5aW9", "decode").base64, "你好");
  assert.equal(list.classList.contains("idle"), false);
  assert.deepEqual(shrunk(), ["url", "unicode", "hex", "html", "json", "jwt"]);
  for (const id of shrunk()) assert.notEqual(get(`#convert-${id}-note`).textContent, "", id);
  assert.equal(get("#convert-base64-row").classList.contains("unmatched"), false);
  assert.equal(heading.hidden, false);
  assert.equal(heading.textContent, "Not found in this text");

  convert(get, "hello", "encode");
  assert.deepEqual(shrunk(), []);
  assert.equal(heading.hidden, true);

  // A box hidden by the empty state measures nothing, so the rows must be on show before
  // each box is fitted to its text. The fitted height adds the two border pixels.
  get('[data-clear="convert-input"]').dispatchEvent(new Event("click"));
  const box = get("#convert-base64");
  Object.defineProperty(box, "scrollHeight", { get: () => (list.classList.contains("idle") ? 0 : 60) });
  assert.equal(box.style.height, "auto");
  convert(get, "hello", "encode");
  assert.equal(box.style.height, "62px");

  convert(get, "a\ud800b", "encode");
  assert.deepEqual(shrunk(), ["base64", "base64url", "url", "hex", "hexescape", "html"]);
  assert.equal(heading.hidden, false);
  assert.equal(heading.textContent, "Could not be encoded");

  get('[data-clear="convert-input"]').dispatchEvent(new Event("click"));
  assert.equal(get("#convert-input").value, "");
  assert.equal(list.classList.contains("idle"), true);
  assert.deepEqual(shrunk(), []);
  assert.equal(heading.hidden, true);
  for (const id of formats) {
    assert.equal(get(`#convert-${id}`).value, "", id);
    assert.equal(get(`#convert-${id}-note`).textContent, "", id);
  }
});

test("DEV4 a JWT shows its header and payload exactly, without checking the signature", () => {
  const get = openTools();
  const part = (json) => Buffer.from(json).toString("base64url");
  const header = '{"alg":"HS256","typ":"JWT"}';
  // The id is past the largest exact double, and one string holds JSON punctuation.
  const payload = '{"sub":"a{b}[c],\\"d\\":e","name":"张伟","id":12345678901234567890,"admin":true,"tags":[],"meta":{ },"list":[1,{"k":null}]}';
  const decoded = convert(get, ` ${part(header)}.${part(payload)}.c2ln `, "decode");
  assert.equal(decoded.jwt, `{
  "header": {
    "alg": "HS256",
    "typ": "JWT"
  },
  "payload": {
    "sub": "a{b}[c],\\"d\\":e",
    "name": "张伟",
    "id": 12345678901234567890,
    "admin": true,
    "tags": [],
    "meta": {},
    "list": [
      1,
      {
        "k": null
      }
    ]
  }
}`);
  assert.equal(get("#convert-jwt-note").textContent, "The signature is not checked.");
  assert.equal(get('[data-copy="convert-jwt"]').disabled, false);

  assert.equal(convert(get, `${part(header)}.${part("not json")}.c2ln`, "decode").jwt, "");
  assert.match(get("#convert-jwt-note").textContent, /payload is not Base64URL-encoded JSON/);
  assert.equal(convert(get, `${part('"text"')}.${part(payload)}.c2ln`, "decode").jwt, "");
  assert.match(get("#convert-jwt-note").textContent, /header is not Base64URL-encoded JSON/);
  assert.equal(convert(get, "a.b.c.d.e", "decode").jwt, "");
  assert.match(get("#convert-jwt-note").textContent, /encrypted/);
  assert.equal(convert(get, "www.example.com", "decode").jwt, "");
});

// Golden values below were produced by the npm "qrcode" 1.5.4 encoder, not by docs/qr.js.
const qrLevels = ["L", "M", "Q", "H"];
const qrByteCapacities = [
  [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858, 929, 1003, 1091, 1171, 1273, 1367, 1465, 1528, 1628, 1732, 1840, 1952, 2068, 2188, 2303, 2431, 2563, 2699, 2809, 2953],
  [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331],
  [11, 20, 32, 46, 60, 74, 86, 108, 130, 151, 177, 203, 241, 258, 292, 322, 364, 394, 442, 482, 509, 565, 611, 661, 715, 751, 805, 868, 908, 982, 1030, 1112, 1168, 1228, 1283, 1351, 1423, 1499, 1579, 1663],
  [7, 14, 24, 34, 44, 58, 64, 84, 98, 119, 137, 155, 177, 194, 220, 250, 280, 310, 338, 382, 403, 439, 461, 511, 535, 593, 625, 658, 698, 742, 790, 842, 898, 958, 983, 1051, 1093, 1139, 1219, 1273],
];
const qrSample = [
  "#######..##...#######",
  "#.....#...###.#.....#",
  "#.###.#.#..#..#.###.#",
  "#.###.#.#.....#.###.#",
  "#.###.#.##..#.#.###.#",
  "#.....#.##.#..#.....#",
  "#######.#.#.#.#######",
  "........#............",
  "#.#####..#.#..#####..",
  "###.#..#.#.###.####..",
  "..##..##.#..##....##.",
  "#...#.....####..#.#..",
  "###.#.#.###.#####..#.",
  "........#.#.##.##.###",
  "#######...##......#..",
  "#.....#.###.....####.",
  "#.###.#.##.#...#.##.#",
  "#.###.#.##.######.#..",
  "#.###.#.#...#.#...#..",
  "#.....#...#####.###..",
  "#######.#.#.#...#..#.",
];
const gridRows = ({ size, modules }) => Array.from({ length: size }, (_, y) =>
  Array.from(modules.subarray(y * size, (y + 1) * size), (dark) => (dark ? "#" : ".")).join(""));

test("DEV5 the encoder matches a reference encoder at every size and level", () => {
  const qrCode = runInNewContext(`${qrSource}\nqrCode`);
  assert.deepEqual(
    qrLevels.map((level) => Array.from({ length: 40 }, (_, i) => qrCode.capacity(level, i + 1))),
    qrByteCapacities,
  );

  // One full code per size and level, cycling through the eight masks.
  const hash = createHash("sha256");
  qrLevels.forEach((level, levelIndex) => {
    for (let version = 1; version <= 40; version++) {
      const bytes = Uint8Array.from({ length: qrByteCapacities[levelIndex][version - 1] },
        (_, i) => (i * 73 + version * 31 + levelIndex * 7) & 255);
      const code = qrCode.encode(bytes, level, (version + levelIndex) % 8);
      assert.equal(code.version, version);
      assert.equal(code.size, version * 4 + 17);
      hash.update(code.modules);
    }
  });
  assert.equal(hash.digest("hex"), "3785eefd31dba5ded13bccbf90c97b7c9cf4e4dafdb5a6948efe005a813b70fd");

  const sample = qrCode.encode(new TextEncoder().encode("4D Pocket"), "M");
  assert.equal(sample.mask, 2);
  assert.deepEqual(gridRows(sample), qrSample);

  // One byte past a size's capacity moves up a size. Past the largest, it is refused.
  assert.equal(qrCode.encode(new Uint8Array(17), "L").version, 1);
  assert.equal(qrCode.encode(new Uint8Array(18), "L").version, 2);
  assert.equal(qrCode.encode(new Uint8Array(0), "H").version, 1);
  assert.equal(qrCode.encode(new Uint8Array(2953), "L").version, 40);
  assert.throws(() => qrCode.encode(new Uint8Array(2954), "L"), { name: "RangeError" });
  assert.throws(() => qrCode.encode(new Uint8Array(1), "X"), { name: "RangeError" });
});

test("DEV5 the tab draws the code with a quiet zone and never keeps a stale one", () => {
  const get = openTools();
  const form = get("#qr-form");
  const canvas = get("#qr-canvas");
  const download = get("#qr-download");
  const copy = get("#qr-copy");
  const makeCode = (text) => {
    get("#qr-input").value = text;
    form.dispatchEvent(new Event("input"));
  };
  assert.equal(canvas.hidden, true);
  assert.equal(download.disabled, true);
  assert.equal(copy.disabled, true);

  makeCode("4D Pocket");
  assert.equal(canvas.hidden, false);
  assert.equal(download.disabled, false);
  assert.equal(copy.disabled, false);
  assert.equal(get("#qr-note").textContent, "9 of 2,331 bytes used. The code is 21 squares wide.");
  assert.equal(get("#qr-note").classList.contains("error"), false);
  assert.equal(canvas.classList.contains("dense"), false);
  assert.equal(canvas.style["--modules"], "29");

  // Rebuild the grid from what was painted: a white square, then one black square per dark module.
  const [background, ...dark] = get.drawn;
  const scale = canvas.width / (21 + 8);
  assert.equal(Number.isInteger(scale) && scale >= 4, true);
  assert.equal(canvas.height, canvas.width);
  assert.deepEqual(background, { colour: "#fff", x: 0, y: 0, width: canvas.width, height: canvas.width });
  const painted = Array.from({ length: 21 }, () => Array(21).fill("."));
  for (const square of dark) {
    assert.deepEqual([square.colour, square.width, square.height], ["#000", scale, scale]);
    painted[square.y / scale - 4][square.x / scale - 4] = "#";
  }
  assert.deepEqual(painted.map((row) => row.join("")), qrSample);

  // 2,332 bytes is one more than a code holds at the default level, and fits at the lowest.
  get("#qr-status").textContent = "Copied.";
  makeCode("x".repeat(2332));
  assert.equal(canvas.hidden, true);
  assert.equal(canvas.width, 0);
  assert.equal(get.drawn.length, 0);
  assert.equal(download.disabled, true);
  assert.equal(copy.disabled, true);
  assert.equal(get("#qr-status").textContent, "");
  assert.equal(get("#qr-note").textContent, "Too long for Medium: 2,332 bytes, and it holds 2,331. Switch to Low, which holds 2,953.");
  assert.equal(get("#qr-note").classList.contains("error"), true);
  form.fields.set("level", "L");
  form.dispatchEvent(new Event("input"));
  assert.equal(canvas.hidden, false);
  assert.equal(canvas.width, (161 + 8) * 4);
  assert.equal(get("#qr-note").textContent, "2,332 of 2,953 bytes used. The code is 161 squares wide. A code this dense scans best from the downloaded image.");
  assert.equal(get("#qr-note").classList.contains("error"), false);
  assert.equal(canvas.classList.contains("dense"), true);

  // Size 19 is 93 modules, or 101 with its quiet zone: the first too dense for the small preview.
  form.fields.set("level", "M");
  makeCode("x".repeat(560));
  assert.equal(get("#qr-note").textContent, "560 of 2,331 bytes used. The code is 89 squares wide.");
  assert.equal(canvas.classList.contains("dense"), false);
  makeCode("x".repeat(561));
  assert.match(get("#qr-note").textContent, /^561 of 2,331 bytes used\. The code is 93 squares wide\. A code this dense/);
  assert.equal(canvas.classList.contains("dense"), true);
  assert.equal(canvas.style["--modules"], "101");

  makeCode("\ud800");
  assert.equal(canvas.hidden, true);
  assert.equal(canvas.classList.contains("dense"), false);
  assert.match(get("#qr-note").textContent, /unpaired surrogate/);
  assert.equal(get("#qr-note").classList.contains("error"), true);
  makeCode("");
  assert.equal(canvas.hidden, true);
  assert.equal(get("#qr-note").textContent, "");
  assert.equal(get("#qr-note").classList.contains("error"), false);
  assert.equal(download.disabled, true);
});

test("DEV5 each error correction level says what it survives and how much it holds", () => {
  const qrCode = runInNewContext(`${qrSource}\nqrCode`);
  const get = openTools();
  const form = get("#qr-form");
  const note = () => get("#qr-level-note").textContent;
  const choices = [...page.matchAll(/name="level" value="([LMQH])"[^>]*> (\w+) <span class="sample">(\d+)%<\/span>/g)];
  assert.deepEqual(choices.map(([, level]) => level), qrLevels);
  assert.equal(note(), "Medium still scans with about 15% of the code damaged or covered. A good default. It holds up to 2,331 bytes.");

  // The explanation agrees with the label in the page and with the encoder's own limit.
  let larger = Infinity;
  for (const [, level, name, share] of choices) {
    form.fields.set("level", level);
    form.dispatchEvent(new Event("input"));
    const holds = qrCode.capacity(level);
    assert.equal(note().startsWith(`${name} still scans with about ${share}% of the code damaged or covered. `), true, level);
    assert.equal(note().endsWith(` It holds up to ${holds.toLocaleString("en-US")} bytes.`), true, level);
    assert.equal(holds < larger, true, level);
    larger = holds;
  }

  // Too long for the chosen level: point to the highest level that still fits.
  get("#qr-input").value = "x".repeat(1300);
  form.dispatchEvent(new Event("input"));
  assert.equal(get("#qr-note").textContent, "Too long for High: 1,300 bytes, and it holds 1,273. Switch to Quartile, which holds 1,663.");
  get("#qr-input").value = "x".repeat(2954);
  form.dispatchEvent(new Event("input"));
  assert.equal(get("#qr-note").textContent, "Too long for a QR code: 2,954 bytes, and the most one holds is 2,953, at Low.");
  assert.equal(get("#qr-note").classList.contains("error"), true);
  assert.equal(get("#qr-canvas").hidden, true);

  get('[data-clear="qr-input"]').dispatchEvent(new Event("click"));
  assert.equal(get("#qr-input").value, "");
  assert.equal(get("#qr-note").textContent, "");
  assert.equal(get("#qr-note").classList.contains("error"), false);
  assert.equal(get("#qr-download").disabled, true);
});

test("DEV5 a failed image copy or download says so", async () => {
  const get = openTools();
  get("#qr-input").value = "4D Pocket";
  get("#qr-form").dispatchEvent(new Event("input"));
  assert.equal(get("#qr-copy").hidden, true);
  get("#qr-copy").dispatchEvent(new Event("click"));
  await new Promise(setImmediate);
  assert.equal(get("#qr-status").textContent, "Could not copy the image. Use Download PNG.");
  get("#qr-canvas").toBlob = (done) => done(null);
  get("#qr-download").dispatchEvent(new Event("click"));
  await new Promise(setImmediate);
  assert.equal(get("#qr-status").textContent, "Could not save the image.");
});

const toolNames = ["#password", "#counter", "#convert", "#qr", "#url", "#jwt", "#uuid", "#cron", "#case", "#timezone"];
const shownTools = (get) => toolNames.filter((tool) => !get(tool).hidden);
const currentTools = (get) => get.links.filter((link) => link.attributes["aria-current"]).map((link) => link.getAttribute("href"));

test("DEV3 each tab shows only its own tool and an unknown address reopens the last tool", () => {
  const get = openTools({ hash: "#convert" });
  assert.deepEqual(get.links.map((link) => link.getAttribute("href")), toolNames);
  assert.deepEqual([shownTools(get), currentTools(get)], [["#convert"], ["#convert"]]);
  assert.equal(get.document.title, "Encode / decode · 4D Pocket");

  for (const [hash, expected] of [...toolNames.map((id) => [id, id]), ["#qr", "#qr"], ["#counter", "#counter"], ["#nowhere", "#counter"], ["", "#counter"], ["#password", "#password"]]) {
    get.location.hash = hash;
    get.window.dispatchEvent(new Event("hashchange"));
    assert.deepEqual([shownTools(get), currentTools(get)], [[expected], [expected]], hash);
  }
  assert.equal(get.document.title, "Password generator · 4D Pocket");

  // On a first visit there is no last tool, so the first one opens.
  for (const hash of ["", "#nowhere"]) {
    const first = openTools({ hash });
    assert.deepEqual([shownTools(first), currentTools(first)], [["#password"], ["#password"]], hash);
  }
});

test("DEV3 only the name of the last tool is remembered, and a browser that blocks storage still works", () => {
  const storage = new Map();
  let get = openTools({ hash: "#qr", storage });
  assert.deepEqual([...storage], [["4d-pocket-tool", "#qr"]]);

  // Whatever is typed or generated stays out of storage.
  get("#password-form").fields.append("group", "lower");
  get("#password-form").dispatchEvent(new Event("input"));
  get("#list-input").value = "secret, secret";
  get("#counter-form").dispatchEvent(new Event("input"));
  convert(get, "secret", "encode");
  get("#qr-input").value = "secret";
  get("#qr-form").dispatchEvent(new Event("input"));
  assert.deepEqual([...storage], [["4d-pocket-tool", "#qr"]]);

  // The next visit has no address, so it reopens that tool. An address that names a tool still wins.
  get = openTools({ storage });
  assert.deepEqual([shownTools(get), currentTools(get)], [["#qr"], ["#qr"]]);
  assert.equal(get.document.title, "QR code · 4D Pocket");
  get = openTools({ hash: "#counter", storage });
  assert.deepEqual(shownTools(get), ["#counter"]);
  assert.deepEqual([...storage], [["4d-pocket-tool", "#counter"]]);

  // A remembered name that is no longer a tool is ignored.
  storage.set("4d-pocket-tool", "#removed");
  assert.deepEqual(shownTools(openTools({ storage })), ["#password"]);

  get = openTools({ storage: null });
  assert.deepEqual([shownTools(get), currentTools(get)], [["#password"], ["#password"]]);
  get.location.hash = "#convert";
  get.window.dispatchEvent(new Event("hashchange"));
  assert.deepEqual(shownTools(get), ["#convert"]);
  assert.equal(convert(get, "hi", "encode").base64, "aGk=");
});

test("DEV3 the page loads only its own files and says what stays on the device", () => {
  assert.equal(page.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'">`), true);
  const loaded = [...page.matchAll(/<(?:link|script|img)\b[^>]*\b(?:href|src)="([^"]+)"/g)].map(([, address]) => address);
  assert.deepEqual(loaded, ["./icon-32.png", "./icon.svg", "./icon-180.png", "./styles.css", "./utilities.js", "./qr.js", "./app.js"]);
  for (const address of loaded) {
    assert.equal(existsSync(new URL(`../docs/${address}`, import.meta.url)), true, address);
  }
  assert.doesNotMatch(page, /<style|\sstyle="|\son[a-z]+="|<script(?![^>]*\ssrc=)/);
  assert.doesNotMatch(readFileSync(new URL("../docs/styles.css", import.meta.url), "utf8"), /url\(|@import/);
  assert.match(page, /<summary>Runs locally<\/summary>\s*<p>[^<]*Nothing you type is sent or saved\. Only the name of the last tool you opened is remembered/);
});

test("DEV3 all static IDs are unique, including headings and result boxes", () => {
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test("DEV3 the page has every control the script looks up, on both surfaces", () => {
  const get = openTools();
  assert.equal(get.lookedUp.length > 60, true);
  for (const selector of get.lookedUp) {
    const attribute = selector.startsWith("#") ? `id="${selector.slice(1)}"` : selector.slice(1, -1);
    assert.equal(page.split(attribute).length, 2, `${selector} should appear once in the page`);
  }
  for (const link of get.links) {
    assert.equal(page.includes(`<section id="${link.getAttribute("href").slice(1)}" class="tool"`), true);
  }
  // The popup loads the same page, and scripts run in order with the encoder first.
  const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.action.default_popup, "docs/index.html");
  assert.match(page, /<script src="\.\/qr\.js" defer><\/script>\s*<script src="\.\/app\.js" defer><\/script>/);
});

test("DEV3 a refused clipboard leaves the result selected for a keyboard copy", async () => {
  const clipboard = { writeText: async () => { throw new Error("denied"); } };
  const get = openTools({ clipboard });
  const output = get("#convert-base64");
  const calls = [];
  Object.assign(output, { focus: () => calls.push("focus"), select: () => calls.push("select") });
  convert(get, "hi", "encode");
  get('[data-copy="convert-base64"]').dispatchEvent(new Event("click"));
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["focus", "select"]);
  assert.equal(output.value, "aGk=");
  assert.equal(get("#convert-base64-status").textContent, "Selected. Use your keyboard to copy.");

  let copied;
  clipboard.writeText = async (text) => { copied = text; };
  get('[data-copy="convert-base64"]').dispatchEvent(new Event("click"));
  await new Promise(setImmediate);
  assert.equal(copied, "aGk=");
  assert.equal(get("#convert-base64-status").textContent, "Copied.");
});

function enter(get, tool, value) {
  get(`#${tool}-input`).value = value;
  get(`#${tool}-form`).dispatchEvent(new Event("input"));
}

const facts = (get, id) => get(`#${id}`).children.map((node) => node.textContent);
const copyFor = (get, id) => get(`[data-copy="${id}"]`);

test("DEV6 an absolute URL keeps ordered duplicate parameters and clears all results on failure", () => {
  const get = openTools();
  enter(get, "url", "https://example.com:8080/a?tag=a+b&tag=b&x=%3Cb%3E&empty=#top");
  assert.deepEqual(JSON.parse(get("#url-output").value), {
    origin: "https://example.com:8080", protocol: "https:", username: "", password: "", hostname: "example.com", port: "8080",
    pathname: "/a", search: "?tag=a+b&tag=b&x=%3Cb%3E&empty=", hash: "#top",
  });
  assert.deepEqual(facts(get, "url-params"), ["tag", "a b", "tag", "b", "x", "<b>", "empty", "(empty value)"]);
  assert.equal(copyFor(get, "url-output").disabled, false);
  enter(get, "url", "/a");
  assert.match(get("#url-error").textContent, /complete URL/);
  assert.deepEqual(facts(get, "url-params"), []);
  assert.equal(get("#url-output").value, "");
  assert.equal(copyFor(get, "url-output").disabled, true);
  enter(get, "url", "https://example.com");
  assert.match(get("#url-note").textContent, /no query/);
  get('[data-clear="url-input"]').dispatchEvent(new Event("click"));
  assert.equal(get("#url-error").textContent, "");
  assert.equal(get("#url-output").value, "");
});

test("DEV7 the inspector keeps exact JSON, labels UTC claims and never verifies signatures", () => {
  const get = openTools();
  const part = (text) => Buffer.from(text).toString("base64url");
  const header = part('{"alg":"HS256"}');
  const payload = part('{"id":12345678901234567890,"iat":0,"nbf":"later","exp":86400}');
  enter(get, "jwt", `Bearer ${header}.${payload}.c2ln`);
  assert.match(page, /id="jwt-title">JWT Inspector<\/h2>\s*<p [^>]+>[^<]*The signature is not checked/);
  assert.equal(get("#jwt-header").value, '{\n  "alg": "HS256"\n}');
  assert.match(get("#jwt-payload").value, /"id": 12345678901234567890/);
  assert.deepEqual(facts(get, "jwt-times"), [
    "Issued (iat)", "1970-01-01 00:00:00 UTC", "Valid from (nbf)", "Invalid timestamp",
    "Expires (exp)", "1970-01-02 00:00:00 UTC",
  ]);
  assert.equal(copyFor(get, "jwt-payload").disabled, false);
  for (const [bad, reason] of [["a.b.c.d.e", /encrypted/], [`${header}.bad.sig`, /payload/], [`${header}.${part("[]")}.sig`, /objects/]]) {
    enter(get, "jwt", bad);
    assert.match(get("#jwt-error").textContent, reason);
    assert.deepEqual(facts(get, "jwt-times"), []);
    for (const id of ["jwt-header", "jwt-payload"]) {
      assert.equal(get("#" + id).value, "");
      assert.equal(copyFor(get, id).disabled, true);
    }
  }
  get('[data-clear="jwt-input"]').dispatchEvent(new Event("click"));
  assert.equal(get("#jwt-error").textContent, "");
});

test("DEV8 UUID batches have the v4 version and variant, regenerate and respect the quantity", async () => {
  let copied;
  const get = openTools({ clipboard: { writeText: async (value) => { copied = value; } } });
  const result = get("#uuid-output");
  const form = get("#uuid-form");
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.match(result.value, valid);
  const old = result.value;
  form.dispatchEvent(new Event("submit"));
  assert.notEqual(result.value, old);
  assert.match(page, /id="uuid-count" type="number" min="1" max="100" value="1" required/);
  get("#uuid-count").valueAsNumber = 100;
  form.dispatchEvent(new Event("input"));
  const batch = result.value.split("\n");
  assert.equal(batch.length, 100);
  assert.equal(new Set(batch).size, 100);
  for (const id of batch) assert.match(id, valid);
  copyFor(get, "uuid-output").dispatchEvent(new Event("click"));
  await new Promise(setImmediate);
  assert.equal(copied, batch.join("\n"));
  get("#uuid-count").validity.valid = false;
  form.dispatchEvent(new Event("input"));
  assert.equal(result.value, "");
  assert.equal(copyFor(get, "uuid-output").disabled, true);
  assert.equal(get("#uuid-output-status").textContent, "");
  assert.match(get("#uuid-error").textContent, /1 to 100/);
});

test("DEV9 the five-field schedule moves past the current minute and handles weekends and leap years", () => {
  const parse = runInNewContext(`${utilities}\nparseCron`);
  const after = (expression, now = "2026-12-25T09:00:00Z") => Array.from(parse(expression, new Date(now)).runs);
  assert.deepEqual(after("0 9 * * MON-FRI"), [
    "2026-12-28 09:00", "2026-12-29 09:00", "2026-12-30 09:00", "2026-12-31 09:00", "2027-01-01 09:00",
  ]);
  assert.deepEqual(after("*/15 9,11 * dec 5"), [
    "2026-12-25 09:15", "2026-12-25 09:30", "2026-12-25 09:45", "2026-12-25 11:00", "2026-12-25 11:15",
  ]);
  assert.deepEqual(after("0 0 * * 7"), after("0 0 * * SUN"));
  assert.deepEqual(after("0 0 * * FRI-SUN"), after("0 0 * * 5-7"));
  assert.equal(after("0 0 29 FEB *", "2096-03-01T00:00:00Z")[0], "2104-02-29 00:00");
  assert.deepEqual(after("0 0 1 * MON").slice(0, 2), ["2026-12-28 00:00", "2027-01-01 00:00"]);
  assert.equal(after("0 9-17/2 * * *")[0], "2026-12-25 11:00");
});

test("DEV9 unsupported, invalid and impossible schedules clear the runs and disable Copy", () => {
  const get = openTools();
  for (const bad of ["0 9 * *", "0 0 9 * * *", "60 * * * *", "0 24 * * *", "*/0 * * * *", "0 1 * * FRI-MON", "0 0 31 2 *"]) {
    enter(get, "cron", "0 9 * * 1-5");
    assert.equal(get("#cron-output").value.split("\n").length, 5);
    assert.equal(facts(get, "cron-fields").at(-1), "Mon, Tue, Wed, Thu, Fri");
    assert.equal(copyFor(get, "cron-output").disabled, false);
    enter(get, "cron", bad);
    assert.ok(get("#cron-error").textContent, bad);
    assert.deepEqual(facts(get, "cron-fields"), []);
    assert.equal(get("#cron-output").value, "");
    assert.equal(copyFor(get, "cron-output").disabled, true);
  }
  get('[data-clear="cron-input"]').dispatchEvent(new Event("click"));
  assert.equal(get("#cron-error").textContent, "");
});

test("DEV10 text cases respect acronym boundaries, punctuation, non-ASCII letters and Clear", () => {
  const get = openTools();
  enter(get, "case", "HTTPServer ID");
  const cases = {
    snake: "http_server_id", camel: "httpServerId", pascal: "HttpServerId", kebab: "http-server-id",
    constant: "HTTP_SERVER_ID", title: "Http Server Id", lower: "httpserver id", upper: "HTTPSERVER ID",
  };
  for (const [style, expected] of Object.entries(cases)) {
    assert.equal(get(`#case-output-${style}`).value, expected, style);
    assert.equal(copyFor(get, "case-output-" + style).disabled, false);
  }
  enter(get, "case", "crèmeBrûlée__v2-ID 你好!");
  assert.equal(get("#case-output-snake").value, "crème_brûlée_v2_id_你好");
  assert.equal(get("#case-output-upper").value, "CRÈMEBRÛLÉE__V2-ID 你好!");
  enter(get, "case", "!!!");
  assert.equal(get("#case-output-snake").value, "");
  assert.equal(get("#case-output-upper").value, "!!!");
  get('[data-clear="case-input"]').dispatchEvent(new Event("click"));
  for (const style of Object.keys(cases)) {
    assert.equal(get(`#case-output-${style}`).value, "");
    assert.equal(copyFor(get, "case-output-" + style).disabled, true);
  }
});

test("DEV11 named zones handle date boundaries, non-hour offsets, gaps and folds without device-zone assumptions", () => {
  const get = openTools();
  const output = get("#timezone-output");
  const error = get("#timezone-error");
  assert.ok(output.value);
  get("#timezone-from").value = "UTC";
  get("#timezone-to").value = "Asia/Kathmandu";
  enter(get, "timezone", "2026-12-31T23:30");
  assert.equal(output.value, "2027-01-01 05:15 UTC+05:45");
  get("#timezone-from").value = "Europe/Berlin";
  get("#timezone-to").value = "America/New_York";
  enter(get, "timezone", "2026-10-25T02:30");
  assert.equal(output.value, "2026-10-24 20:30 UTC-04:00\n2026-10-24 21:30 UTC-04:00");
  assert.match(get("#timezone-note").textContent, /twice/);
  enter(get, "timezone", "2026-03-29T02:30");
  assert.match(error.textContent, /does not exist/);
  assert.equal(get("#timezone-note").textContent, "");
  assert.equal(output.value, "");
  assert.equal(copyFor(get, "timezone-output").disabled, true);
  enter(get, "timezone", "2026-03-29T03:30");
  assert.equal(output.value, "2026-03-28 21:30 UTC-04:00");
  get("#timezone-to").value = "Nowhere/Missing";
  enter(get, "timezone", "2026-03-29T03:30");
  assert.match(error.textContent, /recognised/);
  assert.equal(output.value, "");
  get("#timezone-to").value = "UTC";
  enter(get, "timezone", "");
  assert.equal(output.value, "");
  get("#timezone-now").dispatchEvent(new Event("click"));
  assert.ok(output.value);
  assert.equal(error.textContent, "");
});

function press(element, key, props = {}) {
  const event = Object.assign(new Event("keydown", { cancelable: true }), { key, ...props });
  element.dispatchEvent(event);
  return event.defaultPrevented;
}

test("DEV12 search uses only names and curated keyword prefixes, with every query term required", () => {
  const get = openTools({ hash: "#qr" });
  const search = get("#tool-search");
  assert.equal(press(get.window, "/"), true);
  assert.equal(search.attributes["aria-expanded"], "true");
  const find = (value) => {
    search.value = value;
    search.dispatchEvent(new Event("input"));
    return get("#tool-results").children.map((option) => option.textContent);
  };
  assert.equal(find("").length, 10);
  for (const [query, result] of [
    ["token", "JWT Inspector"], ["UnIqUe", "UUID Generator"], ["snake", "Text Case Converter"],
    [" snake_case ", "Text Case Converter"], ["uuid gen", "UUID Generator"], ["time zone", "Timezone Converter"],
    ["sched", "Cron Parser"], ["query", "URL Parser"], ["strength", "Password generator"],
    ["frequency", "List counter"], ["hex", "Encode / decode"], ["scan", "QR code"],
  ]) assert.deepEqual(find(query), [result], query);
  for (const query of ["tken", "snaek", "nque", "jwt uuid", "token 無", "?", "unrelated"]) {
    assert.deepEqual(find(query), [], query);
    assert.equal(get("#no-results").hidden, false);
    assert.equal(search.attributes["aria-activedescendant"], undefined);
    press(search, "Enter");
    assert.equal(get.location.hash, "#qr");
  }
  assert.deepEqual([...get.storage], [["4d-pocket-tool", "#qr"]]);
  assert.equal(press(search, "Escape"), true);
  assert.equal(search.value, "");
  assert.equal(get("#suggestions").hidden, true);
  assert.equal(search.attributes["aria-expanded"], "false");
  assert.deepEqual(shownTools(get), ["#qr"]);
});

test("DEV12 arrows, Enter and click use the existing tool links and leave typed data alone", () => {
  const get = openTools({ hash: "#url" });
  const search = get("#tool-search");
  enter(get, "url", "https://example.com/a");
  for (const props of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) {
    assert.equal(press(get.window, "/", props), false);
  }
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
    get.window.tagName = tagName;
    assert.equal(press(get.window, "/"), false);
  }
  get.window.tagName = "BODY";
  get.window.isContentEditable = true;
  assert.equal(press(get.window, "/"), false);
  get.window.isContentEditable = false;
  press(get.window, "/");
  search.value = "generator";
  search.dispatchEvent(new Event("input"));
  assert.equal(press(search, "ArrowUp"), true);
  assert.equal(search.attributes["aria-activedescendant"], "result-1");
  press(search, "ArrowDown");
  assert.equal(search.attributes["aria-activedescendant"], "result-0");
  press(search, "ArrowDown");
  assert.equal(press(search, "Enter"), true);
  assert.deepEqual(shownTools(get), ["#uuid"]);
  assert.equal(search.value, "");
  press(get.window, "/");
  search.value = "token";
  search.dispatchEvent(new Event("input"));
  get("#tool-results").children[0].dispatchEvent(new Event("click"));
  assert.deepEqual(shownTools(get), ["#jwt"]);
  assert.equal(get("#url-input").value, "https://example.com/a");
  assert.deepEqual([...get.storage], [["4d-pocket-tool", "#jwt"]]);
});
