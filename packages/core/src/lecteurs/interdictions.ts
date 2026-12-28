/**
 * Interdictions faites à des joueurs par un sort ou une capacité (101.2)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS`) : « Target player can't play lands this turn » (Turf Wound), « Your opponents can't cast spells with
 * the same mana value as that spell until your next turn » (Living Breakthrough), « Until end of turn, target player can't cast instant or sorcery spells, and that
 * player can't activate abilities that aren't mana abilities » (Abeyance) : qui, quoi (`lireInterdits`) et combien de temps, lus à part.
 * Et ce que des objets ne peuvent pas subir pendant un tour : « creatures you control can't be the targets of … this turn » (`interdits-objet.ts`), les sorts
 * qui ne peuvent pas être contrecarrés (« Creature spells you cast this turn … », « The next … », « Target spell … »).
 * Effets produits : `interdire`, `grantAll`, `pumpTarget`, `sortsIncontrables`, `sortIncontrable`.
 */
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import type { Effect, Who } from "../effects-types.js";
import { DUREES_INTERDICTION, type DureeInterdiction, lireInterdits } from "../interdictions.js";
import { interditObjetKeyword } from "../interdits-objet.js";
import { parseStaticCondition } from "../statics-conditions.js";
import { parseFlashClasses } from "../statics-filtres.js";
import { CANT_ACTIVATE, CANT_ACTIVATE_NONMANA, CANT_ATTACK, CANT_BLOCK } from "../text.js";
import type { Lecture } from "./contexte.js";

const SUJETS = "target player who was dealt combat damage by ~ this turn|target player|target opponent|each opponent|your opponents|opponents|each player|players|you|defending player|attacking player|enchanted player|that player|that opponent|they|that creature's owner|its owner|that creature's controller|its controller|if a player is dealt damage this way, they";

export function lireInterdictions(c: Lecture): boolean {
  // « Choose a card name. Until your next turn, … with the chosen name … » : le nom est demandé par l'interdiction qui suit (`nommer`).
  if (/^choose an? (?:nonland |creature )?card name$/i.test(c.s) && /\bcan't .*with the chosen name\b|\bwith the chosen name can't\b/i.test(c.sentences[c.index + 1] ?? "")) return true;
  if (lireJoueurs(c) || lireObjets(c) || lireIncontrables(c)) return true;
  // Autumn's Veil : deux interdictions dans une phrase, chacune avec sa durée.
  const deux = /^(.+? can't .+? this turn), and (.+ can't .+ this turn)$/i.exec(c.s);
  if (!deux) return false;
  const phrase = c.s;
  const [effets, cibles] = [c.result.effects.length, c.result.targets.length];
  const lues = [deux[1]!, deux[2]!].every((p) => {
    c.s = p;
    return lireInterdictions(c);
  });
  c.s = phrase;
  if (lues) return true;
  c.result.effects.length = effets;
  c.result.targets.length = cibles;
  return false;
}

/** Exquisite Firecraft : « If there are two or more …, ~ can't be countered » : vérifié sur la pile (`cantBeCountered`), rien à faire à la résolution. Avant `lireConditions`. */
export function lireIncontrableSi(c: Lecture): boolean {
  const m = /^if (.+), ~ can't be countered$/i.exec(c.s);
  return !!m && !!parseStaticCondition(m[1]!);
}

function lireJoueurs(c: Lecture): boolean {
  const { result, target } = c;
  // Une même phrase, deux verbes : « … and that player can't activate … ».
  let s = c.s.replace(/,? and (?:that player|they|you) can't /gi, " or ");
  // Conjurer's Ban : « spells with the chosen name can't be cast and lands with the chosen name can't be played » (par personne).
  s = s.replace(/\bspells with the chosen name can't be cast and lands with the chosen name can't be played\b/i, "players can't cast spells with the chosen name or play lands with the chosen name");
  const tete = /^(until your next turn|until end of turn|this turn|until the end of your next turn|for the rest of the game), (.+)$/i.exec(s);
  if (tete) s = `${tete[2]!} ${tete[1]!}`;
  let duree: DureeInterdiction | null = null;
  for (const [re, d] of DUREES_INTERDICTION) {
    if (!re.test(s)) continue;
    duree = d;
    s = s.replace(re, "");
    break;
  }
  if (!duree) return false;
  const m = new RegExp(`^(${SUJETS}) can't (.+)$`, "i").exec(s);
  const quoi = m && lireInterdits(m[2]!);
  if (!m || !quoi) return false;
  // Le nom choisi (« Choose a card name. … with the chosen name … ») est demandé à la résolution par cet effet.
  if (quoi.some((i) => i.quoi === "lancer" && i.sort.nom === "exilees")) return false;
  const nomme = quoi.some((i) => (i.quoi === "lancer" && i.sort.nom === "choisi") || (i.quoi === "terrain" && !!i.nom));
  const choix = nomme ? /^choose an? (nonland |creature )?card name\.?$/i.exec(c.sentences[c.index - 1] ?? "") : null;
  if (nomme && !choix) return false;
  const vise = result.targets.findIndex((t) => t.player);
  const objet = result.targets.length - 1;
  if (quoi.some((i) => i.quoi === "lancer" && i.sort.nom === "cible") && (objet < 0 || result.targets[objet]!.player)) return false;
  const sujet = m[1]!.toLowerCase();
  let who: Who | { ownerOf: number };
  if (sujet === "you") who = "you";
  else if (/^(?:each opponent|your opponents|opponents)$/.test(sujet)) who = "opponents";
  else if (/^(?:each player|players)$/.test(sujet)) who = "all";
  else if (/^(?:defending|attacking|enchanted) player$/.test(sujet)) who = sujet.split(" ")[0] as "defending" | "attacking" | "enchanted";
  else if (sujet.startsWith("if a player")) who = "dealtThisWay";
  else if (/^(?:that player|that opponent|they)$/.test(sujet)) who = vise >= 0 ? { target: vise } : "event";
  else if (/(?:owner|controller)$/.test(sujet)) {
    if (objet < 0 || result.targets[objet]!.player) return false;
    who = sujet.endsWith("owner") ? { ownerOf: objet } : { controllerOf: objet };
  } else who = { target: target({ label: sujet === "target opponent" ? "adversaire" : "joueur", player: true, ...(sujet === "target opponent" ? { opponent: true } : {}), ...(sujet.includes("dealt combat damage") ? { blesseParSource: true as const } : {}) }) };
  result.effects.push({ type: "interdire", who, quoi, duree, ...(choix ? { nommer: choix[1] ? (choix[1].trim().toLowerCase() as "nonland" | "creature") : ("tous" as const) } : {}) });
  return true;
}

function lireObjets(c: Lecture): boolean {
  const { result, s, target } = c;
  let m: RegExpExecArray | null;
  // Veilstone Amulet, Autumn's Veil : « creatures you control can't be the targets of … this turn ».
  if ((m = /^((?:[a-z]+ )*(?:creatures|permanents|artifacts|enchantments|lands)(?: you control| your opponents control)?) (can't be the targets of .+) this turn$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    const k = interditObjetKeyword(m[2]!);
    if (!filter || !k) return false;
    result.effects.push({ type: "grantAll", filter, keywords: [k] });
    return true;
  }
  // Edifice of Authority, Dovin Baan : « Until your next turn, target creature can't attack or block and its activated abilities can't be activated ».
  if ((m = /^until your next turn, ((?:up to one )?)target (.+?) (?:gets ([+-]\d+)\/([+-]\d+)|can't attack or block),? and its activated abilities can't be activated( unless they're mana abilities)?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (!filter) return false;
    const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) });
    const muet = m[5] ? CANT_ACTIVATE_NONMANA : CANT_ACTIVATE;
    result.effects.push({ type: "pumpTarget", target: t, power: parseInt(m[3] ?? "0", 10), toughness: parseInt(m[4] ?? "0", 10), keywords: m[3] ? [muet] : [CANT_ATTACK, CANT_BLOCK, muet], duration: "untilYourNextTurn" });
    return true;
  }
  return false;
}

function lireIncontrables(c: Lecture): boolean {
  const { result, s, target } = c;
  let m: RegExpExecArray | null;
  const poser = (classes: ReturnType<typeof parseFlashClasses>, plus: Partial<Extract<Effect, { type: "sortsIncontrables" }>> = {}): boolean => {
    if (!classes) return false;
    result.effects.push({ type: "sortsIncontrables", classes, ...plus });
    return true;
  };
  if ((m = /^the next (.+ spell) you cast this turn can't be countered$/i.exec(s))) return poser(parseFlashClasses(m[1]!), { prochain: true });
  if ((m = /^(.+ spells) you (?:cast|control)(?: this turn)? can't be countered(?: this turn)?$/i.exec(s)) && / this turn\b/i.test(s)) return poser(parseFlashClasses(m[1]!));
  // Autumn's Veil : « Spells you control can't be countered by blue or black spells this turn ».
  if ((m = /^spells you control can't be countered by (white|blue|black|red|green)(?: or (white|blue|black|red|green))? spells this turn$/i.exec(s))) {
    const lettre: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    return poser([], { par: [m[1]!, m[2]].filter((x): x is string => !!x).map((x) => lettre[x.toLowerCase()]!) });
  }
  // Savage Summoning : « That spell can't be countered » : le prochain sort que la phrase d'avant désigne.
  const avant = result.effects.at(-1);
  if (/^that spell can't be countered$/i.test(s) && avant?.type === "flashGrant" && avant.next) return poser(avant.classes, { prochain: true });
  // Vexing Shusher.
  if (/^target spell can't be countered$/i.test(s)) {
    result.effects.push({ type: "sortIncontrable", target: target({ label: "sort", spell: { types: [], notTypes: [] } }) });
    return true;
  }
  return false;
}
