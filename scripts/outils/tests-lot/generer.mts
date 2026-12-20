// Génère les tests d'un lot de cartes (fichier `packages/core/test/lots/<lot>.json` + `<lot>.test.ts`) : pour chaque carte,
// support « full », lecture du moteur figée et scénario de fumée (lancée, résolue, activée, un tour de table de bots).
// Détail et usage : `scripts/outils/tests-lot/README.md`.
//
//   npx tsx scripts/outils/tests-lot/generer.mts --lot lancer-gratuit --titre "Lancer gratuitement, lot 1 (#N)"
//        (cartes = hausses vers « full » des photos de moteur-mesure : $MESURE_DIR ou <tmp>/photo-moteur/{avant,apres}.json)
//   … --cartes "Djinn of Wishes|Counterpoint"     cartes nommées (au lieu des photos)
//   … --photos avant.json apres.json              autres photos
//   … --precons                                    seulement les cartes des préconstruits de l'appli
//   … --ajouter                                    ajoute au lot existant au lieu de le remplacer
//   … --max 80                                     plafond de cartes (préconstruits d'abord)
//   npx tsx scripts/outils/tests-lot/generer.mts --maj [lot…]   régénère lecture et fumée des lots existants (tous si aucun)
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { oracleCards } from "../../photo-moteur/oracle-cache.mts";

const root = resolve(import.meta.dirname, "../../..");
const dossier = join(root, "packages/core/test/lots");
const { cardSharing } = await import(join(root, "packages/core/src/etat-copie.ts"));
cardSharing.strict = true; // comme la suite de tests (partage-cartes.setup.ts)
const { cardSupport } = await import(join(root, "packages/core/src/effects.ts"));
const { toCardData } = await import(join(root, "packages/core/src/deck/scryfall.ts"));
const { ENGINE_VERSION } = await import(join(root, "packages/core/src/engine-version.ts"));
const { lectureDe, scenarioFumee } = await import(join(dossier, "scenario.ts"));
type CardData = { name: string; typeLine: string; oracleText: string; image?: unknown; id: string; oracleId: string };
type CarteDuLot = { carte: CardData; lecture: unknown; fumee: { lancee: boolean; activee: boolean } };
type FichierLot = { lot: string; titre: string; moteur: number; cartes: CarteDuLot[] };

// ---- arguments
const args = process.argv.slice(2);
const opt = (nom: string) => {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (nom: string) => args.includes(nom);
const libres = args.filter((a, i) => !a.startsWith("--") && !["--lot", "--titre", "--cartes", "--photos", "--max", "--oracle"].includes(args[i - 1] ?? "") && args[i - 2] !== "--photos");

const precons = Object.keys((JSON.parse(readFileSync(join(root, "packages/app/src/renderer/src/data/precon-oracle.json"), "utf8")) as { cards: Record<string, unknown> }).cards);
const estPrecon = new Set(precons);
const fichierLot = (lot: string) => join(dossier, `${lot}.json`);
const slug = (s: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);

/** Lecture et fumée d'une carte ; `null` (avec la raison affichée) si elle n'est pas « full ». */
function entree(carte: CardData, erreurs: string[]): CarteDuLot | null {
  const s = cardSupport(carte);
  if (s.level !== "full" || s.unknown.length) {
    console.log(`  ✗ ${carte.name} : pas « full » (${s.level}) ${s.unknown.map((u: string) => `« ${u} »`).join(" ")}`);
    return null;
  }
  let r: { faits: CarteDuLot["fumee"]; erreurs: string[]; actions: number };
  try {
    r = scenarioFumee(carte);
  } catch (e) {
    r = { faits: { lancee: false, activee: false }, erreurs: [`exception : ${e instanceof Error ? e.message : String(e)}`], actions: 0 };
  }
  if (r.erreurs.length) erreurs.push(`${carte.name} : ${r.erreurs.join(" | ")}`);
  console.log(`  ${r.erreurs.length ? "⚠" : "✓"} ${carte.name}${r.faits.lancee ? " lancée" : " NON lancée"}${r.faits.activee ? ", activée" : ""} (${r.actions} actions)`);
  return { carte, lecture: lectureDe(carte), fumee: r.faits };
}

function ecrire(f: FichierLot): void {
  f.cartes.sort((a, b) => a.carte.name.localeCompare(b.carte.name));
  writeFileSync(fichierLot(f.lot), JSON.stringify(f, null, 1) + "\n");
  const test = join(dossier, `${f.lot}.test.ts`);
  if (!existsSync(test)) {
    writeFileSync(
      test,
      `// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « ${f.lot} » (cartes et lectures dans ${f.lot}.json).\n` +
        `import lot from "./${f.lot}.json" with { type: "json" };\n` +
        `import { testerLot, type FichierLot } from "./lot.js";\n\n` +
        `testerLot(lot as unknown as FichierLot);\n`,
    );
  }
  console.log(`→ ${fichierLot(f.lot)} (${f.cartes.length} cartes)`);
}

const erreurs: string[] = [];

if (flag("--maj")) {
  // ---- mise à jour des lots existants (données des cartes gardées telles quelles)
  const lots = libres.length ? libres : readdirSync(dossier).filter((x) => x.endsWith(".json")).map((x) => x.slice(0, -5));
  for (const lot of lots) {
    if (!existsSync(fichierLot(lot))) throw new Error(`Lot inconnu : ${lot}`);
    const f = JSON.parse(readFileSync(fichierLot(lot), "utf8")) as FichierLot;
    console.log(`Lot ${lot} : ${f.cartes.length} cartes`);
    const avant = new Map(f.cartes.map((c) => [c.carte.name, c]));
    const cartes = f.cartes.map((c) => entree(c.carte, erreurs)).filter((c): c is CarteDuLot => !!c);
    const diff = (c: CarteDuLot, k: "lecture" | "fumee") => JSON.stringify(avant.get(c.carte.name)?.[k]) !== JSON.stringify(c[k]);
    const changees = cartes.filter((c) => diff(c, "lecture") || diff(c, "fumee")).map((c) => `${c.carte.name} (${[diff(c, "lecture") && "lecture", diff(c, "fumee") && "fumée"].filter(Boolean).join(", ")})`);
    if (cartes.length < f.cartes.length) erreurs.push(`${lot} : ${f.cartes.length - cartes.length} carte(s) plus « full » retirée(s) du lot : régression à corriger`);
    console.log(`  changées : ${changees.length ? changees.join(", ") : "aucune"}`);
    ecrire({ ...f, moteur: ENGINE_VERSION, cartes });
  }
} else {
  // ---- nouveau lot
  const lot = opt("--lot");
  if (!lot || !slug(lot)) throw new Error("--lot <identifiant> attendu (minuscules, chiffres, tirets), par exemple --lot lancer-gratuit-1");
  let noms: string[];
  if (opt("--cartes")) noms = opt("--cartes")!.split("|").map((x) => x.trim()).filter(Boolean);
  else {
    const i = args.indexOf("--photos");
    const dir = process.env.MESURE_DIR ?? join(tmpdir(), "photo-moteur");
    const [pa, pb] = i >= 0 ? [args[i + 1]!, args[i + 2]!] : [join(dir, "avant.json"), join(dir, "apres.json")];
    if (!existsSync(pa) || !existsSync(pb)) throw new Error(`Photos absentes (${pa}, ${pb}) : lancer d'abord node scripts/photo-moteur/mesure.mjs, ou passer --cartes`);
    const [a, b] = [pa, pb].map((p) => JSON.parse(readFileSync(p, "utf8")) as Record<string, { l?: string; c?: boolean }>);
    noms = Object.keys(b!).filter((n) => b![n]!.c && b![n]!.l === "full" && a![n]?.l !== "full");
    console.log(`Hausses vers « full » (Commander) : ${noms.length}`);
  }
  if (flag("--precons")) noms = noms.filter((n) => estPrecon.has(n));
  noms.sort((x, y) => Number(estPrecon.has(y)) - Number(estPrecon.has(x)) || x.localeCompare(y));
  const max = Number(opt("--max") ?? 80);
  if (noms.length > max) {
    console.log(`Plafond : ${max} cartes gardées sur ${noms.length} (préconstruits d'abord ; --max pour changer)`);
    noms = noms.slice(0, max);
  }
  // Données des cartes : bulk Oracle de Scryfall (coût de mana, force, faces…).
  const voulues = new Set(noms);
  const trouvees = new Map<string, CardData>();
  for (const l of readFileSync(await oracleCards(opt("--oracle")), "utf8").split("\n")) {
    if (!l) continue;
    const r = JSON.parse(l);
    if (!voulues.has(r.name) || r.layout === "token" || r.layout === "art_series") continue;
    const c = toCardData(r) as CardData;
    delete c.image;
    trouvees.set(r.name, c);
  }
  const absentes = noms.filter((n) => !trouvees.has(n));
  if (absentes.length) throw new Error(`Cartes absentes du bulk Oracle : ${absentes.join(", ")}`);
  const ancien = flag("--ajouter") && existsSync(fichierLot(lot)) ? (JSON.parse(readFileSync(fichierLot(lot), "utf8")) as FichierLot) : null;
  const deja = new Set(ancien?.cartes.map((c) => c.carte.name));
  console.log(`Lot ${lot} : ${noms.length} cartes`);
  const cartes = [...(ancien?.cartes ?? []), ...noms.filter((n) => !deja.has(n)).map((n) => entree(trouvees.get(n)!, erreurs)).filter((c): c is CarteDuLot => !!c)];
  ecrire({ lot, titre: opt("--titre") ?? ancien?.titre ?? lot, moteur: ENGINE_VERSION, cartes });
}

if (erreurs.length) {
  console.log(`\n${erreurs.length} carte(s) en défaut dans le scénario de fumée (le test du lot échouera : corriger le moteur, ou retirer la carte du lot si elle est hors sujet) :`);
  for (const e of erreurs) console.log(`  - ${e}`);
  process.exitCode = 1;
}
