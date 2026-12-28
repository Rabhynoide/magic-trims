/**
 * Durées « until your next turn », « until your next upkeep », « until the end of your next turn » (611.2b)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste après « for as long as … » : il ne lit que ce que les autres ne
 * lisent pas). La durée, en tête ou en fin, est mise à part ; le reste de la phrase est lu comme un effet de durée ordinaire (`lireCorps`,
 * `lecteurs/tant-que.ts`), puis chaque effet reçoit `Effect.duration`, imposée à ce qu'il crée (`appliquerJusquA`, `spell-exec/tant-que.ts`).
 * Ce qui change les règles du jeu plutôt que des objets (coûts, obligations d'attaque, capacités déclenchées retardées) devient un emblème temporaire.
 * Effets produits : ceux de la phrase relue, `emblem`, `playerUntilNextTurn`.
 */
import type { JusquA } from "../duree-imposee.js";
import type { Effect } from "../effects-types.js";
import { parsePermanentAbilities } from "../triggers.js";
import type { Lecteur, Lecture } from "./contexte.js";
import { sujetDe } from "./en-plus.js";
import { lireCorps } from "./tant-que.js";

const DUREE = "until (?:your next turn|your next upkeep|the end of your next turn)";
const RE_CROISEES = /^until your next turn, each creature they control attacks the other chosen player each combat if able$/i;
const EN_TETE = new RegExp(`^(${DUREE}), (.+)$`, "i");
const EN_FIN = new RegExp(`^(.+?),? (${DUREE})$`, "i");

/** La durée d'une phrase et le reste ; `null` si elle n'en a pas (ou en a deux). */
export function separerDuree(s: string): { duree: JusquA; corps: string } | null {
  const tete = EN_TETE.exec(s);
  const fin = tete ? null : EN_FIN.exec(s);
  if (!tete && !fin) return null;
  const mots = (tete?.[1] ?? fin![2]!).toLowerCase();
  return { duree: /upkeep$/.test(mots) ? "untilYourNextUpkeep" : /the end of/.test(mots) ? "untilEndOfYourNextTurn" : "untilYourNextTurn", corps: tete?.[2] ?? fin![1]! };
}

/** Une règle du jeu portée par un emblème temporaire de `who` : coûts des sorts, capacités déclenchées, obligations d'attaque. */
function lireRegle(c: Lecture, corps: string, duree: JusquA): Effect | null {
  if (duree === "untilYourNextUpkeep") return null;
  let texte = `${corps.charAt(0).toUpperCase()}${corps.slice(1)}.`;
  let who: Extract<Effect, { type: "emblem" }>["who"];
  // Will Kenrith : « spells that player casts cost {2} less to cast » : la réduction est celle du joueur ciblé.
  if (/ that player casts cost /i.test(corps)) {
    const cible = c.result.targets.findIndex((t) => t.player);
    if (cible < 0) return null;
    who = { target: cible };
    texte = texte.replace(/ that player casts cost /i, " you cast cost ");
  }
  const lu = parsePermanentAbilities(texte, "~", "Emblem");
  if (lu.unknown.length > 0 || lu.activated.length > 0) return null;
  const regle = lu.triggers.length === 0 && lu.statics.length === 1 && lu.statics[0]!.kind === "costReduction";
  const declenchee = lu.statics.length === 0 && lu.triggers.length === 1 && lu.triggers[0]!.effects.unknown.length === 0;
  return regle || declenchee ? { type: "emblem", text: texte, ...(who ? { who } : {}), duration: duree } : null;
}

/** « target creature … gets -3/-0, up to one other target creature gets -2/-0, and … » : une proposition par sujet ciblé. */
const propositions = (corps: string): string[] => corps.split(/,? and (?=(?:up to \w+ )?(?:other |another )?target )|, (?=(?:up to \w+ )?(?:other |another )?target )/i);

export function lireJusquAuTour(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => {
    const { result } = c;
    // The Brothers' War : 611.2c, l'obligation vaut pour toutes les créatures que ces joueurs contrôlent au moment d'attaquer.
    if (/^choose two target players$/i.test(c.s) && RE_CROISEES.test((c.sentences[c.index + 1] ?? "").replace(/\.$/, ""))) {
      const a = c.target({ label: "joueur", player: true, distinct: true });
      result.effects.push({ type: "attaquesCroisees", players: [a, c.target({ label: "joueur", player: true, distinct: true })] });
      c.followUps.push(RE_CROISEES);
      return true;
    }
    if (!/\buntil (?:your next|the end of your next) /i.test(c.s.replace(/"[^"]*"/g, ""))) return false;
    const lu = separerDuree(c.s);
    if (!lu || /\bmay (?:play|cast|look)\b/i.test(lu.corps.replace(/"[^"]*"/g, ""))) return false;
    const { duree, corps } = lu;
    // Blossoming Calm.
    if (/^you gain hexproof$/i.test(corps) && duree === "untilYourNextTurn") {
      result.effects.push({ type: "playerUntilNextTurn", lifeCantChange: false, protection: false, hexproof: true });
      return true;
    }
    // Silver Surfer : « target creature attacks that player each combat if able » (le joueur blessé).
    const vers = /^(target creature(?: [^,]+?)?) attacks that player each combat if able$/i.exec(corps);
    if (vers && result.targets.length === 0) {
      const objet = sujetDe(c, vers[1]!, autres);
      if (objet?.target === undefined) return false;
      result.effects.push({ type: "forceAttackPlayer", creature: objet.target, player: "event", duration: duree });
      return true;
    }
    const regle = lireRegle(c, corps, duree);
    if (regle) {
      result.effects.push(regle);
      return true;
    }
    const [effets, cibles, inconnus] = [result.effects.length, result.targets.length, result.unknown.length];
    const lus: Effect[] = [];
    // Azure Beastbinder : « If it's a creature, it also has base power and toughness 2/2 until your next turn » (la cible de la phrase d'avant).
    const siEst = /^if it's an? (creature|artifact|enchantment|land), (it) (?:also )?(ha.+|gains .+|gets .+|loses .+)$/i.exec(corps);
    for (const [i, morceau] of propositions(siEst ? `${siEst[2]!} ${siEst[3]!}` : corps).entries()) {
      const avant = result.targets.length;
      const e = lireCorps(c, morceau, autres);
      // « up to one other target creature » : une autre cible que les précédentes de la phrase (115.3), la source comprise.
      if (i > 0) for (const t of result.targets.slice(avant)) if (t.another) [t.another, t.otherThanPrevious] = [undefined, true];
      if (siEst) for (const x of e ?? []) if (x.type === "devientEnPlus") x.siEst = siEst[1]!.charAt(0).toUpperCase() + siEst[1]!.slice(1).toLowerCase();
      if (!e || e.some((x) => x.type === "takeControl" || x.type === "noUntap" || (siEst && x.type !== "devientEnPlus"))) {
        result.effects.length = effets;
        result.targets.length = cibles;
        result.unknown.length = inconnus;
        return false;
      }
      lus.push(...e);
    }
    result.effects.push(...lus.map((e) => ({ ...e, duration: duree }) as Effect));
    return true;
  };
}
