import fs from "node:fs";
const { cardSupport } = await import(process.cwd() + "/packages/core/src/effects.ts");
const arr = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const c of arr) {
  const s: any = cardSupport(c);
  console.log(s.level === "full" ? "FULL" : s.level.toUpperCase(), c.name, s.level === "full" ? "" : JSON.stringify(s.manual ?? s.lines ?? s).slice(0, 400));
}
