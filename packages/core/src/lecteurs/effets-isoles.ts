/**
 * Effets isolés, lus en dernier recours
 *
 * Appelé par `dernierRecours` (`effects.ts`) après `lireFace` : une lecture existante ne change jamais. Des phrases courtes que rien d'autre ne lit :
 * marqueur au choix sur une cible, couleurs au choix, désignations « prepared » (722.3) et « saddled » (702.171b) données à une cible, carte de la main
 * remise au-dessus de la bibliothèque, retour transformé ou depuis l'exil, Aura ou Équipement attaché ailleurs, fin du tour (724.1).
 * Effets produits : `counterTarget`, `counterSelf`, `changerCouleur`, `becomePrepared`, `saddled`, `mainVersDessus`, `returnSelfToBattlefield`, `attachTargetTo`, `finDuTour`.
 */
import { filtreAttacheASource, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import type { Effect, PermanentFilter, Who } from "../effects-types.js";
import { KEYWORD_HELP } from "../effects-support.js";
import { parseStaticCondition } from "../statics.js";
import type { Lecteur, Lecture } from "./contexte.js";

/** « a reach, menace, or haste counter », « a -1/-1 counter or a menace counter » : les genres proposés, ou `null` si l'un d'eux n'est pas connu. */
function genres(texte: string): string[] | null {
  const kinds = texte.split(/,? or |, /i).map((k) => k.trim().replace(/^an? /i, "").replace(/ counter$/i, "").toLowerCase()).filter(Boolean);
  return kinds.length >= 2 && kinds.every((k) => KEYWORD_HELP[k] || /^[+-]\d+\/[+-]\d+$/.test(k)) ? kinds : null;
}

/** « target X », « another target X », « up to one [other] target X » : la cible ajoutée, ou `null`. */
function cible(c: Lecture, texte: string): number | null {
  const m = /^(up to one )?(another |other )?target (.+)$/i.exec(texte);
  const filter = m && parsePermanentFilter(m[3]!);
  if (!m || !filter) return null;
  return c.target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}), ...(m[2] ? { another: true } : {}) });
}

/** Le joueur d'une phrase « target opponent puts … » ; « that player » : celui déjà ciblé, sinon celui de l'événement. */
function joueur(c: Lecture, mot: string): Who | null {
  const p = mot.toLowerCase();
  if (p.startsWith("target")) return { target: c.target(playerTarget(p)) };
  if (p === "each player") return "all";
  if (p === "each opponent") return "opponents";
  const i = c.result.targets.findIndex((t) => t.player);
  if (i >= 0) return c.result.targets.filter((t) => t.player).length === 1 ? { target: i } : null;
  return c.result.targets.length === 0 ? "event" : null;
}

export const lireEffetsIsoles: Lecteur = (c) => {
  const { s, result } = c;
  if (/["•]/.test(s)) return false;
  const pousser = (e: Effect): true => {
    result.effects.push(e);
    return true;
  };
  let m: RegExpExecArray | null;
  // Owen Grady : « Put your choice of a reach, menace, trample, or haste counter on target Dinosaur » (choisi à la résolution, 608.2d).
  if ((m = /^put your choice of (an? .+? counter) on (.+)$/i.exec(s))) {
    const kinds = genres(m[1]!);
    if (!kinds) return false;
    if (/^~$/.test(m[2]!)) return pousser({ type: "counterSelf", kind: kinds[0]!, count: 1, choiceKinds: kinds });
    const target = cible(c, m[2]!);
    return target === null ? false : pousser({ type: "counterTarget", target, kind: kinds[0]!, count: 1, choiceKinds: kinds });
  }
  // Scuttlemutt, Dream Coat : « Target creature becomes the color or colors of your choice until end of turn » (105.3, choisies à la résolution).
  if ((m = /^(.+?) becomes the (color or colors|colors?) of your choice( until end of turn)?$/i.exec(s))) {
    const choix = { colors: [], auChoix: /colors/i.test(m[2]!) ? ("plusieurs" as const) : (true as const), ...(m[3] ? {} : { duration: "forever" as const }) };
    if (/^~$/.test(m[1]!)) return pousser({ type: "changerCouleur", soi: true, ...choix });
    if (/^enchanted (?:creature|permanent)$/i.test(m[1]!)) return pousser({ type: "changerCouleur", filter: { types: [], notTypes: [], objets: ["hote"] }, ...choix });
    const target = cible(c, m[1]!);
    return target === null ? false : pousser({ type: "changerCouleur", target, ...choix });
  }
  // Skycoach Waypoint, Biblioplex Tomekeeper (722.3a, 722.3b) ; Guidelight Matrix (702.171b).
  if ((m = /^(.+?) becomes (prepared|unprepared)$/i.exec(s))) {
    const target = cible(c, m[1]!);
    return target === null ? false : pousser({ type: "becomePrepared", target, ...(/^un/i.test(m[2]!) ? { cesse: true as const } : {}) });
  }
  if ((m = /^(.+?) becomes saddled until end of turn$/i.exec(s))) {
    const target = cible(c, m[1]!);
    return target === null ? false : pousser({ type: "saddled", target });
  }
  // Volrath's Dungeon, Chittering Rats, Sadistic Augermage.
  if ((m = /^(target player|target opponent|each player|each opponent|that player) puts? (a|two|three) cards? from their hand on top of their library(?: in any order)?$/i.exec(s))) {
    const who = joueur(c, m[1]!);
    return who === null ? false : pousser({ type: "mainVersDessus", who, count: { a: 1, two: 2, three: 3 }[m[2]!.toLowerCase()]! });
  }
  // Thrull Surgeon : « Look at target player's hand and choose a card from it. That player discards that card. » (seulement avec la défausse qui suit).
  if ((m = /^look at (target (?:player|opponent))'s hand and choose a card from it$/i.exec(s)) && /^that player discards that card\.?$/i.test(c.sentences[c.index + 1]?.trim() ?? "")) {
    const who = { target: c.target(playerTarget(m[1]!.toLowerCase())) };
    result.effects.push({ type: "revealHand", who, look: true });
    return pousser({ type: "chooseDiscard", who, types: [] });
  }
  // Garland, Startled Awake (712.14a) ; Torrent Elemental : depuis l'exil.
  if (/^(?:return|put) ~ from your graveyard (?:to|onto) the battlefield transformed$/i.test(s)) return pousser({ type: "returnSelfToBattlefield", faceChoice: false, transformed: true });
  if ((m = /^put ~ from exile onto the battlefield( tapped)?$/i.exec(s))) return pousser({ type: "returnSelfToBattlefield", faceChoice: false, depuisExil: true, ...(m[1] ? { tapped: true } : {}) });
  // Codsworth : « Attach target Aura or Equipment you control to target creature you control ».
  if ((m = /^attach target (aura or equipment|aura|equipment)( you control)? to (?:another )?target ([^.,]+)$/i.exec(s))) {
    const f = parsePermanentFilter(`${m[1]!.replace(/\baura\b/i, "Aura").replace(/\bequipment\b/i, "Equipment")}${m[2] ?? ""}`);
    const hote = parsePermanentFilter(m[3]!);
    if (!f || !hote || !(hote.types.includes("creature") || hote.subtype || hote.anySubtype)) return false;
    const poser = (x: PermanentFilter) => c.target({ label: permanentLabel(x), permanent: x });
    const target = poser(f);
    return pousser({ type: "attachTargetTo", target, to: poser(hote) });
  }
  // Hakim, Loreweaver : « Destroy all Auras attached to ~ ».
  const attaches = /^destroy all (.+ attached to ~)$/i.exec(s);
  const filter = attaches && filtreAttacheASource(attaches[1]!);
  if (filter) return pousser({ type: "destroyAll", filter });
  // Sundial of the Infinite, Time Stop (724.1).
  if (/^end the turn$/i.test(s)) return pousser({ type: "finDuTour" });
  // Obeka, Brute Chronologist : c'est le joueur actif qui choisit.
  if (/^the player whose turn it is may end the turn$/i.test(s)) return pousser({ type: "finDuTour", siVoulu: true });
  // Day's Undoing : « If it's your turn, end the turn ».
  if (/^if it's your turn, end the turn$/i.test(s)) return pousser({ type: "finDuTour", ifCond: parseStaticCondition("it's your turn")! });
  return false;
};
