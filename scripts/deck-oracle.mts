// Génère le fichier Oracle d'un deck pour les tests (`packages/core/test/<deck>-oracle.json`) à partir de sa liste et du bulk Scryfall en cache.
// Usage : npx tsx scripts/deck-oracle.mts <liste.txt> <sortie.json> [--gaps]
//   --gaps : ne garde que les cartes que le moteur ne gère pas entièrement (comme le Prompt moteur), pour un test plus léger.
// Aucun jeton, aucune donnée personnelle : seulement le texte Oracle public. Sortie : [{ name, typeLine, oracleText, manaCost, power, toughness, loyalty }].
import { readFileSync, writeFileSync } from "node:fs";
import { parseDeckList } from "../packages/core/src/deck/parse.ts";
import { cardSupport } from "../packages/core/src/effects.ts";
import { oracleCards } from "./photo-moteur/oracle-cache.mts";

const [listFile, out, ...flags] = process.argv.slice(2);
if (!listFile || !out) throw new Error("Usage : npx tsx scripts/deck-oracle.mts <liste.txt> <sortie.json> [--gaps]");
const deck = parseDeckList(readFileSync(listFile, "utf8"));
if (deck.errors.length) console.warn("Lignes illisibles :", deck.errors.map((e) => `${e.line}: ${e.text}`).join(" | "));
const wanted = new Map<string, number>();
for (const e of [...deck.commanders, ...deck.mainboard]) wanted.set(e.name.toLowerCase(), e.quantity);

const found = new Map<string, any>();
for (const l of readFileSync(await oracleCards(), "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l);
  // Cartes d'illustration (« Omniscience // Omniscience », type « Card // Card »), jetons, emblèmes : jamais une carte du deck.
  if (r.layout === "art_series" || r.layout === "token" || r.layout === "double_faced_token" || r.layout === "emblem") continue;
  const key = String(r.name).toLowerCase();
  const front = key.split(" // ")[0]!;
  const hit = wanted.has(key) ? key : wanted.has(front) ? front : undefined;
  if (!hit || found.has(hit)) continue;
  const faces = (r.card_faces ?? []).filter((f: any) => f.oracle_text !== undefined);
  const f0 = r.card_faces?.[0] ?? r;
  found.set(hit, {
    name: r.name,
    typeLine: r.type_line ?? f0.type_line ?? "",
    oracleText: r.oracle_text ?? faces.map((f: any) => f.oracle_text).join("\n//\n"),
    ...(r.mana_cost ?? f0.mana_cost ? { manaCost: r.mana_cost ?? f0.mana_cost } : {}),
    ...(f0.power !== undefined ? { power: f0.power, toughness: f0.toughness } : {}),
    ...(f0.loyalty !== undefined ? { loyalty: f0.loyalty } : {}),
    ...(faces.length > 1 ? { faces: faces.map((f: any) => ({ name: f.name, typeLine: f.type_line, oracleText: f.oracle_text, ...(f.mana_cost ? { manaCost: f.mana_cost } : {}), ...(f.power !== undefined ? { power: f.power, toughness: f.toughness } : {}), ...(f.loyalty !== undefined ? { loyalty: f.loyalty } : {}) })) } : {}),
  });
}
const missing = [...wanted.keys()].filter((k) => !found.has(k));
if (missing.length) console.warn("Cartes introuvables dans le bulk :", missing.join(", "));
let cards = [...found.values()];
if (flags.includes("--gaps")) cards = cards.filter((c) => cardSupport(c).level !== "full");
writeFileSync(out, JSON.stringify(cards, null, 1) + "\n");
console.log(`${cards.length} cartes écrites dans ${out} (${found.size}/${wanted.size} trouvées)`);
