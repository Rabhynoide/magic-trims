// Benchmark de recherche de bugs : chaque deck est joué N fois contre des adversaires variés (bots contre bots, sans interface),
// avec détection des plantages, gels, blocages, parties sans fin, incohérences de l'état et effets laissés à la main.
//   npx tsx scripts/bots/benchmark.mts --sortie D:/benchmark --parties 12
//   npx tsx scripts/bots/benchmark.mts --sortie D:/benchmark --rapport-seul     (régénère le rapport sans jouer)
//   npx tsx scripts/bots/benchmark.mts --sortie D:/benchmark --refaire "Federation Fleet#3"   (rejoue un cas et affiche la fin du journal)
// Procédure complète : docs/benchmark-bots.md.
// Decks : seuls les decks à 100 % auto (deckSupport) sont joués. Par défaut tous les préconstruits (packages/app/src/renderer/src/data/precons.json) ; --decks a,b : seulement ceux dont le nom ou le
//   commandant contient a ou b ; --exclure x,y : retire ceux qui contiennent x ou y ; --lister : affiche les decks retenus et s'arrête ;
//   --listes DOSSIER : ajoute chaque fichier .txt (liste Moxfield / Archidekt) du dossier ;
//   --adversaires N : avec --decks, complète avec N autres decks 100 % auto (choisis de façon répartie et stable parmi les autres), pour tester un deck contre des adversaires sans les nommer.
// Sources : sans option, préconstruits + decks importés dans l'appli + decks partagés du groupe (tous à 100 % auto). --sources precons,importes,communaute en restreint la liste.
//   Importés et connexion au groupe : lus dans miroir-benchmark.json (écrit par l'appli dans son dossier de données ; --miroir CHEMIN pour un autre fichier) ; variables
//   MAGIC_TRIMS_CENTRAL_URL / MAGIC_TRIMS_CENTRAL_TOKEN en remplacement. Aucun secret en argument. Source indisponible : signalée, le benchmark continue.
// Options : --parties N par deck (12) · --joueurs K par partie (4) · --graine S · --fils N (un par cœur) · --delai S (60, silence avant « gel ») · --duree-partie S (300, durée maximale d'une partie avant « gel »)
//   --max-tours N (100, tours de tous les joueurs confondus) · --max-actions N (20000) · --ia test|simple|evalue|recherche (test) · --temps-ia MS · --duree-max MINUTES (n'en lance plus ensuite) · --seuil-lente S (60 : parties finies mais lentes, signalées avec leur replay)
// Reprise : relancer la même commande avec le même dossier --sortie ; les parties déjà jouées (benchmark.jsonl) sont sautées.
// Taux de victoire : à la fin d'un benchmark complet à 4 joueurs, met à jour packages/core/src/deck/mesure-benchmark.ts (liste des decks de l'appli ;
//   scripts/bots/taux-victoire.mts) : fichier à commiter ensuite. --sans-taux pour ne pas y toucher.
// Sortie (un seul dossier à zipper) : rapport.md, problemes.csv, decks.csv, cartes.csv, benchmark.jsonl (une ligne par partie), replays/ (parties fautives, rejouables avec parties.mts --rejouer).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { creatureStats, deckSupport, foldName, isCreature, playBotGame, REPLAY_FORMAT, type BotKind, type SimDeck } from "../../packages/core/src/index.ts";
import { allPreconSpecs, engineCommit, fichierResultat, engineVersion, listSpec, loadDecks, newSlot, runGame, type GameLine, type Header } from "./commun.mts";
import { construireRapport, type Enregistrement } from "./benchmark-rapport.mts";
import { readdirSync } from "node:fs";
import { majTauxVictoire } from "./taux-victoire.mts";
import { chargerSources, LIBELLE_SOURCE, lireSources, type Source } from "./sources.mts";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const num = (name: string, dflt: number): number => {
  const v = opt(name);
  if (v === undefined) return dflt;
  if (!Number.isFinite(Number(v))) throw new Error(`--${name} attend un nombre.`);
  return Number(v);
};

const outDir = opt("sortie") ?? join(tmpdir(), "magic-trims-benchmark");
mkdirSync(join(outDir, "replays"), { recursive: true });
const jsonl = fichierResultat(outDir, "jsonl");
const configFile = fichierResultat(outDir, "json");

const lireEnregistrements = (): Enregistrement[] =>
  existsSync(jsonl)
    ? readFileSync(jsonl, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as Enregistrement]; } catch { return []; } })
    : [];

function ecrireRapport(): void {
  const cfg = existsSync(configFile) ? (JSON.parse(readFileSync(configFile, "utf8")) as { moteur?: string; commit?: string }) : undefined;
  const r = construireRapport(lireEnregistrements(), cfg?.moteur ? { version: cfg.moteur, ...(cfg.commit ? { commit: cfg.commit } : {}) } : undefined);
  writeFileSync(join(outDir, "rapport.md"), r.markdown);
  writeFileSync(join(outDir, "problemes.csv"), r.problemesCsv);
  writeFileSync(join(outDir, "decks.csv"), r.decksCsv);
  writeFileSync(join(outDir, "cartes.csv"), r.cartesCsv);
  console.log(r.resume);
  console.log(`Rapport : ${join(outDir, "rapport.md")}`);
}
if (args.includes("--rapport-seul")) {
  ecrireRapport();
  process.exit(0);
}

// --- Decks -------------------------------------------------------------------------------------------
// Sources : preconstruits (tous), importes (decks de l'appli, via miroir-benchmark.json), communaute (decks partagés du groupe, serveur central).
// Sans --sources : les trois. --listes DOSSIER ajoute des listes .txt (comptées dans « importes »).
const sources = lireSources(opt("sources"));
const filtres = (opt("decks") ?? "").split(",").map((s) => foldName(s.trim())).filter(Boolean);
const exclus = (opt("exclure") ?? "").split(",").map((s) => foldName(s.trim())).filter(Boolean);
const contient = (nom: string, commandants: string, qs: string[]) => qs.some((q) => foldName(nom).includes(q) || foldName(commandants).includes(q));
const adversaires = num("adversaires", 0);
const cible = (nom: string, commandants: string) => (!filtres.length || contient(nom, commandants, filtres)) && !(exclus.length && contient(nom, commandants, exclus));
// --adversaires : tous les decks sont chargés, le tri entre cibles et adversaires se fait après le contrôle « 100 % auto ».
const retenu = (nom: string, commandants: string) => adversaires > 0 || cible(nom, commandants);
let specs = sources.includes("precons") ? allPreconSpecs() : [];
const dossierListes = opt("listes");
const listes: string[] = dossierListes ? readdirSync(dossierListes).filter((f) => /\.txt$/i.test(f)).sort().map((f) => join(dossierListes, f)) : [];
specs = specs.filter((p) => retenu(p.name, p.commanders.map((c) => c.name).join(" ")));
const nomsPrecons = new Set(specs.map((p) => p.name));
const specsListes = listes.map((f) => listSpec(f)).filter((p) => retenu(p.name, p.commanders.map((c) => c.name).join(" ")));
specs.push(...specsListes);
specs.sort((a, b) => a.name.localeCompare(b.name));
const charges = await loadDecks(specs, true);
const ignores = charges.ignores;
const externes = await chargerSources(sources, { precons: new Set([...nomsPrecons, ...specsListes.map((p) => p.name)]), dejaRetenus: charges.decks.map((d) => d.deck), ...(opt("miroir") ? { miroir: opt("miroir")! } : {}) });
for (const n of externes.notes) console.log(n);
const sourceDe = new Map<string, Source>();
for (const d of charges.decks) sourceDe.set(d.name, nomsPrecons.has(d.name) ? "precons" : "importes");
const supplementaires = externes.decks.filter((d) => retenu(d.name, d.deck.commanders.map((c) => c.name).join(" ")));
for (const d of supplementaires) sourceDe.set(d.name, d.source);
// Règle du user : seuls les decks entièrement gérés par le moteur (100 % auto) sont testés.
const ecartes: { name: string; raison: string }[] = [...ignores, ...externes.ecartes];
const decks = [...charges.decks, ...supplementaires.map(({ name, deck }) => ({ name, deck }))].filter((d) => {
  const s = deckSupport(d.deck);
  if (s.full === s.total) return true;
  const noms = [...s.manualNames, ...s.partialNames];
  ecartes.push({ name: d.name, raison: `${Math.floor((s.full / s.total) * 100)} % auto : ${noms.slice(0, 6).join(", ")}${noms.length > 6 ? `… (+${noms.length - 6})` : ""}` });
  return false;
});
decks.sort((a, b) => a.name.localeCompare(b.name));
if (adversaires > 0) {
  if (!filtres.length) throw new Error("--adversaires s'utilise avec --decks (le deck à tester).");
  const cibles = decks.filter((d) => cible(d.name, d.deck.commanders.map((c) => c.name).join(" ")));
  if (!cibles.length) throw new Error("Aucun deck 100 % auto ne correspond à --decks (voir --lister : les decks écartés sont listés en fin de sortie).");
  const autres = decks.filter((d) => !cibles.includes(d));
  // Répartis sur la liste triée par nom (stable d'une exécution à l'autre : la reprise d'un benchmark reste possible).
  const n = Math.min(adversaires, autres.length);
  const choisis = Array.from({ length: n }, (_, i) => autres[Math.floor(((i + 0.5) * autres.length) / n)]!);
  decks.splice(0, decks.length, ...cibles, ...choisis);
  decks.sort((a, b) => a.name.localeCompare(b.name));
}
if (args.includes("--lister")) {
  console.log(`${decks.length} decks retenus (100 % auto ; ${sources.map((k) => `${decks.filter((d) => sourceDe.get(d.name) === k).length} ${LIBELLE_SOURCE[k]}`).join(", ")}) :\n${decks.map((d) => `  [${LIBELLE_SOURCE[sourceDe.get(d.name) ?? "precons"]}] ${d.name} (${d.deck.commanders.map((c) => c.name).join(" + ")})`).join("\n")}`);
  console.log(`\n${ecartes.length} deck(s) écarté(s) :\n${ecartes.map((e) => `  ${e.name} — ${e.raison}`).join("\n")}`);
  process.exit(0);
}
const joueurs = num("joueurs", 4);
if (joueurs < 2 || joueurs > 5) throw new Error("--joueurs : de 2 à 5.");
if (decks.length < joueurs) throw new Error(`Il faut au moins ${joueurs} decks (${decks.length} trouvés).`);

const parties = num("parties", 12);
const ia = (opt("ia") ?? "test") as BotKind;
if (!["test", "simple", "evalue", "recherche"].includes(ia)) throw new Error("--ia attend test, simple, evalue ou recherche.");
const config = { graine: num("graine", (Math.random() * 2 ** 31) >>> 0), joueurs, parties, ia, decks: decks.map((d) => d.name), moteur: engineVersion(), commit: engineCommit(), date: new Date().toISOString() };
if (existsSync(configFile)) {
  const old = JSON.parse(readFileSync(configFile, "utf8")) as typeof config;
  if (opt("graine") !== undefined && Number(opt("graine")) !== old.graine) throw new Error(`Ce dossier contient déjà un benchmark (graine ${old.graine}). Utilise un autre dossier, ou retire --graine pour la reprendre.`);
  if (old.joueurs !== joueurs || old.ia !== ia || old.decks.join("|") !== config.decks.join("|")) throw new Error("Ce dossier contient un benchmark avec d'autres réglages (decks, joueurs ou bots) : utilise un autre dossier pour une nouveau benchmark.");
  config.graine = old.graine;
  if (old.moteur !== config.moteur) console.warn(`Attention : benchmark commencé avec la version du moteur ${old.moteur}, version actuelle ${config.moteur} : les résultats se mélangent.`);
  else if (old.commit !== config.commit) console.warn(`Note : même version du moteur (${old.moteur}) mais code différent (benchmark ${old.commit ?? "?"}, actuel ${config.commit}).`);
  config.moteur = old.moteur;
  config.commit = old.commit ?? config.commit; // le commit du début ; chaque replay garde le sien
  config.parties = Math.max(old.parties, parties);
} else writeFileSync(configFile, JSON.stringify(config, null, 1));
if (ecartes.length) console.warn(`${ecartes.length} deck(s) écarté(s) (pas à 100 % auto ou carte introuvable ; détail : --lister) : ${ecartes.map((i) => i.name).join(", ")}`);

// --- Plan des parties (déterministe : la reprise retrouve les mêmes) ------------------------------------
const mulberry = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
interface Job { cle: string; graine: number; ordre: number[]; siege: number; deck: number }
const plan: Job[] = [];
for (let k = 0; k < config.parties; k++) {
  for (let d = 0; d < decks.length; d++) {
    const rnd = mulberry(config.graine * 31 + d * 1009 + k * 7919);
    const autres = decks.map((_, i) => i).filter((i) => i !== d);
    for (let i = autres.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [autres[i], autres[j]] = [autres[j]!, autres[i]!]; }
    const siege = k % joueurs;
    const ordre = autres.slice(0, joueurs - 1);
    ordre.splice(siege, 0, d);
    plan.push({ cle: `${decks[d]!.name}#${k}`, graine: (config.graine + d * 100003 + k) >>> 0, ordre, siege, deck: d });
  }
}
const SEUIL_LENTE = num("seuil-lente", 60); // secondes : au-delà, une partie finie est signalée « lente » dans le rapport
const maxTours = num("max-tours", 100), maxActions = num("max-actions", 20000), delai = num("delai", 60) * 1000, dureePartie = num("duree-partie", 300) * 1000;
const botTimeMs = opt("temps-ia") === undefined ? undefined : num("temps-ia", 0);
const demande = (j: Job) => ({ decks: j.ordre.map((i) => decks[i]!), seed: j.graine, maxActions, maxTurns: maxTours, bots: j.ordre.map(() => ia), botTimeMs, checkInvariants: true, collectStats: true });

// --- Rejouer un cas -------------------------------------------------------------------------------------
const refaire = opt("refaire");
if (refaire) {
  const j = plan.find((p) => p.cle === refaire);
  if (!j) throw new Error(`Cas « ${refaire} » inconnu (forme : « Nom du deck#numéro »).`);
  const { result, state } = playBotGame(demande(j));
  console.log(`${j.cle} : fin ${result.end}${result.detail ? ` — ${result.detail}` : ""}${result.crash ? `\n${result.crash.slice(0, 1500)}` : ""}`);
  const refusNonAttendus = result.refusals.filter((r) => !r.waiting);
  if (refusNonAttendus.length) console.log(`Refus du bot (hors attente d'un autre joueur) : ${refusNonAttendus.length}\n${refusNonAttendus.slice(0, 5).map((r) => `  tour ${r.turn}, ${r.playerId} : ${r.action} : ${r.error}`).join("\n")}`);
  // Bilan des plateaux : pour comprendre pourquoi une partie n'a pas de vainqueur (vie, créatures et puissance, main, terrains).
  for (const id of state.turnOrder) {
    const pl = state.players[id]!;
    const cs = pl.zones.battlefield.map((c) => state.cards[c]!).filter((c) => isCreature(state, c));
    console.log(`Bilan ${pl.name}${pl.life <= 0 ? " (éliminé)" : ""} : ${pl.life} PV, ${cs.length} créatures (puissance ${cs.reduce((n, c) => n + Math.max(0, creatureStats(state, c).power), 0)}, ${cs.filter((c) => !c.tapped).length} dégagées), ${pl.zones.battlefield.length} permanents, main ${pl.zones.hand.length}, bibliothèque ${pl.zones.library.length}`);
  }
  console.log(`Fin du journal :\n${state.log.slice(-Number(opt("lignes") ?? 30)).map((e) => `  ${e.message}`).join("\n")}`);
  process.exit(0);
}

// --- Jeu ----------------------------------------------------------------------------------------------------
const faits = new Set(lireEnregistrements().map((e) => e.cle));
const restants = plan.filter((j) => !faits.has(j.cle));
console.log(`Benchmark : ${decks.length} decks × ${config.parties} parties à ${joueurs} bots (${ia}), graine ${config.graine}, version du moteur ${config.moteur} (${config.commit}). Déjà jouées : ${faits.size} ; à jouer : ${restants.length}. Dossier : ${outDir}`);
const fils = Math.max(1, Math.min(num("fils", availableParallelism()), restants.length || 1));
const finMs = opt("duree-max") === undefined ? Infinity : Date.now() + num("duree-max", 0) * 60_000;
const slug = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80);
let suivant = 0, termines = 0, replaysLimite = 0, replaysLentes = 0;
const t0 = Date.now();
let arret = false;
process.on("SIGINT", () => { arret = true; console.log("\nArrêt demandé : les parties en cours se terminent, puis rapport."); });
const progression = setInterval(() => {
  const s = (Date.now() - t0) / 1000;
  const reste = termines ? Math.round((s / termines) * (restants.length - termines) / 60) : "?";
  process.stderr.write(`\r${termines}/${restants.length} parties (${Math.round(termines / Math.max(s, 1) * 60)}/min, ~${reste} min restantes)   `);
}, 5000);

await Promise.all(Array.from({ length: fils }, async () => {
  let slot = newSlot();
  while (suivant < restants.length && !arret && Date.now() < finMs) {
    const j = restants[suivant++]!;
    const t1 = Date.now();
    let sortie;
    try {
      sortie = await runGame(slot, demande(j), delai, dureePartie);
    } catch (e) {
      // Erreur dans le thread lui-même (hors partie) : noté comme plantage, thread remplacé.
      sortie = { result: { seed: j.graine, end: "plantage" as const, winners: [], turns: 0, actions: 0, refusals: [], eliminated: {}, crash: `Thread : ${e instanceof Error ? (e.stack ?? e.message) : String(e)}` }, replay: [], frozen: true };
    }
    if (sortie.frozen) slot = newSlot();
    const { result, replay } = sortie;
    let fichier: string | undefined;
    const secondes = Math.round((Date.now() - t1) / 100) / 10;
    // Une partie gelée n'a pas d'actions enregistrées : on garde ses decks, sa graine et ses réglages (« cas »), de quoi la rejouer
    // même sans les decks de l'appli ou du groupe (parties.mts --rejouer). Une partie lente (SEUIL_LENTE) mais finie garde ses actions.
    const lente = result.end !== "gel" && secondes >= SEUIL_LENTE && replaysLentes < 20;
    const fautive = ["plantage", "blocage", "incoherence", "gel"].includes(result.end) || (result.end === "limite" && replaysLimite < 100) || lente;
    if (fautive && (replay.length || result.end === "gel")) {
      if (result.end === "limite") replaysLimite++;
      else if (lente && !["plantage", "blocage", "incoherence"].includes(result.end)) replaysLentes++;
      fichier = `replays/${slug(j.cle)}-${result.end === "victoire" || result.end === "nul" ? "lente" : result.end}.jsonl.gz`;
      const header: Header = { type: "entete", format: REPLAY_FORMAT, moteur: config.moteur, commit: engineCommit(), date: new Date().toISOString(), decks: j.ordre.map((i) => decks[i]!) as SimDeck[] };
      const ligne: GameLine = { type: "partie", seed: j.graine, ordre: j.ordre.map((_, i) => i), resultat: result, actions: replay.map((a) => [a.actorId, a.action]), ...(result.end === "gel" ? { cas: { ia, maxTours, maxActions } } : {}) };
      writeFileSync(join(outDir, fichier), gzipSync(`${JSON.stringify(header)}\n${JSON.stringify(ligne)}\n`));
    }
    const refus: Record<string, number> = {};
    for (const r of result.refusals) if (!r.waiting) { const k = `${r.action} : ${r.error}`.slice(0, 240); refus[k] = (refus[k] ?? 0) + 1; }
    const e: Enregistrement = {
      cle: j.cle, deck: decks[j.deck]!.name, siege: j.siege + 1, adversaires: j.ordre.filter((_, i) => i !== j.siege).map((i) => decks[i]!.name),
      graine: j.graine, fin: result.end, vainqueurs: result.winners.map((w) => decks[j.ordre[w]!]!.name), tours: result.turns, actions: result.actions,
      detail: result.detail, crash: result.crash?.slice(0, 2500), incoherences: result.violations, refus,
      manuel: result.stats?.manual ?? {}, vues: result.stats?.seen ?? [], jouees: result.stats?.played ?? [], replay: fichier, secondes,
    };
    appendFileSync(jsonl, JSON.stringify(e) + "\n");
    termines++;
  }
  await slot.worker.terminate();
}));
clearInterval(progression);
process.stderr.write("\n");
const incomplet = termines < restants.length;
ecrireRapport();
if (!incomplet && !args.includes("--sans-taux")) console.log(majTauxVictoire(outDir));
if (incomplet) console.log(`Benchmark interrompu : ${restants.length - termines} parties restantes. Relance la même commande pour reprendre.`);
process.exit(0);
