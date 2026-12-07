// Validateur des sorties du modèle : le moteur ne suit JAMAIS une sortie non validée (voir docs/ml-oracle.md).
// Usage : npx tsx scripts/ml-oracle/validateur.mts <vocabulaire.json> <sorties.jsonl>   (lignes {task, input, output [, attendu]})
// Un contrôle structurel seulement : JSON valide, clés de premier niveau connues, genres d'effets connus du moteur, indices de cibles dans les bornes,
// taille et profondeur bornées. La conformité aux règles officielles vient de l'exécuteur du moteur (spell-exec/), jamais du modèle.
import { readFileSync } from "node:fs";
import type { Tache } from "./format.mts";

export interface Vocabulaire { version: number; clesPremierNiveau: Record<string, string[]>; genresEffets: string[] }
export type Verdict = { ok: true; valeur: any } | { ok: false; raison: string };

const PROFONDEUR_MAX = 14;
const TAILLE_MAX = 6000;

function profondeur(v: unknown, d = 0): number {
  if (d > PROFONDEUR_MAX) return d;
  if (Array.isArray(v)) return Math.max(d, ...v.map((x) => profondeur(x, d + 1)));
  if (v && typeof v === "object") return Math.max(d, ...Object.values(v).map((x) => profondeur(x, d + 1)));
  return d;
}

/** Parcourt tous les objets `{ type: <genre>, … }` et les champs `target` / `targets` numériques. */
function parcourt(v: unknown, f: (o: Record<string, any>) => string | null): string | null {
  if (Array.isArray(v)) { for (const x of v) { const r = parcourt(x, f); if (r) return r; } return null; }
  if (v && typeof v === "object") {
    const r = f(v as Record<string, any>);
    if (r) return r;
    for (const x of Object.values(v)) { const r2 = parcourt(x, f); if (r2) return r2; }
  }
  return null;
}

export function valide(task: Tache, sortie: string, vocab: Vocabulaire): Verdict {
  if (sortie.length > TAILLE_MAX) return { ok: false, raison: "trop long" };
  let v: any;
  try { v = JSON.parse(sortie); } catch { return { ok: false, raison: "JSON invalide" }; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, raison: "objet attendu" };
  if (profondeur(v) > PROFONDEUR_MAX) return { ok: false, raison: "trop profond" };
  const permises = new Set(vocab.clesPremierNiveau[task] ?? []);
  if (task !== "statique") for (const k of Object.keys(v)) if (!permises.has(k)) return { ok: false, raison: `clé inconnue « ${k} »` };
  const genres = new Set(vocab.genresEffets);
  // Sort : { targets, effects } ; déclencheur / activée : { …, effects: { targets, effects } }.
  const corps = task === "sort" ? v : task === "statique" ? null : v.effects;
  if (task !== "statique") {
    if (!corps || !Array.isArray(corps.effects) || !Array.isArray(corps.targets)) return { ok: false, raison: "targets/effects manquants" };
    if (task === "declencheur" && !v.condition?.on) return { ok: false, raison: "condition manquante" };
    if (task === "activee" && !v.cost) return { ok: false, raison: "coût manquant" };
    const n = corps.targets.length;
    const erreur = parcourt(corps.effects, (o) => {
      if (typeof o.type === "string" && "target" in o && typeof o.target === "number" && !(o.target >= 0 && o.target < Math.max(n, 1) && Number.isInteger(o.target))) return `cible ${o.target} hors bornes`;
      return null;
    });
    if (erreur) return { ok: false, raison: erreur };
    for (const e of corps.effects) if (!e || typeof e.type !== "string" || !genres.has(e.type)) return { ok: false, raison: `genre d'effet inconnu « ${e?.type} »` };
  }
  return { ok: true, valeur: v };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [vf, sf] = process.argv.slice(2);
  if (!vf || !sf) throw new Error("Usage : npx tsx scripts/ml-oracle/validateur.mts <vocabulaire.json> <sorties.jsonl>");
  const vocab = JSON.parse(readFileSync(vf, "utf8")) as Vocabulaire;
  let ok = 0, exact = 0, n = 0, avecAttendu = 0;
  const raisons: Record<string, number> = {};
  for (const l of readFileSync(sf, "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(l) as { task: Tache; output: string; attendu?: string };
    n++;
    const verdict = valide(r.task, r.output, vocab);
    if (verdict.ok) ok++; else raisons[verdict.raison] = (raisons[verdict.raison] ?? 0) + 1;
    if (r.attendu !== undefined) { avecAttendu++; if (verdict.ok && JSON.stringify(verdict.valeur) === JSON.stringify(JSON.parse(r.attendu))) exact++; }
  }
  console.log(`${n} sorties · ${ok} valides (${((100 * ok) / n).toFixed(1)} %)` + (avecAttendu ? ` · ${exact}/${avecAttendu} identiques à la lecture du moteur (${((100 * exact) / avecAttendu).toFixed(1)} %)` : ""));
  console.log("Rejets :", raisons);
}
