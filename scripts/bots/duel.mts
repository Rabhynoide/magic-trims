// Duel : le bot du code présent (« nouveau ») contre le bot d'une autre version du dépôt (« ancien »), pour savoir vite si un
// changement du bot le rend meilleur.
//   npx tsx scripts/bots/duel.mts --sortie E:/duel --ancien origin/main
// - Calculs fixes au lieu d'un temps de réflexion : parties plus courtes, résultat indépendant de la charge du PC.
//   --temps MS : à temps réel à la place (dépend de la machine et de sa charge : garder un cœur libre), pour juger aussi la vitesse.
//   --bot evalue (défaut : un coup d'avance, tous les coups examinés, le plus rapide) ou recherche (--manches N, défaut 2, environ 3 fois plus lent).
// - Paires : mêmes decks et mêmes tirages joués deux fois, les bots échangeant leurs places (la chance s'annule en partie).
// - Arrêt automatique quand l'écart est net (test séquentiel, 5 % de risque), sinon à --paires (défaut 1000).
// Le bot de l'ancienne version joue avec le moteur de règles présent : seul le bot diffère (bot*.ts et ia/).
//   --miroir : le même deck pour tous les joueurs d'une table (sinon le plus fort des deux decks décide souvent la paire).
// Options : --ancien REF (défaut origin/main) · --jugement NOM (note des positions du nouveau bot, `JUGEMENTS` de ia/evaluation.ts ; défaut : celle de l'appli) · --anticipation NOM (suite imaginée par le nouveau bot recherche, `ANTICIPATIONS` de ia/recherche.ts) · --joueurs 2..5 (défaut 2) · --gain 5 (points
//   de victoire en plus à détecter) · --paires N · --decks A,B / --exclure C (préconstruits à 100 % auto) · --graine S · --fils N ·
//   --delai S · --duree-partie S · --max-tours N · --max-actions N · --duree-max MINUTES · --rapport-seul
// Reprise : relancer la même commande (même --sortie).
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { ANTICIPATIONS } from "../../packages/core/src/ia/recherche.ts";
import { deckSupport, foldName, JUGEMENTS, type SimDeck } from "../../packages/core/src/index.ts";
import { allPreconSpecs, engineCommit, engineVersion, loadDecks, newSlot, root, runGame } from "./commun.mts";
import { commitDe, extraireAncien, type Reglages } from "./duel-bots.mts";
import { arret, elo, partNouveau, placesNouveau, planPaires, PAIRES_MIN, type Bilan } from "./duel-logique.mts";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const num = (name: string, dflt: number): number => { const v = opt(name); if (v === undefined) return dflt; if (!Number.isFinite(Number(v))) throw new Error(`--${name} attend un nombre.`); return Number(v); };
const liste = (name: string) => (opt(name) ?? "").split(",").map((s) => foldName(s.trim())).filter(Boolean);

const outDirOpt = opt("sortie");
if (!outDirOpt) throw new Error("--sortie DOSSIER est obligatoire (voir l'en-tête du script).");
const outDir: string = outDirOpt;
mkdirSync(outDir, { recursive: true });
const fichierJsonl = join(outDir, "duel.jsonl"), fichierConfig = join(outDir, "duel.json");

const reglages: Reglages = { bot: (opt("bot") ?? "evalue") as Reglages["bot"], manches: num("manches", 2), ...(opt("jugement") ? { jugement: opt("jugement") } : {}), ...(opt("anticipation") ? { anticipation: opt("anticipation") } : {}), ...(opt("temps") ? { temps: num("temps", 0) } : {}) };
if (reglages.jugement !== undefined && !Object.hasOwn(JUGEMENTS, reglages.jugement)) throw new Error(`--jugement attend ${Object.keys(JUGEMENTS).join(", ")}.`);
if (reglages.anticipation !== undefined && (reglages.bot !== "recherche" || !Object.hasOwn(ANTICIPATIONS, reglages.anticipation))) throw new Error(`--anticipation attend ${Object.keys(ANTICIPATIONS).join(", ")}, avec --bot recherche.`);
if (reglages.temps !== undefined && !(reglages.temps > 0)) throw new Error("--temps attend un nombre de millisecondes.");
if (!["recherche", "evalue"].includes(reglages.bot)) throw new Error("--bot attend recherche ou evalue.");
const joueurs = num("joueurs", 2), graine = num("graine", 1234), paires = num("paires", 1000), gain = num("gain", 5) / 100;
const miroir = args.includes("--miroir");
if (joueurs < 2 || joueurs > 5) throw new Error("--joueurs : de 2 à 5.");
if (!(gain > 0 && gain < 0.5)) throw new Error("--gain : entre 1 et 49 points.");
const maxTours = num("max-tours", 100), maxActions = num("max-actions", 20000);
// Délais larges : un gel dépendrait de la charge de la machine, pas le reste du duel.
const delai = num("delai", 300) * 1000, dureePartie = num("duree-partie", 3600) * 1000;

/** Empreinte du code du bot présent : un dossier de sortie ne mélange pas deux nouveaux bots. */
function empreinteBot(): string {
  const src = join(root, "packages/core/src");
  const fichiers = [...readdirSync(src).filter((f) => /^bot(-[\w-]+)?\.ts$/.test(f)), ...readdirSync(join(src, "ia")).map((f) => `ia/${f}`)].sort();
  const h = createHash("sha1");
  for (const f of fichiers) h.update(f).update(readFileSync(join(src, f), "utf8").replace(/\r/g, ""));
  return h.digest("hex").slice(0, 12);
}

// --- Decks : préconstruits à 100 % auto -------------------------------------------------------------
const filtres = liste("decks"), exclus = liste("exclure");
const contient = (nom: string, cmd: string, qs: string[]) => qs.some((q) => foldName(nom).includes(q) || foldName(cmd).includes(q));
const specs = allPreconSpecs().filter((p) => { const c = p.commanders.map((x) => x.name).join(" "); return (!filtres.length || contient(p.name, c, filtres)) && !(exclus.length && contient(p.name, c, exclus)); });
const decks: SimDeck[] = (await loadDecks(specs, true)).decks.filter((d) => { const s = deckSupport(d.deck); return s.full === s.total; }).sort((a, b) => a.name.localeCompare(b.name));
if (decks.length < (miroir ? 1 : joueurs)) throw new Error(`Il faut au moins ${joueurs} decks (${decks.length} trouvés).`);

// --- Réglages du dossier -----------------------------------------------------------------------------
interface Config { ancien: string; nouveau: string; bot: string; manches: number; jugement?: string; anticipation?: string; temps?: number; joueurs: number; miroir?: boolean; graine: number; gain: number; decks: string[]; moteur: string; commit: string; date: string }
const ancienne = existsSync(fichierConfig) ? (JSON.parse(readFileSync(fichierConfig, "utf8")) as Config) : undefined;
// À la reprise, l'ancienne version reste celle du début même si la branche (origin/main) a avancé.
const ancien = ancienne && opt("ancien") === undefined ? ancienne.ancien : commitDe(opt("ancien") ?? "origin/main");
const config: Config = { ancien, nouveau: empreinteBot(), ...reglages, joueurs, ...(miroir ? { miroir } : {}), graine, gain, decks: decks.map((d) => d.name), moteur: engineVersion(), commit: engineCommit(), date: new Date().toISOString() };
if (ancienne) {
  const cles = ["ancien", "nouveau", "bot", "manches", "jugement", "anticipation", "temps", "joueurs", "miroir", "graine", "gain", "decks", "moteur"] as const;
  const change = cles.filter((k) => JSON.stringify(ancienne[k]) !== JSON.stringify(config[k]));
  if (change.length) throw new Error(`Ce dossier contient un autre duel (diffère : ${change.join(", ")}) : utilise un autre --sortie.`);
} else writeFileSync(fichierConfig, JSON.stringify(config, null, 1));

interface Ligne { cle: string; paire: number; partie: 0 | 1; decks: string[]; vainqueurs: number[]; part: number; fin: string; tours: number; actions: number; secondes: number; trace: string; detail?: string }
const lignes = new Map<string, Ligne>();
if (existsSync(fichierJsonl)) for (const l of readFileSync(fichierJsonl, "utf8").split("\n")) { if (!l) continue; try { const e = JSON.parse(l) as Ligne; lignes.set(e.cle, e); } catch { /* ligne coupée par un arrêt */ } }

const plan = planPaires(decks.length, joueurs, paires, graine, miroir);
const scores = () => plan.map((_, k) => { const a = lignes.get(`p${k}a`), b = lignes.get(`p${k}b`); return a && b ? (a.part + b.part) / 2 : undefined; });
const courant = (): Bilan => arret(scores(), gain);

const pct = (x: number) => `${(x * 100).toFixed(1).replace(".", ",")} %`;
const VERDICT = { meilleur: "le nouveau bot est meilleur", "pas-de-gain": "pas de gain", indecis: "pas encore de conclusion" } as const;
const resume = (b: Bilan) => `${VERDICT[b.verdict]}${b.verdict === "pas-de-gain" && b.haut < 0.5 ? " (le nouveau bot est même moins bon)" : ""} : nouveau ${pct(b.score)} (intervalle à 95 % ${pct(b.bas)} à ${pct(b.haut)}, soit ${elo(b.score) >= 0 ? "+" : ""}${elo(b.score)} Elo) sur ${b.paires} paires`;

function ecrireRapport(): void {
  const b = courant(), jouees = [...lignes.values()];
  const completes = plan.map((_, k) => [lignes.get(`p${k}a`), lignes.get(`p${k}b`)]).slice(0, b.paires) as [Ligne, Ligne][];
  const identiques = completes.filter(([x, y]) => x.trace === y.trace).length;
  const problemes = jouees.filter((l) => l.fin !== "victoire" && l.fin !== "nul");
  const secondes = jouees.reduce((s, l) => s + l.secondes, 0) / Math.max(1, jouees.length);
  const md = [
    `# Duel : bot présent contre bot de ${config.ancien}`, "",
    `**Verdict : ${resume(b)}.**`, "",
    `Bot ${config.bot}${config.temps !== undefined ? `, ${config.temps} ms par décision` : config.bot === "recherche" ? `, ${config.manches} manches par décision` : ""}${config.anticipation ? `, anticipation « ${config.anticipation} » pour le nouveau` : ""}${config.jugement ? `, jugement « ${config.jugement} » pour le nouveau` : ""}, ${config.joueurs} joueurs${config.miroir ? " (même deck pour tous)" : ""}, ${config.decks.length} decks, graine ${config.graine}, moteur ${config.moteur} (${config.commit}).`,
    `Seuil du test : +${pct(config.gain)} de victoires (risque d'erreur 5 %) ; au moins ${PAIRES_MIN} paires avant de conclure. Un gain réel plus petit que ce seuil peut être jugé « pas de gain ».`, "",
    `- ${jouees.length} parties jouées, ${secondes.toFixed(1).replace(".", ",")} s de calcul par partie en moyenne.`,
    `- ${identiques} paire(s) où les deux parties se sont déroulées à l'identique (les deux bots y jouent pareil).`,
    problemes.length ? `- **${problemes.length} partie(s) sans fin normale** (comptées à égalité) :\n${problemes.slice(0, 20).map((l) => `  - ${l.cle} : ${l.fin} (${l.detail ?? ""})`).join("\n")}` : "- Aucun plantage, gel ni blocage.",
  ].join("\n");
  writeFileSync(join(outDir, "duel.md"), md);
  console.log(md);
}
if (args.includes("--rapport-seul")) { ecrireRapport(); process.exit(0); }

// --- Jeu -----------------------------------------------------------------------------------------------
const dossierAncien = extraireAncien(ancien, reglages);
const restants = plan.flatMap((p, k) => ([0, 1] as const).map((partie) => ({ cle: `p${k}${partie ? "b" : "a"}`, paire: k, partie, ...p }))).filter((j) => !lignes.has(j.cle));
const fils = Math.max(1, num("fils", availableParallelism()));
const finMs = opt("duree-max") === undefined ? Infinity : Date.now() + num("duree-max", 0) * 60_000;
console.log(`Duel : bot présent contre ${opt("ancien") ?? "origin/main"} (${ancien}), bot ${reglages.bot}${reglages.temps !== undefined ? ` à ${reglages.temps} ms par décision` : reglages.bot === "recherche" ? ` à ${reglages.manches} manches` : ""}, ${joueurs} joueurs, ${decks.length} decks, au plus ${paires} paires. Dossier : ${outDir}`);
let suivant = 0, stop = false, joueesIci = 0;
const t0 = Date.now();
process.on("SIGINT", () => { stop = true; console.log("\nArrêt demandé : les parties en cours se terminent, puis rapport."); });
const progression = setInterval(() => {
  const b = courant();
  process.stderr.write(`\r${joueesIci} parties (${(joueesIci / Math.max(1, (Date.now() - t0) / 60000)).toFixed(1)}/min), ${b.paires} paires, nouveau ${pct(b.score)}, test ${b.llr.toFixed(1)} (arrêt à ±2,9)   `);
}, 5000);
await Promise.all(Array.from({ length: fils }, async () => {
  let slot = newSlot();
  while (suivant < restants.length && !stop && Date.now() < finMs && courant().verdict === "indecis") {
    const j = restants[suivant++]!;
    const seats = j.ordre.map((i) => decks[i]!);
    const nouveau = placesNouveau(joueurs, j.partie);
    const t1 = Date.now();
    const demande = {
      decks: seats, seed: j.graine, maxActions, maxTurns: maxTours, checkInvariants: false, collectStats: false,
      duel: { ancien: dossierAncien, nouveau, ...reglages },
    };
    let sortie;
    try { sortie = await runGame(slot, demande, delai, dureePartie); }
    catch (e) { sortie = { result: { seed: j.graine, end: "plantage" as const, winners: [] as number[], turns: 0, actions: 0, refusals: [], eliminated: {}, crash: String(e) }, replay: [], frozen: true }; }
    if (sortie.frozen) { await slot.worker.terminate(); slot = newSlot(); }
    const { result, replay } = sortie;
    const e: Ligne = {
      cle: j.cle, paire: j.paire, partie: j.partie, decks: seats.map((s) => s.name), vainqueurs: result.winners,
      part: partNouveau(result.winners, nouveau), fin: result.end, tours: result.turns, actions: result.actions,
      secondes: Math.round((Date.now() - t1) / 100) / 10,
      trace: createHash("sha1").update(JSON.stringify(replay)).digest("hex").slice(0, 12),
      ...(result.crash || result.detail ? { detail: (result.crash ?? result.detail)!.split("\n")[0]!.slice(0, 200) } : {}),
    };
    lignes.set(e.cle, e);
    appendFileSync(fichierJsonl, JSON.stringify(e) + "\n");
    joueesIci++;
  }
  await slot.worker.terminate();
}));
clearInterval(progression);
process.stderr.write("\n");
ecrireRapport();
if (courant().verdict === "indecis" && courant().paires < paires) console.log("Interrompu avant de conclure : relance la même commande pour reprendre.");
process.exit(0);
