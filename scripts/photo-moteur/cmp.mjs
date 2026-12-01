// Compare deux photos (sorties de snap.mts) : node scripts/photo-moteur/cmp.mjs avant.json apres.json
// Compare deux photos : baisses, hausses, phrases en moins / en plus, lectures changées.
import { readFileSync } from "node:fs";
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")));
const rank = { manual: 0, partial: 1, full: 2 };
const down = [], up = [], fewer = [], more = [], changed = [];
for (const [n, x] of Object.entries(a)) {
  const y = b[n]; if (!y || x.err || y.err) { if (x.err !== y?.err) console.log("ERR", n, y?.err); continue; }
  if (rank[y.l] < rank[x.l]) down.push(n); else if (rank[y.l] > rank[x.l]) up.push(n);
  else if (y.u.length < x.u.length) fewer.push(n); else if (y.u.length > x.u.length) more.push(n);
  else if (x.h !== y.h) changed.push(n);
}
const cf = (o) => Object.values(o).filter((x) => x.c && x.l === "full").length;
console.log("commander full", cf(a), "->", cf(b), "| baisses", down.length, "hausses", up.length, "moins de phrases", fewer.length, "plus de phrases", more.length, "lecture changée (même niveau)", changed.length);
const show = (t, l) => l.length && console.log(t, l.slice(0, 40).join(" | "));
show("BAISSES:", down); show("PLUS:", more); show("CHANGÉES:", changed); show("HAUSSES:", up);
