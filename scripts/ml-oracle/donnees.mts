// Jeu de données « texte Oracle → structure du moteur » pour affiner un petit modèle (Unsloth).
// Usage : npx tsx scripts/ml-oracle/donnees.mts [--sortie dossier] [--bulk fichier.jsonl|auto] [--max-sortie 1800]
// Sources : préconstruits (precon-oracle.json), decks de test (packages/core/test/*-oracle.json), et le bulk Scryfall si demandé.
// Seules les lignes que le moteur lit déjà entièrement (aucun `unknown`) deviennent des exemples : la « vérité » est donc la lecture par motifs.
// Aucun nom de carte dans les exemples (remplacé par ~), aucune donnée personnelle.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { parseSpellEffects } from "../../packages/core/src/effects.ts";
import { parsePermanentAbilities } from "../../packages/core/src/triggers.ts";
import { FORMAT_VERSION, TASKS, invite, type Tache } from "./format.mts";

const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const sortie = arg("--sortie") ?? "ml-data";
const maxSortie = Number(arg("--max-sortie") ?? 1800);
const bulk = arg("--bulk");

interface Carte { name: string; typeLine: string; oracleText: string }
const cartes = new Map<string, Carte>();
const ajouter = (c: Carte) => { if (c.name && c.oracleText && !cartes.has(c.name)) cartes.set(c.name, c); };

const precon = JSON.parse(readFileSync("packages/app/src/renderer/src/data/precon-oracle.json", "utf8")) as { cards: Record<string, { t: string; o: string }> };
for (const [name, v] of Object.entries(precon.cards)) ajouter({ name, typeLine: v.t, oracleText: v.o });
for (const f of readdirSync("packages/core/test").filter((x) => x.endsWith("-oracle.json"))) {
  const arr = JSON.parse(readFileSync(`packages/core/test/${f}`, "utf8"));
  if (Array.isArray(arr)) for (const c of arr) if (c?.name && c?.oracleText) ajouter({ name: c.name, typeLine: c.typeLine ?? "", oracleText: c.faces ? c.faces.map((x: any) => x.oracleText).join("\n") : c.oracleText });
}
if (bulk) {
  const { oracleCards } = await import("../photo-moteur/oracle-cache.mts");
  const fichier = await oracleCards(bulk === "auto" ? undefined : bulk);
  for (const l of readFileSync(fichier, "utf8").split("\n")) {
    if (!l) continue;
    const r = JSON.parse(l);
    if (["art_series", "token", "double_faced_token", "emblem"].includes(r.layout)) continue;
    ajouter({ name: r.name, typeLine: r.type_line ?? "", oracleText: r.oracle_text ?? (r.card_faces ?? []).map((f: any) => f.oracle_text ?? "").join("\n") });
  }
}
console.log(`${cartes.size} cartes lues`);

/** Retire ce qui ne se sérialise pas fidèlement (fonction, RegExp, Map, undefined) : l'exemple est alors écarté. */
function propre(v: unknown): boolean {
  if (typeof v === "function" || typeof v === "symbol" || typeof v === "bigint") return false;
  if (v instanceof RegExp || v instanceof Map || v instanceof Set) return false;
  if (Array.isArray(v)) return v.every(propre);
  if (v && typeof v === "object") return Object.values(v).every((x) => x === undefined || propre(x));
  return true;
}
const sansTexte = (o: Record<string, any>) => { const { text, costText, ...reste } = o; return reste; };
const anonyme = (texte: string, nom: string) => {
  const court = nom.split(" // ")[0]!;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let t = texte.replace(new RegExp(esc(nom), "g"), "~").replace(new RegExp(esc(court), "g"), "~");
  // « Jodah, Archmage Eternal » → « Jodah » dans le texte : le prénom (avant la virgule) vaut aussi le nom.
  const prenom = court.split(",")[0]!;
  if (prenom !== court && prenom.length > 3) t = t.replace(new RegExp(`\\b${esc(prenom)}\\b`, "g"), "~");
  return t;
};
const nettoie = (t: string) => t.replace(/ \([^)]*\)(?=[ .,])/g, "").replace(/\([^)]*\)/g, "").trim();

const vus = new Map<string, number>();
const exemples: { task: Tache; input: string; output: string; carte: string }[] = [];
const stats: Record<string, number> = {};
function pousse(task: Tache, input: string, sortieObj: unknown, carte: string) {
  if (!propre(sortieObj)) { stats["écarté : non sérialisable"] = (stats["écarté : non sérialisable"] ?? 0) + 1; return; }
  const output = JSON.stringify(sortieObj);
  if (output.length > maxSortie) { stats["écarté : trop long"] = (stats["écarté : trop long"] ?? 0) + 1; return; }
  const cle = `${task}\u0000${input}`;
  if (vus.has(cle)) return;
  vus.set(cle, 1);
  exemples.push({ task, input, output, carte });
  stats[task] = (stats[task] ?? 0) + 1;
}

const spellSansUnknown = (s: ReturnType<typeof parseSpellEffects>) => { const { unknown, ...r } = s; return r; };
for (const c of cartes.values()) {
  const texte = anonyme(c.oracleText, c.name);
  const sorts = /\b(Instant|Sorcery)\b/.test(c.typeLine);
  for (const face of texte.split("\n//\n")) {
    // Sort entier (une face à la fois).
    if (sorts) {
      const s = parseSpellEffects(face, "~");
      if (s.unknown.length === 0 && s.effects.length > 0) pousse("sort", nettoie(face), spellSansUnknown(s), c.name);
    }
    for (const ligne of face.split("\n")) {
      const l = nettoie(ligne);
      if (!l || /^[•]/.test(l)) continue;
      if (sorts) {
        // Phrase seule d'un sort : sert de filet de secours quand une seule phrase est inconnue.
        for (const ph of l.split(/(?<=\.)\s+(?=[A-Z])/)) {
          if (ph.length < 8) continue;
          const s = parseSpellEffects(ph, "~");
          if (s.unknown.length === 0 && s.effects.length > 0) pousse("sort", ph, spellSansUnknown(s), c.name);
        }
        continue;
      }
      const a = parsePermanentAbilities(l, "~", c.typeLine);
      if (a.unknown.length > 0) continue;
      const n = a.triggers.length + a.activated.length + a.statics.length;
      if (n !== 1) continue;
      if (a.triggers.length === 1) pousse("declencheur", l, sansTexte(a.triggers[0] as any), c.name);
      else if (a.activated.length === 1) pousse("activee", l, sansTexte(a.activated[0] as any), c.name);
      else pousse("statique", l, a.statics[0], c.name);
    }
  }
}

// Découpe stable par carte (hachage du nom) : aucune carte n'est à la fois en entraînement et en évaluation.
const part = (nom: string) => (parseInt(createHash("sha1").update(nom).digest("hex").slice(0, 6), 16) % 100 < 5 ? "eval" : "train");
mkdirSync(sortie, { recursive: true });
const out = { train: [] as string[], eval: [] as string[] };
for (const e of exemples) out[part(e.carte)].push(JSON.stringify({ task: e.task, input: e.input, output: e.output }));
// Version « conversation » pour Unsloth Studio (colonne `messages`) : à téléverser telle quelle.
const chat = (e: { task: Tache; input: string; output: string }) => JSON.stringify({ messages: [{ role: "user", content: invite(e.task, e.input) }, { role: "assistant", content: e.output }] });
writeFileSync(`${sortie}/train-studio.jsonl`, exemples.filter((e) => part(e.carte) === "train").map(chat).join("\n") + "\n");
writeFileSync(`${sortie}/eval-studio.jsonl`, exemples.filter((e) => part(e.carte) === "eval").map(chat).join("\n") + "\n");
writeFileSync(`${sortie}/train.jsonl`, out.train.join("\n") + "\n");
writeFileSync(`${sortie}/eval.jsonl`, out.eval.join("\n") + "\n");

// Vocabulaire pour la validation (validateur.mts) : clés de premier niveau par tâche, genres d'effets connus du moteur.
const cles: Record<string, Set<string>> = {};
const sourcesTypes = readFileSync("packages/core/src/effects-types.ts", "utf8");
const genres = new Set([...sourcesTypes.matchAll(/\{ type: "([A-Za-z0-9]+)"/g)].map((m) => m[1]!));
for (const e of exemples) {
  const o = JSON.parse(e.output);
  for (const x of e.task === "sort" ? o.effects : (o.effects?.effects ?? [])) if (typeof x?.type === "string") genres.add(x.type);
  (cles[e.task] ??= new Set()).add("*");
  for (const k of Object.keys(o)) cles[e.task]!.add(k);
}
writeFileSync(`${sortie}/vocabulaire.json`, JSON.stringify({ version: FORMAT_VERSION, taches: TASKS, clesPremierNiveau: Object.fromEntries(Object.entries(cles).map(([k, v]) => [k, [...v].filter((x) => x !== "*").sort()])), genresEffets: [...genres].sort() }, null, 1));
console.log(stats);
console.log(`train ${out.train.length} · eval ${out.eval.length} → ${sortie}/`);
