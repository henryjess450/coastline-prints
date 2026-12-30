// The package folders that differ between two package-lock.json files, one per line (for deploy.sh).
import { readFileSync } from "node:fs";

const [before, now] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")).packages);
const differs = (p) => p && (before[p]?.version !== now[p]?.version || before[p]?.integrity !== now[p]?.integrity);
const changed = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter(differs).sort();
// A folder covers the packages inside it.
const top = changed.filter((p) => !changed.some((q) => p.startsWith(`${q}/`)));
if (top.length) console.log([...top, "node_modules/.package-lock.json"].join("\n"));
