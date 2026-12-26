// Classement de la force : des préconstruits (mode « decks ») et des niveaux de bot (mode « niveaux »), pour le mode Campagne.
//   npx tsx scripts/bots/classement.mts decks   --sortie E:/classement-decks   --rondes 40
//   npx tsx scripts/bots/classement.mts niveaux --sortie E:/classement-niveaux --parties 200
// Mode « decks » : tous les préconstruits à 100 % auto (--decks / --exclure comme benchmark.mts) jouent des tables de 4 (--joueurs) tirées au sort ;
//   à chaque ronde chaque deck joue une fois. Sortie : taux de victoire par deck avec son intervalle à 95 % (25 % = à égalité à 4), puis une proposition
//   de 5 à 10 decks de départ de niveau proche et de couleurs variées. Bot : --ia simple (défaut), evalue ou recherche (plus fort, bien plus lent).
// Mode « niveaux » : à decks égaux (les quatre joueurs jouent le même deck, tiré au hasard parmi --decks ou tous), les quatre niveaux du bot (facile, moyen,
//   difficile, expert : packages/core/src/ia/niveaux.ts) jouent entre eux, places tirées au sort. Sortie : Elo de départ (facile = 1000) avec son intervalle à 95 %.
//   --echelle-temps 0.5 divise par deux le temps de réflexion des niveaux (parties plus rapides, mais ce ne sont plus les niveaux de l'appli).
// Reprise : relancer la même commande avec le même dossier --sortie (les parties jouées sont sautées ; --rondes / --parties plus grand ajoute des parties).
// Autres options : --joueurs K · --graine S · --fils N · --delai S · --duree-partie S · --max-tours N · --max-actions N · --duree-max MINUTES · --rapport-seul · --lister
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { BOT_LEVELS, deckSupport, foldName, type BotKind, type BotLevel, type SimDeck } from "../../packages/core/src/index.ts";
import { allPreconSpecs, engineCommit, engineVersion, loadDecks, newSlot, runGame } from "./commun.mts";
import { eloAvecMarge, forceDecks, mulberry, planDecks, proposerDepart, wilson, type ResultatDecks, type ResultatNiveaux } from "./classement-logique.mts";

const args = process.argv.slice(2);
const mode = args[0];
if (mode !== "decks" && mode !== "niveaux") { console.error("Usage : classement.mts decks|niveaux --sortie DOSSIER [--rondes N | --parties N] (voir l'en-tête du script)"); process.exit(1); }
const opt = (name: string): string | undefined => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const num = (name: string, dflt: number): number => { const v = opt(name); if (v === undefined) return dflt; if (!Number.isFinite(Number(v))) throw new Error(`--${name} attend un nombre.`); return Number(v); };
const liste = (name: string) => (opt(name) ?? "").split(",").map((s) => foldName(s.trim())).filter(Boolean);

const outDirOpt = opt("sortie");
if (!outDirOpt) throw new Error("--sortie DOSSIER est obligatoire.");
const outDir: string = outDirOpt;
mkdirSync(outDir, { recursive: true });
const fichierJsonl = join(outDir, `classement-${mode}.jsonl`), fichierConfig = join(outDir, `classement-${mode}.json`);
const lireJsonl = <T,>(): (T & { cle: string })[] => existsSync(fichierJsonl) ? readFileSync(fichierJsonl, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) : [];

// --- Decks : préconstruits à 100 % auto ---------------------------------------------------------------------
const filtres = liste("decks"), exclus = liste("exclure");
const contient = (nom: string, cmd: string, qs: string[]) => qs.some((q) => foldName(nom).includes(q) || foldName(cmd).includes(q));
const specs = allPreconSpecs().filter((p) => { const c = p.commanders.map((x) => x.name).join(" "); return (!filtres.length || contient(p.name, c, filtres)) && !(exclus.length && contient(p.name, c, exclus)); }).sort((a, b) => a.name.localeCompare(b.name));
const charges = await loadDecks(specs, true);
const ecartes = [...charges.ignores];
const decks: SimDeck[] = charges.decks.filter((d) => { const s = deckSupport(d.deck); if (s.full === s.total) return true; ecartes.push({ name: d.name, raison: `${Math.floor((s.full / s.total) * 100)} % auto` }); return false; }).sort((a, b) => a.name.localeCompare(b.name));
const identite = (d: SimDeck): string[] => ["W", "U", "B", "R", "G"].filter((c) => d.deck.commanders.some((k) => k.colorIdentity.includes(c)));
if (args.includes("--lister")) {
  console.log(`${decks.length} decks à 100 % auto :\n${decks.map((d) => `  ${d.name} (${d.deck.commanders.map((c) => c.name).join(" + ")}) [${identite(d).join("") || "incolore"}]`).join("\n")}\n${ecartes.length} écarté(s).`);
  process.exit(0);
}

const joueurs = num("joueurs", 4);
if (joueurs < 2 || joueurs > 5) throw new Error("--joueurs : de 2 à 5.");
const graine = num("graine", 1234);
const maxTours = num("max-tours", 100), maxActions = num("max-actions", 20000), delai = num("delai", 60) * 1000;
const niveaux = ["facile", "moyen", "difficile", "expert"] as BotLevel[];
const echelle = num("echelle-temps", 1);
const ia = (opt("ia") ?? "simple") as BotKind;
if (!["simple", "evalue", "recherche", "test"].includes(ia)) throw new Error("--ia attend simple, evalue, recherche ou test.");
const dureePartie = num("duree-partie", mode === "niveaux" ? 1800 : 300) * 1000;
if (mode === "decks" && decks.length < joueurs) throw new Error(`Il faut au moins ${joueurs} decks (${decks.length} trouvés).`);
if (mode === "niveaux" && !decks.length) throw new Error("Aucun deck 100 % auto.");

// --- Plan (déterministe : la reprise retrouve les mêmes parties) -------------------------------------------------
interface Job { cle: string; graine: number; seats: SimDeck[]; niveaux?: BotLevel[] }
const nbDemande = mode === "decks" ? num("rondes", 20) : num("parties", 100);
const job = (cle: string, g: number, seats: SimDeck[], lv?: BotLevel[]): Job => ({ cle, graine: g >>> 0, seats, ...(lv ? { niveaux: lv } : {}) });
const plan: Job[] = [];
if (mode === "decks") {
  for (const p of planDecks(decks.length, joueurs, nbDemande, graine)) plan.push(job(p.cle, graine * 7 + plan.length * 13 + 1, p.ordre.map((i) => decks[i]!)));
} else {
  if (joueurs > niveaux.length) throw new Error("--joueurs ne peut pas dépasser le nombre de niveaux (4).");
  for (let k = 0; k < nbDemande; k++) {
    const rnd = mulberry(graine * 31 + k * 104729);
    const deck = decks[Math.floor(rnd() * decks.length)]!;
    const lv = [...niveaux].slice(0, joueurs);
    for (let i = lv.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [lv[i], lv[j]] = [lv[j]!, lv[i]!]; }
    plan.push(job(`n${k}`, graine * 7 + k * 13 + 1, lv.map((l) => ({ name: `${deck.name} (${l})`, deck: deck.deck })), lv));
  }
}
const config = { mode, graine, joueurs, ia, echelle, moteur: engineVersion(), commit: engineCommit(), decks: decks.map((d) => d.name), date: new Date().toISOString() };
if (existsSync(fichierConfig)) {
  const old = JSON.parse(readFileSync(fichierConfig, "utf8")) as typeof config;
  if (old.graine !== graine || old.joueurs !== joueurs || old.ia !== ia || old.echelle !== echelle || old.decks.join("|") !== config.decks.join("|")) throw new Error("Ce dossier contient un classement avec d'autres réglages (graine, decks, joueurs, bot, échelle de temps) : utilise un autre dossier.");
  if (old.moteur !== config.moteur) console.warn(`Attention : classement commencé avec la version du moteur ${old.moteur}, version actuelle ${config.moteur} : les résultats se mélangent.`);
} else writeFileSync(fichierConfig, JSON.stringify(config, null, 1));

// --- Rapport ----------------------------------------------------------------------------------------------------------
const pct = (x: number) => `${(x * 100).toFixed(1).replace(".", ",")} %`;
function ecrireRapport(): void {
  const cfg = JSON.parse(readFileSync(fichierConfig, "utf8")) as typeof config;
  const rs = lireJsonl<ResultatDecks & ResultatNiveaux & { secondes: number; tours: number }>();
  const sans = rs.filter((r) => !r.vainqueurs.length).length;
  const note = [
    `Version du moteur ${cfg.moteur} (${cfg.commit}), graine ${cfg.graine}, ${cfg.joueurs} joueurs. ${rs.length} parties jouées, dont ${sans} sans vainqueur (limite de tours, blocage ou plantage).`,
    "",
    "> **Limite connue : le bot sous-évalue les decks de contrôle et de combo.** Il joue vite des créatures et attaque ; il ne garde pas de sorts éphémères pour le bon moment, ne fait pas durer une partie et ne sait pas assembler un combo. Un deck lent, de réponses ou de combos paraîtra donc plus faible qu'il ne l'est entre humains. Ce classement mesure la force **face à ce bot**, pas la force réelle du deck : à corriger au fil de l'amélioration du bot.",
    "",
  ];
  if (mode === "decks") {
    const forces = forceDecks(rs, cfg.decks);
    const cand = forces.map((f) => ({ ...f, identite: identite(decks.find((d) => d.name === f.deck)!) }));
    const { choisis, mediane } = proposerDepart(cand);
    const ligne = (f: (typeof forces)[number]) => `| ${f.deck} | ${identite(decks.find((d) => d.name === f.deck)!).join("") || "—"} | ${f.parties} | ${f.victoires} | ${pct(f.taux)} | ${pct(f.bas)} à ${pct(f.haut)} |`;
    const md = [`# Classement des préconstruits (bot ${cfg.ia})`, "", ...note,
      `À égalité, un deck gagne ${pct(1 / cfg.joueurs)} des parties. Médiane mesurée : ${pct(mediane)}.`, "",
      "| Deck | Couleurs | Parties | Victoires | Taux | Intervalle à 95 % |", "|---|---|---|---|---|---|", ...forces.map(ligne), "",
      "## Decks de départ proposés (niveau proche de la médiane, couleurs variées)", "",
      "| Deck | Couleurs | Parties | Victoires | Taux | Intervalle à 95 % |", "|---|---|---|---|---|---|", ...choisis.map(ligne), "",
      `Précision : ${(forces.reduce((n, f) => n + f.parties, 0) / Math.max(1, forces.length)).toFixed(0)} parties par deck en moyenne, soit environ ± ${pct(forces.reduce((n, f) => n + (f.haut - f.bas) / 2, 0) / Math.max(1, forces.length))} sur chaque taux (il en faut plusieurs centaines par deck pour départager deux decks à quelques points d'écart).`, "",
      choisis.length < 5 ? "Moins de 5 decks de niveau proche : jouer plus de rondes avant de conclure." : "Ces decks sont à 6 points au plus de la médiane et leur intervalle recouvre celui du deck médian : le bot ne sait pas les départager à ce nombre de parties." ].join("\n");
    writeFileSync(join(outDir, "classement-decks.md"), md);
    writeFileSync(join(outDir, "classement-decks.csv"), "\uFEFF" + ["deck;couleurs;parties;victoires;sans vainqueur;taux %;bas %;haut %;départ", ...forces.map((f) => `"${f.deck}";${identite(decks.find((d) => d.name === f.deck)!).join("")};${f.parties};${f.victoires};${f.sansVainqueur};${(f.taux * 100).toFixed(1).replace(".", ",")};${(f.bas * 100).toFixed(1).replace(".", ",")};${(f.haut * 100).toFixed(1).replace(".", ",")};${choisis.some((c) => c.deck === f.deck) ? "oui" : ""}`)].join("\n"));
    console.log(md.split("\n").slice(0, 8).join("\n") + `\n… rapport : ${join(outDir, "classement-decks.md")}`);
  } else {
    const elo = eloAvecMarge(rs, niveaux.slice(0, cfg.joueurs), "facile");
    const gains = niveaux.slice(0, cfg.joueurs).map((n) => { const w = rs.filter((r) => r.vainqueurs.includes(n)).length; return { n, w, ...wilson(w, rs.length) }; });
    const md = [`# Elo de départ des niveaux du bot`, "", ...note, `À égalité (decks identiques), un niveau gagne ${pct(1 / cfg.joueurs)} des parties. Temps de réflexion : ${Object.entries(BOT_LEVELS).map(([k, v]) => `${k} ${v.timeMs * cfg.echelle} ms`).join(", ")}.`, "",
      "| Niveau | Bot | Victoires | Taux | Intervalle taux 95 % | Elo | Elo 95 % |", "|---|---|---|---|---|---|---|",
      ...gains.map((g) => `| ${g.n} | ${BOT_LEVELS[g.n as BotLevel].kind} | ${g.w}/${rs.length} | ${pct(g.w / Math.max(1, rs.length))} | ${pct(g.bas)} à ${pct(g.haut)} | ${elo[g.n]!.elo} | ${elo[g.n]!.bas} à ${elo[g.n]!.haut} |`), "",
      "Elo : maximum de vraisemblance (Bradley-Terry), le vainqueur « battant » chacun des autres joueurs de la table ; facile = 1000 ; les parties sans vainqueur sont ignorées." ].join("\n");
    writeFileSync(join(outDir, "classement-niveaux.md"), md);
    console.log(md);
  }
}
if (args.includes("--rapport-seul")) { ecrireRapport(); process.exit(0); }

// --- Jeu ------------------------------------------------------------------------------------------------------------------
const faits = new Set(lireJsonl().map((e) => e.cle));
const restants = plan.filter((j) => !faits.has(j.cle));
console.log(`Classement « ${mode} » : ${plan.length} parties prévues (${decks.length} decks, ${joueurs} joueurs, ${mode === "decks" ? `bot ${ia}` : `niveaux ${niveaux.slice(0, joueurs).join("/")}`}), déjà jouées ${faits.size}, à jouer ${restants.length}. Moteur ${config.moteur}. Dossier : ${outDir}`);
const fils = Math.max(1, Math.min(num("fils", availableParallelism()), restants.length || 1));
const finMs = opt("duree-max") === undefined ? Infinity : Date.now() + num("duree-max", 0) * 60_000;
let suivant = 0, termines = 0, arret = false;
const t0 = Date.now();
process.on("SIGINT", () => { arret = true; console.log("\nArrêt demandé : les parties en cours se terminent, puis rapport."); });
const progression = setInterval(() => {
  const s = (Date.now() - t0) / 1000;
  process.stderr.write(`\r${termines}/${restants.length} parties (${(termines / Math.max(s, 1) * 60).toFixed(1)}/min, ~${termines ? Math.round((s / termines) * (restants.length - termines) / 60) : "?"} min restantes)   `);
}, 5000);
await Promise.all(Array.from({ length: fils }, async () => {
  let slot = newSlot();
  while (suivant < restants.length && !arret && Date.now() < finMs) {
    const j = restants[suivant++]!;
    const t1 = Date.now();
    const lv = j.niveaux;
    const demande = {
      decks: j.seats, seed: j.graine, maxActions, maxTurns: maxTours,
      bots: j.seats.map((_, i) => (lv ? BOT_LEVELS[lv[i]!].kind : ia) as BotKind),
      ...(lv ? { botTimesMs: lv.map((l) => BOT_LEVELS[l].timeMs * echelle || undefined) } : {}),
      checkInvariants: false, collectStats: false,
    };
    let sortie;
    try { sortie = await runGame(slot, demande, delai, dureePartie); }
    catch (e) { sortie = { result: { seed: j.graine, end: "plantage" as const, winners: [] as number[], turns: 0, actions: 0, refusals: [], eliminated: {}, crash: String(e) }, replay: [], frozen: true }; }
    if (sortie.frozen) slot = newSlot();
    const { result } = sortie;
    const noms = lv ? lv.map(String) : j.seats.map((s) => s.name);
    const e = { cle: j.cle, ...(lv ? { niveaux: noms } : { decks: noms }), vainqueurs: result.winners.map((w) => noms[w]!), fin: result.end, tours: result.turns, secondes: Math.round((Date.now() - t1) / 100) / 10 };
    appendFileSync(fichierJsonl, JSON.stringify(e) + "\n");
    termines++;
  }
  await slot.worker.terminate();
}));
clearInterval(progression);
process.stderr.write("\n");
ecrireRapport();
if (termines < restants.length) console.log(`Interrompu : ${restants.length - termines} parties restantes. Relance la même commande pour reprendre.`);
process.exit(0);
