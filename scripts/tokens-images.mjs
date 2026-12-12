// Construit packages/app/src/renderer/src/data/token-images.json : les jetons officiels (Scryfall, layout « token »
// et « double_faced_token ») avec leur image, pour afficher le vrai visuel d'un jeton créé par le moteur.
// Usage : node scripts/tokens-images.mjs <oracle-cards-….jsonl>   (bulk « Oracle Cards » ou « Default Cards »)
import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const entree = process.argv[2];
if (!entree) {
  console.error("Usage : node scripts/tokens-images.mjs <bulk.jsonl>");
  process.exit(1);
}
const PREFIXE = "https://cards.scryfall.io/normal/front/";
const vus = new Map();
for await (const ligne of createInterface({ input: createReadStream(entree) })) {
  if (!ligne.includes('"token"')) continue;
  let c;
  try { c = JSON.parse(ligne.replace(/,$/, "")); } catch { continue; }
  if (c.layout !== "token" && c.layout !== "double_faced_token") continue;
  const face = c.card_faces?.[0] ?? c;
  const img = (c.image_uris ?? face.image_uris)?.normal;
  if (!img?.startsWith(PREFIXE)) continue;
  const typeLine = (face.type_line ?? c.type_line ?? "").replace(/^Token\s+/, "");
  const entry = {
    n: face.name ?? c.name,
    t: typeLine,
    c: (face.colors ?? c.colors ?? []).join(""),
    p: face.power ?? "",
    d: face.toughness ?? "",
    k: (c.keywords ?? []).slice().sort(),
    o: face.oracle_text ?? "",
    i: img.slice(PREFIXE.length),
    h: c.highres_image ? 1 : 0,
    r: c.released_at ?? "",
  };
  const cle = [entry.n, entry.t, entry.c, entry.p, entry.d, entry.o].join("|");
  const ancien = vus.get(cle);
  // Une seule image par jeton identique : la plus nette, puis la plus récente.
  if (!ancien || entry.h > ancien.h || (entry.h === ancien.h && entry.r > ancien.r)) vus.set(cle, entry);
}
const liste = [...vus.values()]
  .sort((a, b) => a.n.localeCompare(b.n) || a.t.localeCompare(b.t) || a.i.localeCompare(b.i))
  .map(({ h, r, ...e }) => e);
writeFileSync(new URL("../packages/app/src/renderer/src/data/token-images.json", import.meta.url), JSON.stringify(liste));
console.log(`${liste.length} jetons`);
