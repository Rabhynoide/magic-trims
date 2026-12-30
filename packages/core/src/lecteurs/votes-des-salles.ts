/**
 * Votes (701.38), lancers de plusieurs dés (706) et portes de Salle (709.5).
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « each player votes for a nonland permanent … »,
 * suites des votes (« each permanent with the most votes … », « for each … vote »), « roll two d6 and choose one result » et ses suites
 * (« that result », « the other result », « each odd result »), « unlock a locked door of … ».
 * Effets produits : `vote`, `objetsVotes`, `piocheParVoteRecu`, `protectionVotee`, `prendreAuxVotants`, `adversaireAuHasard`, `regardDeChacun`,
 * `sacrificeNombre`, `defausseNombre`, `reprendreCartes`, `poserPermanents`, `revelerJusquaNombre`, `reanimerAvecMarqueurs`, `changerDePlan`,
 * `rollDie`, `porteDeSalle`, `marqueurPorteur`, `exilerCeSort`, `villainousChoice` (choix entre deux actions).
 */
import { amount, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import type { Amount, Effect, Who } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { NUMBER_WORDS, NUM } from "../text.js";
import type { Lecture } from "./contexte.js";

const COULEURS = ["white", "blue", "black", "red", "green"];
const TYPES_CARTE = /^(?:permanent|creature|artifact|enchantment|land|planeswalker|battle|instant|sorcery)$/i;

/**
 * Tournures des votes et des dés ramenées aux formes lues ailleurs, avant le découpage en phrases (une condition ou un nombre de votes porte
 * sur une seule action une fois la phrase coupée).
 */
export function normaliserVotesEtDes(text: string): string {
  let t = text;
  if (/\bvotes?\b/i.test(t)) {
    // Capital Punishment : « Each opponent sacrifices … for each death vote and discards a card for each taxes vote. »
    t = t.replace(/\b(Each opponent) ([^.]+? for each [\w' ]+? vote) and (discards|loses|sacrifices) /g, "$1 $2. $1 $3 ");
    // Lieutenants of the Guard : « Put a +1/+1 counter on ~ for each strength vote and create a … token for each numbers vote. »
    t = t.replace(/( for each [\w' ]+? vote) and (create|draw|put|you|each) /gi, (_, avant: string, verbe: string) => `${avant}. ${verbe.charAt(0).toUpperCase()}${verbe.slice(1)} `);
    // Sail into the West : « If return gets more votes, A, then B. » : la condition porte sur les deux.
    t = t.replace(/\b(If [\w' ]+? gets more votes(?: or the vote is tied)?), ([^."]+?), then ([^."]+)\./g, "$1, $2. $1, $3.");
    // Travel Through Caradhras : une recherche par vote ; sans vote, ni recherche ni mélange.
    t = t.replace(/For each ([\w' ]+?) vote, search your library for a basic land card and put it onto the battlefield tapped\. If you search your library this way, shuffle\./g, "If there are $1 votes, search your library for up to X basic land cards, where X is the number of $1 votes, put them onto the battlefield tapped£ shuffle.");
    t = t.replace(/For each ([\w' ]+?) vote, return a card from your graveyard to your hand\./g, "Return X cards from your graveyard to your hand, where X is the number of $1 votes.");
    t = t.replace(/For each ([\w' ]+?) vote, take an extra turn after this one\./g, "Take X extra turns after this one, where X is the number of $1 votes.");
    t = t.replace(/Reveal cards from the top of your library until you reveal a (\w+) card for each ([\w' ]+?) vote\. Put those \w+ cards onto the battlefield, then shuffle the rest into your library\./g, "Reveal X $1 cards onto the battlefield, where X is the number of $2 votes.");
    t = t.replace(/You may put a permanent card from your hand onto the battlefield for each ([\w' ]+?) vote\./g, "You may put up to X permanent cards from your hand onto the battlefield, where X is the number of $1 votes.");
    // Elrond of the White Council : trois phrases sur les mêmes créatures, dites en une.
    t = t.replace(/(For each [\w' ]+? vote, the voter chooses a creature they control)\. You gain control of each creature chosen this way, and they gain "(?:~|This creature) can't attack its owner\."/g, "$1 for you to gain control of.");
    // « Then for each aid vote, put … » : la quantité rejetée en fin de phrase, comme les autres quantités en facteur.
    t = t.replace(/(?<=^|[.\n] ?)(?:Then f|F)or each ([\w' ]+?) vote, (?!choose\b|the voter\b)([^.,]+)\./g, (_, o: string, action: string) => `${action.charAt(0).toUpperCase()}${action.slice(1)} for each ${o} vote.`);
    t = t.replace(/\bEach player returns each creature card from their graveyard to the battlefield\b/gi, "return all creature cards from all graveyards to the battlefield under their owners' control");
  }
  if (/\brolls?\b/i.test(t)) {
    const suite = /\bchoose one result\b/i.test(t);
    // Clown Car, Attempted Murder, Circuits Act.
    t = t.replace(/\bFor each (odd|even|different) result, ([^.,]+)\./g, (_, q: string, action: string) => `${action.charAt(0).toUpperCase()}${action.slice(1)} for each ${q} result.`);
    if (suite) t = t.replace(/\bthat result\b/g, "the result");
    if (/\bthe (?:total of those results|other result|result)\b/.test(t)) {
      // Arcane Endeavor, Wild Endeavor, Grave Endeavor.
      t = t.replace(/search your library for a number of basic land cards equal to the other result, put them/i, "search your library for X basic land cards, where X is the other result, put them");
      t = t.replace(/\bwith a number of \+1\/\+1 counters on it equal to (the result|the other result)\./i, "with X +1/+1 counters on it, where X is $1.");
      t = t.replace(/\b[Pp]ut a number of (\+1\/\+1|-1\/-1|[a-z]+) counters on (~|it|target [^.,]+?) equal to (the result|the other result|the total of those results)\b/g, (_, k: string, sur: string, q: string) => `Put X ${k} counters on ${sur}, where X is ${q}`);
    }
  }
  return t;
}

/** « Lock or unlock a door of target Room you control », « unlock a locked door of up to one target Room you control » (709.5f-g). */
function lirePortes(c: Lecture): boolean {
  const { result, s } = c;
  const m = /^(lock or unlock a door|unlock a locked door) of (an?|(?:up to one )?target) Room you control$/i.exec(s);
  if (m) {
    const verrouiller = /^lock/i.test(m[1]!) ? { verrouiller: true as const } : {};
    if (/^an?$/i.test(m[2]!)) {
      result.effects.push({ type: "porteDeSalle", ...verrouiller });
      return true;
    }
    const filter = parsePermanentFilter("Room you control");
    if (!filter) return false;
    result.effects.push({ type: "porteDeSalle", target: c.target({ label: permanentLabel(filter), permanent: filter, ...(/^up to/i.test(m[2]!) ? { upTo: true } : {}) }), ...verrouiller });
    return true;
  }
  // Ghostly Dancers : « return an enchantment card from your graveyard to your hand or unlock a locked door of a Room you control » : le joueur choisit l'action.
  const ou = /^(return an? \w+ card from your graveyard to your hand) or (unlock a locked door of a Room you control)$/i.exec(s);
  if (ou) {
    const index = result.effects.length;
    const [a, b] = [ou[1]!, ou[2]!].map((p) => parseSpellEffects(`${p.charAt(0).toUpperCase()}${p.slice(1)}.`, "~"));
    if (a!.unknown.length > 0 || b!.unknown.length > 0 || a!.targets.length > 0) return false;
    result.effects.push({ type: "villainousChoice", facing: "you", labels: [ou[1]!, ou[2]!], notVillainous: true });
    for (const [option, lu] of [a!, b!].entries()) for (const e of lu.effects) result.effects.push({ ...e, villain: { index, option } });
    return true;
  }
  return false;
}

function lireVotes(c: Lecture): boolean {
  const { result, sentences, sentence, followUps, s } = c;
  const next = (n: number) => (sentences[sentences.indexOf(sentence) + n] ?? "").trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Truth or Consequences, Trap the Trespassers, Círdan : conseil secret (701.38 ; les votes sont révélés ensemble).
  const secret = /^(?:secret council — )?each player secretly votes for (.+)$/i.exec(s);
  const ouvert = /^(?:(?:will of the (?:council|planeswalkers)|council's dilemma) — )?starting with you, each player votes for (.+)$/i.exec(s);
  const pour = secret ?? ouvert;
  if (pour) {
    const cle = secret ? { secret: true } : {};
    const quoi = pour[1]!;
    if (/^another player$/i.test(quoi)) result.effects.push({ type: "vote", options: [], ...cle, forPlayer: true });
    else if (/^a player$/i.test(quoi)) result.effects.push({ type: "vote", options: [], ...cle, forPlayer: "any" });
    else if ((m = /^(up to one|an?) (.+)$/i.exec(quoi))) {
      const facultatif = /^up/i.test(m[1]!) ? { facultatif: true as const } : {};
      // Custodi Squire : « an artifact, creature, or enchantment card in your graveyard ».
      const cartes = /^(.+?) cards? in your graveyard$/i.exec(m[2]!);
      if (cartes) {
        const types = cartes[1]!.split(/,? or |, /).map((w) => w.trim());
        if (!types.every((w) => TYPES_CARTE.test(w))) return false;
        result.effects.push({ type: "vote", options: [], ...cle, objets: { cimetiere: types.map((w) => w.toLowerCase()), ...facultatif, label: "une carte du cimetière" } });
      } else {
        const filter = parsePermanentFilter(m[2]!);
        if (!filter) return false;
        result.effects.push({ type: "vote", options: [], ...cle, objets: { filter, ...facultatif, label: permanentLabel(filter) } });
      }
    } else {
      const options = quoi.split(/, or |, | or /i).map((o) => o.trim().toLowerCase());
      if (options.length < 2 || !options.every((o) => /^[a-z' ]+$/.test(o))) return false;
      result.effects.push({ type: "vote", options, ...cle });
    }
    return true;
  }
  const votes = result.effects.filter((e): e is Extract<Effect, { type: "vote" }> => e.type === "vote");
  if (votes.length > 0) {
    const objets = votes.some((v) => v.objets);
    const options = votes.flatMap((v) => v.options);
    if (objets && (m = /^(exile|destroy|return) each (?:permanent|card|creature) with the most votes or tied for most votes( to your hand)?$/i.exec(s)) && /^return$/i.test(m[1]!) === !!m[2]) {
      result.effects.push({ type: "objetsVotes", quoi: "max", action: m[2] ? "hand" : (m[1]!.toLowerCase() as "exile" | "destroy") });
      return true;
    }
    // Trap the Trespassers.
    if (objets && /^for each creature with one or more votes, put that many stun counters on it$/i.test(s) && /^tap it$/i.test(next(1))) {
      result.effects.push({ type: "objetsVotes", quoi: "tous", action: "stunTap" });
      followUps.push(/^tap it$/i);
      return true;
    }
    if (votes.some((v) => v.forPlayer) && /^each player draws a card for each vote they received$/i.test(s)) {
      result.effects.push({ type: "piocheParVoteRecu" });
      return true;
    }
    if (votes.some((v) => v.forPlayer) && /^each player who received no votes may put a permanent card from their hand onto the battlefield$/i.test(s)) {
      result.effects.push({ type: "poserPermanents", who: { sansVote: true }, count: 1 });
      return true;
    }
    if (options.length > 0 && options.every((o) => COULEURS.includes(o)) && /^~ gains protection from each color with the most votes or tied for most votes$/i.test(s)) {
      result.effects.push({ type: "protectionVotee" });
      return true;
    }
    if ((m = /^for each ([\w' ]+?) vote, choose a permanent owned by the voter and gain control of it$/i.exec(s)) && options.includes(m[1]!.toLowerCase())) {
      result.effects.push({ type: "prendreAuxVotants", option: m[1]!.toLowerCase() });
      return true;
    }
    if ((m = /^for each ([\w' ]+?) vote, the voter chooses a creature they control for you to gain control of$/i.exec(s)) && options.includes(m[1]!.toLowerCase())) {
      result.effects.push({ type: "prendreAuxVotants", option: m[1]!.toLowerCase(), choisiesParEux: true });
      return true;
    }
    if ((m = /^if there are ([\w' ]+?) votes, (search .+)£ shuffle$/i.exec(s)) && options.includes(m[1]!.toLowerCase())) {
      const lu = parseSpellEffects(`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1)}, then shuffle.`, "~");
      if (lu.unknown.length > 0 || lu.targets.length > 0) return false;
      for (const e of lu.effects) result.effects.push({ ...e, ifVote: { option: m[1]!.toLowerCase(), min: 1 } });
      return true;
    }
    if (/^planeswalk$/i.test(s)) {
      result.effects.push({ type: "changerDePlan" });
      return true;
    }
    // Truth or Consequences : l'adversaire tiré au sort par la phrase d'avant (608.2i), en une seule fois.
    if ((m = /^~ deals (\d+) damage to that player for each ([\w' ]+?) vote$/i.exec(s)) && options.includes(m[2]!.toLowerCase())) {
      result.effects.push({ type: "damage", target: "event", amount: { q: { votes: m[2]!.toLowerCase() }, times: parseInt(m[1]!, 10) } });
      return true;
    }
    if (/^chaos ensues$/i.test(s)) {
      result.effects.push({ type: "chaosEnsues" });
      return true;
    }
    // Sail into the West : « you exile ~ » (la condition porte sur le vote), « each player may discard their hand and draw seven cards ».
    if (/^you exile ~$/i.test(s)) {
      result.effects.push({ type: "exilerCeSort" });
      return true;
    }
    // Magister of Worth : « destroy all creatures other than ~ ».
    if ((m = /^destroy all (.+?) other than ~$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) return false;
      result.effects.push({ type: "destroyAll", filter, exceptSelf: true });
      return true;
    }
    // Capital Punishment : « each opponent sacrifices a creature of their choice for each death vote ».
    if ((m = /^each opponent (?:sacrifices an? (.+?) of their choice|(discards) a card) for each ([\w' ]+?) vote$/i.exec(s)) && options.includes(m[3]!.toLowerCase())) {
      const count: Amount = { q: { votes: m[3]!.toLowerCase() } };
      const filter = m[1] ? parsePermanentFilter(m[1]) : null;
      if (m[1] && !filter) return false;
      result.effects.push(filter ? { type: "sacrificeNombre", who: "opponents", filter, count } : { type: "defausseNombre", who: "opponents", count });
      return true;
    }
  }
  // Split Decision : « Choose target instant or sorcery spell. … counter the spell. … copy the spell. You may choose new targets for the copy. »
  if (/^(?:will of the council — )?choose target instant or sorcery spell$/i.test(s) && /\bvotes for\b/i.test(next(1))) {
    c.target({ label: "sort d'éphémère ou de rituel", spell: { types: ["instant", "sorcery"], notTypes: [] } });
    return true;
  }
  if (votes.length > 0 && result.targets.length === 1 && result.targets[0]!.spell) {
    if (/^counter the spell$/i.test(s)) {
      result.effects.push({ type: "counter", target: 0 });
      return true;
    }
    if (/^copy the spell$/i.test(s)) {
      const suite = /^you may choose new targets for the copy$/i;
      const nouvelles = suite.test(next(1));
      if (nouvelles) followUps.push(suite);
      result.effects.push({ type: "copyStackSpell", target: 0, times: 1, ...(nouvelles ? { newTargets: true } : {}) });
      return true;
    }
  }
  // « Whenever players finish voting, … » (Grudge Keeper, Erestor, Model of Unity).
  if ((m = /^(you and )?each opponent who voted for a choice you (voted|didn't vote) for (loses|creates|may) (.+)$/i.exec(s))) {
    const who: Who = { votants: /^voted$/i.test(m[2]!) ? "memes" : "autres", ...(m[1] ? { toi: true as const } : {}) };
    const pv = /^loses$/i.test(m[3]!) ? /^(\d+) life$/i.exec(m[4]!) : null;
    const jeton = /^creates$/i.test(m[3]!) ? /^an? (Treasure|Food|Clue) token$/i.exec(m[4]!) : null;
    const regard = /^may$/i.test(m[3]!) ? /^scry (\d+)$/i.exec(m[4]!) : null;
    if (pv) result.effects.push({ type: "life", who, amount: -parseInt(pv[1]!, 10) });
    else if (jeton) result.effects.push({ type: "namedToken", name: jeton[1]!, count: 1, tapped: false, who });
    else if (regard) result.effects.push({ type: "regardDeChacun", who, count: parseInt(regard[1]!, 10) });
    else return false;
    return true;
  }
  return false;
}

function lireDes(c: Lecture): boolean {
  const { result, s } = c;
  let m: RegExpExecArray | null;
  // « Roll two d6 and choose one result », « Roll three six-sided dice », « Roll X six-sided dice » (X du lanceur).
  if ((m = new RegExp(`^roll ${NUM} (?:d(\\d+)|(\\w+)-sided dice)( and choose one result)?$`, "i").exec(s))) {
    const n = amount(m[1]!);
    const faces = m[2] ? parseInt(m[2], 10) : NUMBER_WORDS[m[3]!.toLowerCase()];
    if (!faces || (m[4] && n !== 2) || n === 1) return false;
    result.effects.push({ type: "rollDie", sides: faces, count: n, ...(m[4] ? { choisir: true } : {}) });
    return true;
  }
  if (!result.effects.some((e) => e.type === "rollDie")) return false;
  // Non-Human Cannonball.
  if (/^~ deals X damage to you, where X is the result$/i.test(s)) {
    result.effects.push({ type: "damage", target: "you", amount: { q: { dieRoll: true } } });
    return true;
  }
  // Valiant Endeavor.
  if ((m = /^destroy each creature with power greater than or equal to (the result)$/i.exec(s))) {
    const filter = parsePermanentFilter("creature");
    if (!filter) return false;
    result.effects.push({ type: "destroyAll", filter, forceMin: { q: { dieRoll: true } } });
    return true;
  }
  return false;
}

/** Cartes reprises ou posées en nombre variable (608.2d : choisies à la résolution). */
function lireCartesEnNombre(c: Lecture): boolean {
  const { result } = c;
  const s = c.s.replace(/^then /i, "");
  let m: RegExpExecArray | null;
  const combien = (mot: string, ouX?: string): Amount | null => (/^x$/i.test(mot) ? (ouX ? quantityOf(ouX, -1) : null) : typeof amount(mot) === "number" ? amount(mot) : null);
  if ((m = new RegExp(`^(return|each player returns) (up to )?${NUM} (?:(\\w+) )?cards from (your|their) graveyard to (?:your|their) hand(?:, where X is (.+))?$`, "i").exec(s))) {
    const count = combien(m[3]!, m[6]);
    if (count === null || /^return$/i.test(m[1]!) !== /^your$/i.test(m[5]!) || (m[4] && !TYPES_CARTE.test(m[4]))) return false;
    result.effects.push({ type: "reprendreCartes", who: /^return$/i.test(m[1]!) ? "you" : "all", count, ...(m[2] ? { auPlus: true } : {}), ...(m[4] ? { types: [m[4].toLowerCase()] } : {}) });
    return true;
  }
  // Pair o' Dice Lost.
  if ((m = /^return any number of cards with total mana value (X|\d+) or less from your graveyard to your hand(?:, where X is (.+))?$/i.exec(s))) {
    const mvTotale = combien(m[1]!, m[2]);
    if (mvTotale === null) return false;
    result.effects.push({ type: "reprendreCartes", who: "you", count: "any", mvTotale });
    return true;
  }
  if ((m = new RegExp(`^you may put up to ${NUM} permanent cards from your hand onto the battlefield(?:, where X is (.+))?$`, "i").exec(s))) {
    const count = combien(m[1]!, m[2]);
    if (count === null) return false;
    result.effects.push({ type: "poserPermanents", who: "you", count });
    return true;
  }
  if ((m = /^reveal X (\w+) cards onto the battlefield, where X is (.+)$/i.exec(s)) && TYPES_CARTE.test(m[1]!)) {
    const count = quantityOf(m[2]!, -1);
    if (count === null) return false;
    result.effects.push({ type: "revelerJusquaNombre", mot: m[1]!.toLowerCase(), count });
    return true;
  }
  if ((m = new RegExp(`^return an? (\\w+) card from your graveyard to the battlefield with ${NUM} (\\+1/\\+1) counters? on it(?:, where X is (.+))?$`, "i").exec(s)) && TYPES_CARTE.test(m[1]!)) {
    const count = combien(m[2]!, m[4]);
    if (count === null) return false;
    result.effects.push({ type: "reanimerAvecMarqueurs", mot: m[1]!.toLowerCase(), kind: m[3]!, count });
    return true;
  }
  if ((m = new RegExp(`^take ${NUM} extra turns after this one, where X is (.+)$`, "i").exec(s)) && /^x$/i.test(m[1]!)) {
    const count = quantityOf(m[2]!, -1);
    if (count === null) return false;
    result.effects.push({ type: "extraTurn", who: "you", count });
    return true;
  }
  return false;
}

export function lireVotesDesSalles(c: Lecture): boolean {
  // Truth or Consequences : « Then choose an opponent at random. ~ deals 3 damage to that player … ».
  if (/^(?:then )?choose an opponent at random$/i.test(c.s) && /\bthat player\b/i.test(c.sentences[c.index + 1] ?? "")) {
    c.result.effects.push({ type: "adversaireAuHasard" });
    return true;
  }
  // Galadriel, Elven-Queen : le porteur de l'Anneau choisi par la tentation qui précède (701.54a).
  const porteur = /^(?:then )?(?:you )?put an? (\+1\/\+1|[a-z]+) counter on your Ring-bearer$/i.exec(c.s);
  if (porteur) {
    c.result.effects.push({ type: "marqueurPorteur", kind: porteur[1]!.toLowerCase(), count: 1 });
    return true;
  }
  return lirePortes(c) || lireVotes(c) || lireDes(c) || lireCartesEnNombre(c);
}
