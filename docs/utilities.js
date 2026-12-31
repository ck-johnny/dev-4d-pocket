"use strict";

// Keep the beginning of a capitalised word separate from a preceding acronym (HTTPServer).
function textCases(text) {
  const words = text
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
  const capitalised = words.map((word) => word.replace(/^./u, (letter) => letter.toUpperCase()));
  return {
    snake: words.join("_"),
    camel: (words[0] ?? "") + capitalised.slice(1).join(""),
    pascal: capitalised.join(""),
    kebab: words.join("-"),
    constant: words.join("_").toUpperCase(),
    title: capitalised.join(" "),
    lower: text.toLowerCase(),
    upper: text.toUpperCase(),
  };
}

const cronFields = [
  { label: "Minute", min: 0, max: 59 },
  { label: "Hour", min: 0, max: 23 },
  { label: "Day of month", min: 1, max: 31 },
  { label: "Month", min: 1, max: 12, names: "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ") },
  { label: "Day of week", min: 0, max: 7, names: "Sun Mon Tue Wed Thu Fri Sat".split(" ") },
];

function cronField(source, { label, min, max, names }) {
  const values = new Set();
  const invalid = new Error(`Check the ${label.toLowerCase()} field. Use ${min} to ${max}${names ? " or three-letter names" : ""} and positive steps.`);
  function number(token) {
    if (/^\d+$/.test(token)) return Number(token);
    const index = names?.findIndex((name) => name.toUpperCase() === token.toUpperCase());
    if (index >= 0) return min + index;
    throw invalid;
  }
  for (const part of source.split(",")) {
    const match = /^(\*|[a-z\d]+)(?:-([a-z\d]+))?(?:\/(\d+))?$/i.exec(part);
    if (!match) throw invalid;
    const [, first, last, stepText] = match;
    const step = Number(stepText ?? 1);
    const wildcard = first === "*";
    const start = wildcard ? min : number(first);
    let end = last ? number(last) : wildcard ? max : start;
    // Sunday can end a range like FRI-SUN or start one like SUN-TUE.
    if (last?.toUpperCase() === "SUN" && start > 0) end = 7;
    if ((wildcard && last) || (stepText && !wildcard && !last) ||
        start < min || end > max || start > end || !Number.isSafeInteger(step) || step < 1) throw invalid;
    for (let i = start; i <= end; i += step) values.add(max === 7 && i === 7 ? 0 : i);
  }
  const sorted = [...values].sort((a, b) => a - b);
  let description = sorted.map((value) => names ? names[value - min] : value).join(", ");
  if (source === "*") description = label.startsWith("Day") ? "Every day" : "Every " + label.toLowerCase();
  return { label, values: sorted, description, wildcard: source.startsWith("*") };
}

function parseCron(text, now = new Date()) {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error("Enter five fields, from minute to day of week.");
  const fields = parts.map((part, i) => cronField(part, cronFields[i]));
  const [minutes, hours, dates, months, weekdays] = fields;
  // Traditional cron accepts either day field when both have explicit restrictions.
  const eitherDay = !dates.wildcard && !weekdays.wildcard;
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  const runs = [];
  // An eight-year gap between leap days is possible at a century. Scan days, never minutes.
  const limit = day.getUTCFullYear() + 40;
  for (; day.getUTCFullYear() <= limit; day.setUTCDate(day.getUTCDate() + 1)) {
    if (!months.values.includes(day.getUTCMonth() + 1)) continue;
    const dateMatches = dates.values.includes(day.getUTCDate());
    const weekdayMatches = weekdays.values.includes(day.getUTCDay());
    if (!(eitherDay ? dateMatches || weekdayMatches : dateMatches && weekdayMatches)) continue;
    for (const hour of hours.values) {
      for (const minute of minutes.values) {
        const run = new Date(day.getTime() + (hour * 60 + minute) * 60000);
        if (run <= now) continue;
        runs.push(run.toISOString().slice(0, 16).replace("T", " "));
        if (runs.length === 5) return { fields, runs, eitherDay };
      }
    }
  }
  throw new Error("No matching date in the next 40 years. Check the month and day.");
}

function zoneFormatter(zone) {
  if (!zone.trim()) throw new Error("Choose both time zones.");
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: zone.trim(), year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
      timeZoneName: "longOffset",
    });
  } catch {
    throw new Error("Choose a recognised time zone, such as Europe/Berlin or UTC.");
  }
}

function timeInZone(formatter, instant) {
  const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, value]));
  const date = `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
  return {
    local: `${date}T${parts.hour}:${parts.minute}:${parts.second}`,
    offset: parts.timeZoneName.replace("GMT", "UTC").replace("UTC+00:00", "UTC"),
  };
}

function convertTime(input, from, to) {
  const source = zoneFormatter(from);
  const destination = zoneFormatter(to);
  const local = input.length === 16 ? input + ":00" : input;
  const wall = Date.parse(local + "Z");
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 19) !== local) {
    throw new Error("Enter a complete date and time.");
  }
  // Sample both sides of any offset change. Only exact round trips are real instants.
  // A spring gap has none, and a repeated hour in autumn has two.
  const offsets = new Set();
  for (const days of [-1, 0, 1]) {
    const sample = wall + days * 86400000;
    offsets.add(Date.parse(timeInZone(source, sample).local + "Z") - sample);
  }
  const instants = [...offsets].map((offset) => wall - offset)
    .filter((instant) => timeInZone(source, instant).local === local)
    .sort((a, b) => a - b);
  if (!instants.length) throw new Error("This local time does not exist because the clocks moved forward. Choose another time.");
  return instants.map((instant) => {
    const time = timeInZone(destination, instant);
    return `${time.local.replace("T", " ").replace(/:00$/, "")} ${time.offset}`;
  });
}
