// Les deux bots d'un duel (scripts/bots/duel.mts) : le nouveau (code présent) et l'ancien (code du bot à une autre version du
// dépôt, recopié dans packages/core/.duel/), tous deux sur le moteur de règles présent et à nombre de calculs fixe.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chooseEvaluatedAction } from "../../packages/core/src/ia/bot-evalue.ts";
import { ANTICIPATIONS, chooseSearchAction } from "../../packages/core/src/ia/recherche.ts";
import { JUGEMENTS, type EvalWeights } from "../../packages/core/src/ia/evaluation.ts";
import type { GameAction } from "../../packages/core/src/actions.ts";
import type { GameState, PlayerId } from "../../packages/core/src/types.ts";

const racine = resolve(import.meta.dirname, "../..");
const git = (...args: string[]) => execFileSync("git", args, { cwd: racine, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

export interface Reglages { bot: "recherche" | "evalue"; manches: number; /** Jugement des positions du nouveau bot (`JUGEMENTS`) ; l'ancien garde celui de sa version. */ jugement?: string; /** Façon d'anticiper du nouveau bot « recherche » (`ANTICIPATIONS`) ; l'ancien garde celle de sa version. */ anticipation?: string; /** Temps de réflexion par décision (ms) au lieu d'un nombre de calculs fixe. */ temps?: number }
export type Choix = (g: GameState, botId: PlayerId) => GameAction | null;

/** Les fichiers du bot, relatifs à packages/core/src : tout le reste (le moteur) vient du code présent. */
const estDuBot = (f: string): boolean => f === "bot.ts" || /^bot-[\w-]+\.ts$/.test(f) || /^ia\/[\w-]+\.ts$/.test(f);

export const commitDe = (ref: string): string => git("rev-parse", "--verify", "--short=12", `${ref}^{commit}`).trim();

/**
 * Recopie le bot de la version `commit` dans packages/core/.duel/<commit>/, ses imports du moteur redirigés vers le code
 * présent ; renvoie ce dossier.
 */
export function extraireAncien(commit: string, reglages: Reglages): string {
  const fichiers = git("ls-tree", "-r", "--name-only", commit, "--", "packages/core/src").split("\n")
    .map((f) => f.replace("packages/core/src/", "")).filter(estDuBot);
  if (reglages.bot === "recherche" && !git("show", `${commit}:packages/core/src/ia/recherche.ts`).includes("maxRounds")) {
    throw new Error(`La version ${commit} est antérieure au mode à calculs fixes (sa recherche ne s'arrête qu'au temps) : choisis une version plus récente, ou --bot evalue.`);
  }
  const dossier = join(racine, "packages/core/.duel", commit);
  rmSync(dossier, { recursive: true, force: true });
  const gardes = new Set(fichiers);
  for (const f of fichiers) {
    const code = git("show", `${commit}:packages/core/src/${f}`).replace(/(from\s+|import\(\s*)"(\.\.?\/[^"]+)"/g, (tout, avant: string, spec: string) => {
      const cible = posix.normalize(posix.join(posix.dirname(f), spec));
      if (gardes.has(cible.replace(/\.js$/, ".ts"))) return tout;
      const vers = posix.relative(posix.dirname(`.duel/${commit}/${f}`), `src/${cible}`);
      return `${avant}"${vers.startsWith(".") ? vers : `./${vers}`}"`;
    });
    mkdirSync(dirname(join(dossier, f)), { recursive: true });
    writeFileSync(join(dossier, f), code);
  }
  return dossier;
}

type Modules = { chooseEvaluatedAction: typeof chooseEvaluatedAction; chooseSearchAction: typeof chooseSearchAction };

/** Le bot d'un jeu de fonctions : temps illimité, seul le nombre de calculs compte (sauf `temps`). */
const choix = (m: Modules, r: Reglages, weights?: EvalWeights, anticipation = {}): Choix =>
  r.bot === "evalue"
    ? (g, id) => m.chooseEvaluatedAction(g, id, { timeMs: r.temps ?? Infinity, weights })
    : (g, id) => m.chooseSearchAction(g, id, { ...(r.temps === undefined ? { timeMs: Infinity, maxRounds: r.manches } : { timeMs: r.temps }), weights, ...anticipation });

export const botNouveau = (r: Reglages): Choix => choix({ chooseEvaluatedAction, chooseSearchAction }, r, r.jugement === undefined ? undefined : JUGEMENTS[r.jugement], r.anticipation === undefined ? {} : ANTICIPATIONS[r.anticipation]);

export async function botAncien(dossier: string, r: Reglages): Promise<Choix> {
  const charger = (f: string) => import(pathToFileURL(join(dossier, f)).href);
  return choix({ ...(await charger("ia/bot-evalue.ts")), ...(await charger("ia/recherche.ts")) } as Modules, r);
}
