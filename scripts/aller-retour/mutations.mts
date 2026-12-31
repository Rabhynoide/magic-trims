// Test de mutation de la lecture Oracle (#845) : on change un mot du texte d'une carte « full » (couleur, type, nombre, « you control » en
// « an opponent controls », « nontoken » retiré, « where X is … » retiré…). Si la lecture reste exactement la même et sans phrase non lue,
// c'est que le moteur ignore ce mot : la carte est annoncée gérée mais mal lue (Xenagos : « gains haste and gets +X/+X » lu sans le +X/+X).
// Signale aussi les faux sous-types : un mot lu comme un type de créature qui n'existe pas dans les règles (205.3).
// Usage : npx tsx scripts/aller-retour/mutations.mts [rapport.json]   (toutes les cartes Commander « full », un processus par cœur)
//   PRECONS=1 : seulement les cartes des préconstruits (oracle du dépôt, sans bulk : c'est ce que fait la CI).
//   REFERENCE=<fichier> : échoue si une alerte n'y est pas déjà (« carte | mutation | ligne ») ; MAJ=1 : réécrit ce fichier.
import { fork } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mutations } from "./mutations-liste.mts";

const root = process.env.ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../..");
interface Face { name: string; typeLine: string; oracleText: string }
interface Carte { name: string; typeLine: string; oracleText: string; faces?: Face[] }
export interface Alerte { carte: string; mutation: string; ligne: string; precon?: boolean }

function precons(): Record<string, { t: string; o: string; f?: { n: string; t: string; o: string }[] }> {
  return JSON.parse(readFileSync(root + "/packages/app/src/renderer/src/data/precon-oracle.json", "utf8")).cards;
}

async function cartes(): Promise<Carte[]> {
  if (process.env.PRECONS === "1") {
    return Object.entries(precons()).map(([name, c]) => ({ name, typeLine: c.t, oracleText: c.o ?? c.f?.map((x) => x.o).join("\n//\n") ?? "", ...(c.f && c.f.length > 1 ? { faces: c.f.map((x) => ({ name: x.n, typeLine: x.t, oracleText: x.o })) } : {}) }));
  }
  const { oracleCards } = await import("../photo-moteur/oracle-cache.mts");
  const out: Carte[] = [];
  for (const l of readFileSync(await oracleCards(), "utf8").split("\n")) {
    if (!l) continue;
    const r = JSON.parse(l);
    if (r.legalities?.commander !== "legal" || ["token", "art_series", "emblem"].includes(r.layout)) continue;
    const faces: Face[] | undefined = r.card_faces?.length > 1 ? r.card_faces.map((f: any) => ({ name: f.name, typeLine: f.type_line ?? r.type_line, oracleText: f.oracle_text ?? "" })) : undefined;
    out.push({ name: r.name, typeLine: r.type_line ?? faces?.[0]!.typeLine ?? "", oracleText: r.oracle_text ?? faces?.map((f) => f.oracleText).join("\n//\n") ?? "", ...(faces ? { faces } : {}) });
  }
  return out;
}

/** L'empreinte d'une lecture, sans les champs qui recopient le texte ou servent à l'affichage. */
export function empreinte(p: unknown): string {
  return JSON.stringify(p, function (this: any, k, v) {
    if (k === "costText" || k === "label" || k === "condNote") return undefined;
    if (k === "text" && (this.condition || this.effects || this.cost)) return undefined;
    return v;
  });
}

/** Les sous-types officiels (205.3g à 205.3s) et ceux des cartes lues (une extension plus récente que `docs/cr/`), au singulier, plus les mots que le moteur emploie dans un filtre de sous-type. */
function sousTypesConnus(lues: Carte[]): Set<string> {
  const mots = new Set(["creature", "artifact", "enchantment", "land", "permanent", "planeswalker", "instant", "sorcery", "instant or sorcery", "historic", "legendary", "outlaw", "chosen", "basiclandtypes", "lord", "scion", "spawn"]);
  for (const [, liste] of readFileSync(root + "/docs/cr/205.md", "utf8").matchAll(/ types are (.+?)\.(?:\n|$| [A-Z])/g)) for (const mot of liste!.replace(/\([^)]*\)/g, "").replaceAll("’", "'").split(/, and |, | and /)) mots.add(mot.trim().toLowerCase());
  for (const c of lues) for (const f of c.faces ?? [c]) for (const mot of (f.typeLine.split("—")[1] ?? "").trim().split(/\s+/)) mots.add(mot.toLowerCase());
  return mots;
}

/** Les faux sous-types d'une lecture : « Then creatures you control » lu comme le type de créature « Then », « Oxen » resté au pluriel. */
function fauxSousTypes(p: unknown, connus: Set<string>, out = new Set<string>()): Set<string> {
  if (p && typeof p === "object") for (const [k, v] of Object.entries(p)) {
    if (/subtypes?$/i.test(k)) for (const mot of [v].flat()) if (typeof mot === "string" && !connus.has(mot.toLowerCase()) && !mot.toLowerCase().split(" ").every((m) => connus.has(m))) out.add(mot);
    fauxSousTypes(v, connus, out);
  }
  return out;
}

async function tranche(i: number, n: number): Promise<Alerte[]> {
  const { cardSupport, parseSpellEffects } = await import(root + "/packages/core/src/effects.ts");
  const { parsePermanentAbilities } = await import(root + "/packages/core/src/triggers.ts");
  const { joinModes } = await import(root + "/packages/core/src/text.ts");
  const connus = precons();
  const toutes = await cartes();
  const sousTypes = sousTypesConnus(toutes);
  const out: Alerte[] = [];
  const vues = new Map<string, string[]>();
  let rang = 0;
  for (const c of toutes) {
    if (rang++ % n !== i) continue;
    try { if (cardSupport(c as any).level !== "full") continue; } catch { continue; }
    for (const f of c.faces ?? [c]) {
      const sort = /\b(Instant|Sorcery)\b/.test(f.typeLine);
      const lignes: string[] = sort ? [f.oracleText] : joinModes(f.oracleText).split("\n");
      for (const brute of lignes) {
        const ligne = brute.replace(/ ?\([^)]*\)/g, "").trim();
        if (!ligne) continue;
        const lire = (t: string) => (sort ? parseSpellEffects(t, f.name, { alternative: true }) : parsePermanentAbilities(t, f.name, f.typeLine));
        const court = f.name.split(",")[0]!;
        const cle = sort + "|" + ligne.split(f.name).join("~").split(court).join("~");
        let mauvaises = vues.get(cle);
        if (!mauvaises) {
          mauvaises = [];
          const p = lire(ligne);
          // Lignes lues ailleurs (mots-clés, mana, coûts) : rien à comparer ici.
          const vide = sort ? !p.effects.length && !p.modes : !p.triggers.length && !p.activated.length && !p.statics.length;
          if (!vide) {
            const e = empreinte(p);
            for (const mot of fauxSousTypes(p, sousTypes)) mauvaises.push(`faux sous-type : ${mot}`);
            // Lignes d'un sort lues ailleurs (rétrospective, coût réduit, recyclage…) : sans elles, la lecture ne change pas ; rien à y comparer.
            const lignesSort = ligne.split("\n");
            const gardees = sort && lignesSort.length > 1 ? lignesSort.filter((_, k) => empreinte(lire(lignesSort.filter((_, j) => j !== k).join("\n"))) !== e).join("\n") : ligne;
            if (empreinte(lire(gardees)) !== e) continue;
            for (const [nom, texte] of mutations(gardees, f.name)) {
              let q; try { q = lire(texte); } catch { continue; }
              if (empreinte(q) === e) mauvaises.push(nom);
            }
          }
          vues.set(cle, mauvaises);
        }
        for (const m of mauvaises) out.push({ carte: c.name, mutation: m, ligne, ...(connus[c.name] || connus[c.name.split(" // ")[0]!] ? { precon: true } : {}) });
      }
    }
  }
  return out;
}

if (process.env.TRANCHE) {
  const [i, n] = process.env.TRANCHE.split("/").map(Number) as [number, number];
  const alertes = await tranche(i, n);
  process.send!(alertes, () => process.exit(0));
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = Math.max(1, availableParallelism());
  if (process.env.PRECONS !== "1") await (await import("../photo-moteur/oracle-cache.mts")).oracleCards(); // téléchargé une seule fois
  const morceaux = await Promise.all(Array.from({ length: n }, (_, i) => new Promise<Alerte[]>((ok, ko) => {
    const p = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, TRANCHE: `${i}/${n}` }, execArgv: process.execArgv });
    let recu: Alerte[] | null = null;
    p.on("message", (m) => { recu = m as Alerte[]; });
    p.on("exit", (code) => (recu ? ok(recu) : ko(new Error(`tranche ${i} arrêtée (code ${code})`))));
  })));
  const alertes = morceaux.flat().sort((a, b) => a.carte.localeCompare(b.carte, "en") || a.ligne.localeCompare(b.ligne, "en") || a.mutation.localeCompare(b.mutation, "en"));
  const parGenre: Record<string, number> = {};
  for (const a of alertes) { const g = a.mutation.split(" : ")[0]!; parGenre[g] = (parGenre[g] ?? 0) + 1; }
  console.log(`${alertes.length} alertes sur ${new Set(alertes.map((a) => a.carte)).size} cartes`, parGenre);
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(alertes, null, 1));
  const ref = process.env.REFERENCE;
  if (ref) {
    const cle = (a: Alerte) => `${a.carte} | ${a.mutation} | ${a.ligne.replace(/\n/g, " ⏎ ")}`;
    const lignes = [...new Set(alertes.map(cle))];
    if (process.env.MAJ === "1") writeFileSync(ref, lignes.join("\n") + "\n");
    else {
      const connues = new Set(readFileSync(ref, "utf8").split("\n").filter(Boolean));
      const nouvelles = lignes.filter((l) => !connues.has(l));
      const reglees = [...connues].filter((l) => !lignes.includes(l));
      if (reglees.length) console.log(`${reglees.length} alertes de la référence ont disparu : la réécrire avec MAJ=1.`);
      if (nouvelles.length) { console.error(`${nouvelles.length} mots ignorés en plus :\n${nouvelles.join("\n")}`); process.exit(1); }
    }
  }
}
