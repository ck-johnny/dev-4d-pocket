import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext, runInNewContext } from "node:vm";

const source = readFileSync(new URL("../docs/app.js", import.meta.url), "utf8");
const qrSource = readFileSync(new URL("../docs/qr.js", import.meta.url), "utf8");
const page = readFileSync(new URL("../docs/index.html", import.meta.url), "utf8");

// Exercise the real form handlers with isolated controls and no clipboard or network.
function openTools({ hash = "", clipboard } = {}) {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, Object.assign(new EventTarget(), {
        value: "", fields: new URLSearchParams(),
      }));
    }
    return elements.get(selector);
  }
  Object.assign(element("#length"), { validity: { valid: true }, valueAsNumber: 20 });

  // Links and copy buttons are read from the real page, so a renamed control fails here.
  const links = [...page.match(/<nav class="tool-nav"[\s\S]*?<\/nav>/)[0].matchAll(/href="([^"]+)"/g)]
    .map(([, href]) => ({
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
  const canvasClasses = new Set();
  element("#qr-canvas").classList = {
    contains: (name) => canvasClasses.has(name),
    toggle(name, on) { if (on) canvasClasses.add(name); else canvasClasses.delete(name); },
  };
  element("#qr-canvas").style = { setProperty(name, value) { this[name] = String(value); } };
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
  const context = createContext({
    crypto: webcrypto,
    document: {
      body: { classList: { toggle() {} } },
      querySelector: element,
      querySelectorAll: (selector) => ({ ".tool-nav a": links, "[data-copy]": copyButtons })[selector] ?? [],
      getElementById: (id) => element(`#${id}`),
    },
    FormData: class {
      constructor(form) { return form.fields; }
    },
    location,
    navigator: { clipboard },
    TextDecoder,
    TextEncoder,
    window,
  });
  runInContext(qrSource, context);
  runInContext(source, context);
  const lookedUp = [...elements.keys()];
  return Object.assign(element, { drawn, links, location, lookedUp, window });
}

test("DEV1 rejects an empty selection and invalidates the previous password on input", () => {
  const get = openTools();
  const form = get("#password-form");
  const output = get("#password-output");
  const copy = get('[data-copy="password-output"]');
  form.dispatchEvent(new Event("submit"));
  assert.match(get("#password-status").textContent, /select at least one/i);
  assert.equal(output.value, "");

  form.fields.append("group", "upper");
  form.fields.append("group", "digits");
  form.fields.set("omit", "on");
  form.dispatchEvent(new Event("submit"));
  assert.match(output.value, /^(?=.*[A-Z])(?=.*[2-9])[A-HJ-KM-NP-Z2-9]{20}$/);
  assert.equal(copy.disabled, false);

  get("#length").valueAsNumber = 24;
  form.dispatchEvent(new Event("input"));
  assert.equal(output.value, "");
  assert.equal(copy.disabled, true);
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

test("DEV2 counts trimmed entries and preserves literal JSON keys across case changes", () => {
  const get = openTools();
  const form = get("#counter-form");
  const output = get("#count-output");
  get("#list-input").value = " A, a , A\r\n ,\n __proto__ ,";
  form.dispatchEvent(new Event("submit"));
  assert.deepEqual(JSON.parse(output.value), { A: 2, a: 1, ["__proto__"]: 1 });
  assert.equal(get("#counter-status").textContent, "4 items · 3 unique keys");

  form.fields.set("ignore-case", "on");
  form.dispatchEvent(new Event("input"));
  assert.equal(output.value, "");
  assert.equal(get('[data-copy="count-output"]').disabled, true);
  form.dispatchEvent(new Event("submit"));
  assert.deepEqual(JSON.parse(output.value), { a: 3, ["__proto__"]: 1 });
  assert.equal(get("#counter-status").textContent, "4 items · 2 unique keys");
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
  assert.equal(get("#qr-note").textContent, "21 × 21 modules for 9 bytes.");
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
  assert.match(get("#qr-note").textContent, /2332 bytes, and the limit is 2331/);
  form.fields.set("level", "L");
  form.dispatchEvent(new Event("input"));
  assert.equal(canvas.hidden, false);
  assert.equal(canvas.width, (161 + 8) * 4);
  assert.equal(get("#qr-note").textContent, "161 × 161 modules for 2332 bytes. A code this dense scans best from the downloaded image.");
  assert.equal(canvas.classList.contains("dense"), true);

  // Size 19 is 93 modules, or 101 with its quiet zone: the first too dense for the small preview.
  form.fields.set("level", "M");
  makeCode("x".repeat(560));
  assert.equal(get("#qr-note").textContent, "89 × 89 modules for 560 bytes.");
  assert.equal(canvas.classList.contains("dense"), false);
  makeCode("x".repeat(561));
  assert.match(get("#qr-note").textContent, /^93 × 93 modules for 561 bytes\. A code this dense/);
  assert.equal(canvas.classList.contains("dense"), true);
  assert.equal(canvas.style["--modules"], "101");

  makeCode("\ud800");
  assert.equal(canvas.hidden, true);
  assert.equal(canvas.classList.contains("dense"), false);
  assert.match(get("#qr-note").textContent, /unpaired surrogate/);
  makeCode("");
  assert.equal(canvas.hidden, true);
  assert.equal(get("#qr-note").textContent, "");
  assert.equal(download.disabled, true);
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

test("DEV3 each tab shows only its own tool and an unknown address falls back to the password tool", () => {
  const get = openTools({ hash: "#convert" });
  const tools = get.links.map((link) => link.getAttribute("href"));
  assert.deepEqual(tools, ["#password", "#counter", "#convert", "#qr"]);
  const shown = () => tools.filter((tool) => !get(tool).hidden);
  const current = () => get.links.filter((link) => link.attributes["aria-current"]).map((link) => link.getAttribute("href"));
  assert.deepEqual([shown(), current()], [["#convert"], ["#convert"]]);

  for (const [hash, expected] of [["#qr", "#qr"], ["#counter", "#counter"], ["#nowhere", "#password"], ["", "#password"], ["#password", "#password"]]) {
    get.location.hash = hash;
    get.window.dispatchEvent(new Event("hashchange"));
    assert.deepEqual([shown(), current()], [[expected], [expected]], hash);
  }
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
