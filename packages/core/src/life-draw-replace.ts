// Effets de remplacement du gain de vie et de la pioche (614.1a, 614.11, 616) : « If you would gain life, you gain that much life
// plus 1 / twice that much life instead », « If an opponent would gain life, that player loses that much life instead », « If you
// would draw a card [except the first one you draw in each of your draw steps], draw two cards instead », « you may skip that draw
// instead »… Lecture seule ici (pas d'import du moteur, pour éviter les cycles) ; l'application est dans `changeLife` et
// `drawReplacement` (`reducer.ts`), qui les rangent dans la file des remplacements (616.1).

import type { Effect } from "./effects-types.js";
import { NUMBER_WORDS } from "./text.js";
import { RE_TANT_QUE_SI } from "./motifs-phrases.js";

/** Le joueur concerné, du point de vue du contrôleur de l'effet. */
export type ReplaceWho = "you" | "opponent" | "player";

/** Ce que devient un gain de vie. */
type LifeGainOp = { kind: "plus"; n: number } | { kind: "times"; n: number } | { kind: "none" } | { kind: "lose" } | { kind: "draw" };

export interface LifeGainReplace {
  who: ReplaceWho;
  op: LifeGainOp;
  /** Rain of Gore : « If a spell or ability would cause its controller to gain life » : seulement un gain dû à un sort ou une capacité que contrôle ce joueur (pas le lien de vie). */
  parSonEffet?: true;
}

/** Ce que devient une pioche (une carte, 121.2). */
export interface DrawReplace {
  who: ReplaceWho;
  /** « except the first one you draw in each of your draw steps » (Alhammarret's Archive, Bard, Teferi's Ageless Insight). */
  exceptFirst?: boolean;
  /** Island Sanctuary : « during your draw step ». */
  etapeDePioche?: true;
  /** « The first time you would draw a card each turn » (Reed Richards) : une seule fois par tour. */
  firstEachTurn?: boolean;
  /** « while your library has no cards in it » (Living Conundrum). */
  libraryEmpty?: boolean;
  /** Scion of Halaster : la capacité est donnée à ces permanents ; chacun a la sienne, pour son contrôleur. */
  porteurs?: import("./statics-types.js").PermFilter;
  /** « you may … instead » : le joueur choisit d'appliquer ou non (614.1a, remplacement facultatif). */
  may?: boolean;
  /** Ce qui arrive à la place : piocher N cartes, ne rien piocher, poser un marqueur sur le permanent qui porte l'effet ; `loseLife` en plus (Blood Scrivener). */
  draw?: number;
  skip?: boolean;
  counter?: string;
  loseLife?: number;
  /** Abundance : « choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind. Put that card into
   * your hand and put all other cards revealed this way on the bottom of your library in any order. » */
  revealKind?: boolean;
  /** Pavel Chekov : les cartes révélées vont au-dessous « in a random order ». */
  hasard?: true;
  /** Underrealm Lich, Eruth, Forbidden Crypt… : ces effets, joués sur-le-champ par le joueur qui piocherait (614.11a). */
  effets?: Effect[];
  /** Hullbreacher : « If an opponent would draw a card …, instead you create a Treasure token » : l'effet est joué par le contrôleur du permanent. */
  parControleur?: true;
}

function num(w: string): number | undefined {
  if (/^\d+$/.test(w)) return parseInt(w, 10);
  if (/^twice$/i.test(w)) return 2;
  return NUMBER_WORDS[w.toLowerCase()];
}

const WHO: Record<string, ReplaceWho> = { you: "you", "an opponent": "opponent", "a player": "player" };

/**
 * « If you would gain life[ while COND], OUTCOME instead » (Rhox Faithmender, Angel of Vitality, Tainted Remedy, Sulfuric Vortex,
 * Lich, Phial of Galadriel). `cond` : le texte de la condition, lu par l'appelant (`parseStaticCondition`).
 */
export function parseLifeGainReplace(line: string): { rep: LifeGainReplace; cond?: string } | null {
  const m = /^if (you|an opponent|a player) would gain life(?: while (.+?))?, (.+) instead$/i.exec(line.trim().replace(/\.$/, ""));
  if (!m) return null;
  const who = WHO[m[1]!.toLowerCase()]!;
  const out = m[3]!.toLowerCase();
  // Le sujet du résultat : « you » pour soi, « that player / they » pour un autre joueur.
  const subj = who === "you" ? "you" : "(?:that player|they)";
  let op: LifeGainOp | null = null;
  let r: RegExpExecArray | null;
  if ((r = new RegExp(`^${subj} gains? that much life plus (\\w+)$`).exec(out)) && num(r[1]!) !== undefined) op = { kind: "plus", n: num(r[1]!)! };
  else if ((r = new RegExp(`^${subj} gains? (twice|three times) that much life$`).exec(out))) op = { kind: "times", n: r[1] === "twice" ? 2 : 3 };
  else if (new RegExp(`^${subj} gains? no life$`).test(out)) op = { kind: "none" };
  else if (who !== "you" && /^(?:that player|they) loses? that much life$/.test(out)) op = { kind: "lose" };
  else if (who === "you" && /^draw that many cards$/.test(out)) op = { kind: "draw" };
  if (!op) return null;
  return { rep: { who, op }, ...(m[2] ? { cond: m[2] } : {}) };
}

/**
 * « [As long as COND, ]If you would draw a card[ except the first one you draw in each of your draw steps][ while COND], OUTCOME
 * instead[ as long as COND] » ; « The first time you would draw a card each turn … ». `cond` : texte lu par l'appelant.
 */
export function parseDrawReplace(line: string): { rep: DrawReplace; cond?: string } | null {
  let l = line.trim().replace(/\.$/, "");
  let cond: string | undefined;
  let m: RegExpExecArray | null;
  if ((m = RE_TANT_QUE_SI.exec(l))) [cond, l] = [m[1]!, m[2]!];
  if ((m = /^(.+ instead) as long as (.+)$/i.exec(l))) {
    if (cond) return null;
    [l, cond] = [m[1]!, m[2]!];
  }
  m = /^(if|the first time) (you|an opponent|a player) would draw a card( each turn)?( except the first (?:one|card) (?:you|they) draw (?:in|during) each of (?:your|their) draw steps)?(?: while (.+?))?, (.+)$/i.exec(l);
  if (!m) return null;
  const first = /^the first time$/i.test(m[1]!);
  if (first !== !!m[3]) return null;
  const who = WHO[m[2]!.toLowerCase()]!;
  const rep: DrawReplace = { who, ...(first ? { firstEachTurn: true } : {}), ...(m[4] ? { exceptFirst: true } : {}) };
  if (m[5]) {
    if (/^your library has no cards in it$/i.test(m[5])) {
      if (who !== "you") return null;
      rep.libraryEmpty = true;
    } else {
      if (cond) return null;
      cond = m[5];
    }
  }
  let out = m[6]!.toLowerCase();
  if (/^instead /.test(out)) out = out.slice(8);
  else if (/ instead$/.test(out)) out = out.slice(0, -8);
  else if (/^you may instead /.test(out)) out = `you may ${out.slice(16)}`;
  else return null;
  if (/^you may /.test(out)) {
    rep.may = true;
    out = out.slice(8);
  }
  const hasard = / on the bottom of your library in a random order$/.test(out);
  if (hasard) out = out.replace(/in a random order$/, "in any order");
  const self = who === "you";
  let r: RegExpExecArray | null;
  if (self && (r = /^(?:you )?draws? (\w+) cards(?: and you lose (\w+) life)?$/.exec(out)) && num(r[1]!) !== undefined) {
    rep.draw = num(r[1]!)!;
    if (r[2]) {
      if (num(r[2]) === undefined) return null;
      rep.loseLife = num(r[2])!;
    }
  } else if (self ? /^(?:you )?skip that draw$/.test(out) : /^that player skips that draw$/.test(out)) rep.skip = true;
  else if (self && (r = /^put an? (\w+) counter on (?:~|this (?:enchantment|artifact|creature|permanent))$/.exec(out))) rep.counter = r[1]!;
  else if (self && /^choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind\. put that card into your hand and put all other cards revealed this way on the bottom of your library in any order$/.test(out)) {
    rep.revealKind = true;
    if (hasard) rep.hasard = true;
  }
  else return null;
  return { rep, ...(cond ? { cond } : {}) };
}
