"use strict";

const groups = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.<>?"
};

function generatePassword(length, selectedGroups, omitSimilar) {
  const pools = selectedGroups.map((group) =>
    omitSimilar ? groups[group].replace(/[0Oo1IilL]/g, "") : groups[group]
  );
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

document.body.classList.toggle("popup", location.protocol === "chrome-extension:");

const toolLinks = document.querySelectorAll(".tool-nav a");
function showActiveTool() {
  const active = location.hash === "#counter" ? "#counter" : "#password";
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
const passwordOutput = document.querySelector("#password-output");
const passwordStatus = document.querySelector("#password-status");
const passwordCopy = document.querySelector('[data-copy="password-output"]');

passwordForm.addEventListener("input", () => {
  passwordOutput.value = "";
  passwordCopy.disabled = true;
  passwordStatus.textContent = "";
});

passwordForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const options = new FormData(passwordForm);
  const selectedGroups = options.getAll("group");
  if (selectedGroups.length === 0) {
    passwordStatus.textContent = "Select at least one character group.";
    return;
  }
  const length = document.querySelector("#length").valueAsNumber;
  passwordOutput.value = generatePassword(length, selectedGroups, options.has("omit"));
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
