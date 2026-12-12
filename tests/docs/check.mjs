import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const exclude = [
  ".git",
  ".local",
  "node_modules",
  ".next",
  "out",
  "bin",
  "obj",
  "coverage",
  "TestResults",
  "test-results",
  "playwright-report",
  "storybook-static",
].map((dir) => "**/" + dir + "/**");
const errors = [];
const docs = new Map();
let links = 0;

// Inline links and reference definitions. Leave example links in code and images alone.
const link =
  /(?:(?<![!\\])\[[^\]]*\]\(\s*|^\s{0,3}\[[^\]]+\]:\s*)(?:<([^>]+)>|((?:\\.|[^\s()\\]|\([^()]*\))+))/g;
for (const path of globSync("**/*.md", { cwd: root, exclude })) {
  const name = path.split(sep).join("/");
  const lines = readFileSync(join(root, path), "utf8").split(/\r?\n/);
  let fence;
  const prose = lines.map((line, i) => {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/)?.[1];
    if (marker && !fence) {
      fence = marker;
      return "";
    }
    if (fence) {
      if (marker?.startsWith(fence)) fence = undefined;
      return "";
    }
    return line
      .replace(/(`+).*?\1/g, "")
      .replace(link, (match, angle, plain) => {
        const url = angle ?? plain;
        const target = url.split(/[?#]/, 1)[0];
        if (target && !/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(target)) {
          links++;
          const location = name + ":" + (i + 1);
          try {
            const file = decodeURIComponent(target.replace(/\\([()])/g, "$1"));
            const absolute = resolve(root, dirname(path), file);
            if (!existsSync(absolute))
              errors.push(location + " missing target " + url);
          } catch {
            errors.push(location + " invalid URL " + url);
          }
        }
        // Preserve labels for scenario references while ignoring IDs in destinations.
        return match.slice(0, match.indexOf("]") + 1);
      });
  });
  docs.set(name, prose);
}

const twoDigits = (n) => String(n).padStart(2, "0");
const scenarioFile = "docs/SCENARIOS.md";
const roadmapFile = "docs/ROADMAP.md";
const scenarios = new Map();
const stages = new Map();

// Read only the named tables. Other tables, including the visual comparison, have no IDs.
function* rows(name, heading) {
  let active = false;
  for (const [i, line] of (docs.get(name) ?? []).entries()) {
    if (!line.startsWith("|")) {
      active = false;
      continue;
    }
    const cells = line
      .trimEnd()
      .replace(/\|$/, "")
      .slice(1)
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim());
    if (cells[0] === heading) active = true;
    else if (active && !/^:?-+:?$/.test(cells[0])) {
      yield { at: name + ":" + (i + 1), cells };
    }
  }
}

for (const {
  at,
  cells: [id, stage, action, result],
} of rows(scenarioFile, "Код")) {
  if (
    !/^[A-Z]\d{2}$/.test(id) ||
    !/^\d{2}$/.test(stage) ||
    !action ||
    !result
  ) {
    errors.push(at + " invalid scenario " + id);
  }
  if (scenarios.has(id)) errors.push(at + " duplicate scenario " + id);
  scenarios.set(id, stage);
}
if (!scenarios.size) errors.push(scenarioFile + " has no scenarios");

function references(text, at) {
  const ids = new Set();
  for (const [range, prefix, start, endPrefix, end = start] of text.matchAll(
    /\b([A-Z])(\d{2})(?:\s*[-–—]\s*([A-Z])(\d{2}))?\b/g,
  )) {
    if ((endPrefix && endPrefix !== prefix) || end < start) {
      errors.push(at + " invalid scenario range " + range);
      continue;
    }
    for (let n = Number(start); n <= Number(end); n++) {
      const id = prefix + twoDigits(n);
      if (!scenarios.has(id)) errors.push(at + " unknown scenario " + id);
      ids.add(id);
    }
  }
  return ids;
}

for (const {
  at,
  cells: [title, steps, result],
} of rows(roadmapFile, "Этап")) {
  const stage = title.match(/^(\d{2})\.\s+\S/)?.[1];
  if (stage !== twoDigits(stages.size) || stages.has(stage)) {
    errors.push(
      at + " expected stage " + twoDigits(stages.size) + ", got " + title,
    );
  }
  if (
    !steps?.includes(stage + ".1 ") ||
    !steps.includes(stage + ".2 ") ||
    !result
  ) {
    errors.push(at + " missing substeps or acceptance criteria");
  }
  stages.set(stage, references(result ?? "", at));
}
if (stages.size !== 19) errors.push(roadmapFile + " must cover stages 00–18");
for (const [id, stage] of scenarios) {
  if (!stages.get(stage)?.has(id))
    errors.push(id + " missing from stage " + stage);
}
for (const name of [
  "docs/PRODUCT_SPEC.md",
  "docs/ENIX_ENGINE.md",
  "docs/COMPETITORS.md",
]) {
  const lines = docs.get(name);
  if (!lines) errors.push("Missing " + name);
  lines?.forEach((line, i) => references(line, name + ":" + (i + 1)));
}

console.log(
  "Checked %d Markdown files, %d links, %d scenarios, %d stages.",
  docs.size,
  links,
  scenarios.size,
  stages.size,
);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
}
