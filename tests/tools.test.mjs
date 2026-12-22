import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../docs/app.js", import.meta.url), "utf8");

// Exercise the real form handlers with isolated controls and no clipboard or network.
function openTools() {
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
  runInNewContext(source, {
    crypto: webcrypto,
    document: {
      body: { classList: { toggle() {} } },
      querySelector: element,
      querySelectorAll: () => [],
    },
    FormData: class {
      constructor(form) { return form.fields; }
    },
    location: { protocol: "https:", hash: "" },
    window: new EventTarget(),
  });
  return element;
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
