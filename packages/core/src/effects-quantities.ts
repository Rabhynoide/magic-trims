/**
 * Quantités mises en facteur (deuxième brique de la lecture « grammaticale », après le sujet et les propositions).
 *
 * Une phrase dont la quantité est rejetée à la fin se lit en deux temps : la phrase sans la quantité, par les motifs
 * existants, puis la quantité, par les décomptes partagés (`countOf`, `quantityOf` de effects-variable.ts) :
 * - « Put a +1/+1 counter on target Shrine for each Shrine you control » (Go-Shintai of Boundless Vigor) :
 *   « Put a +1/+1 counter on target Shrine » (1 marqueur) × le nombre de Shrines ;
 * - « It gets +1/+0 until end of turn for each other attacking Goblin » (Goblin Rabblemaster) ;
 * - « … deals X damage to that player, where X is the number of cards in their hand » : X remplacé par la quantité.
 *
 * Le nombre de la phrase (« a », « 2 », « +1/+0 ») devient le multiplicateur (`times`) du décompte. La lecture n'est
 * gardée que si la phrase sans quantité est lue entière, et si exactement un nombre (ou tous les X) peut recevoir
 * la quantité : sinon la phrase reste non reconnue.
 */
import type { Amount, Effect, TargetSpec } from "./effects-types.js";
import { countOf, negate, quantityOf, thisWayOf } from "./effects-variable.js";
import { parseChezJoueur } from "./statics-decomptes.js";
import type { CountSpec } from "./statics.js";
import { NUMBER_WORDS } from "./text.js";

/** Lecture d'une phrase sans sa quantité (même carte, contexte neuf) : ses effets et ses cibles, ou `null`. */
type InnerParse = ((sentence: string, shiftTargets?: boolean) => { effects: Effect[]; targets: TargetSpec[] } | null) & { /** Le nombre de cibles des phrases d'avant (Biomantic Mastery : la cible ajoutée vient après). */ base?: () => number };

/**
 * Champ `Amount` (le nombre de l'effet) de chaque type d'effet qui en a un. Liste fermée : un champ `count: number`
 * (sacrifices, défausse, marqueurs sur l'objet de l'événement…) est lu ailleurs comme un nombre fixe et ne reçoit jamais de décompte.
 */
const AMOUNT_FIELD: Record<string, "count" | "amount" | "value"> = {
  draw: "count",
  counterAll: "count",
  playerCounters: "count",
  damage: "amount",
  damageCreaturesOf: "amount",
  damageGroup: "amount",
  life: "amount",
  token: "count",
  namedToken: "count",
  investigate: "count",
  discover: "count",
  bolster: "count",
  amass: "count",
  endure: "count",
  exileTop: "count",
  mill: "count",
  manaPer: "amount",
  manaCombo: "count",
  setLife: "value",
  twoPiles: "count",
  revealOpponentPicks: "count",
};

/** Multiplie un décompte par un nombre fixe (« 2 damage for each » : 2 × le décompte). */
export function times(per: Amount, n: number): Amount | null {
  if (n === 1) return per;
  if (per === "hand") return { q: { count: { kind: "hand" } }, times: n };
  if (typeof per !== "object") return null;
  if ("q" in per && per.plus) return null;
  return { ...per, times: (per.times ?? 1) * n };
}

/** Un nombre lu dans un effet, avec de quoi le remplacer par une quantité. */
export type Slot = { value: number | string; set: (a: Amount) => boolean };

export function slots(e: Effect): Slot[] {
  const r = e as Record<string, unknown>;
  const out: Slot[] = [];
  // Muzzio : « look at the top X cards of your library, where X is … ».
  if (e.type === "digPicks") {
    if (e.countX) out.push({ value: "X", set: (a) => (delete e.countX, (e.countAmount = a), true) });
    return out;
  }
  if (e.type === "counterTarget") {
    if (e.x === undefined) out.push({ value: e.count, set: (a) => ((e.x = a), typeof e.count !== "number" && (e.count = 1), true) });
    else out.push({ value: e.x as Amount as number | string, set: (a) => ((e.x = a), true) });
    return out;
  }
  if (e.type === "counterSelf") {
    if (e.times === undefined && e.count > 0) out.push({ value: 1, set: (a) => ((e.times = a), true) });
    // Siegfried : « put X +1/+1 counters on ~, where X is … » (le X lu comme `times`).
    else if (e.times === "X" && e.count === 1) out.push({ value: "X", set: (a) => ((e.times = a), true) });
    return out;
  }
  // Profane Transfusion : « create an X/X colorless Horror artifact creature token, where X is … ».
  if (e.type === "token" && e.sizeX === undefined && (e.token.power === "X" || e.token.toughness === "X")) out.push({ value: "X", set: (a) => ((e.sizeX = a), true) });
  // Felothar : « discard cards equal to its power ».
  if (e.type === "discardChoose") {
    if (!e.countEvent && !e.optional) out.push({ value: e.count, set: (a) => (lisibleAvantEffets(a) || (typeof a === "object" && "q" in a && "thisWay" in a.q && a.q.thisWay.to === "hand") ? ((e.countAmount = a), true) : false) });
    return out;
  }
  if (e.type === "devientEnPlus") {
    if (e.forme.base && "power" in e.forme.base && e.forme.base.power === "X" && e.xDe === undefined) out.push({ value: "X", set: (a) => {
          e.xDe = a;
          e.forme = { ...e.forme, base: { power: "quantité", toughness: "quantité" } };
          return true;
        } });
    return out;
  }
  if (e.type === "animate") {
    if (e.ptX && e.ptFrom === undefined) out.push({ value: "X", set: (a) => ((e.ptFrom = a), true) });
    return out;
  }
  // Jolrael, Mwonvuli Recluse : « creatures you control have base power and toughness X/X until end of turn, where X is … ».
  if (e.type === "setBasePT") {
    if (e.power === "X" || e.toughness === "X")
      out.push({
        value: "X",
        set: (a) => {
          if (e.power === "X") e.power = a;
          if (e.toughness === "X") e.toughness = a;
          return true;
        },
      });
    return out;
  }
  if (e.type === "pumpTarget" || e.type === "pumpSelf") {
    if (e.x) out.push({ value: e.x.amount as number | string, set: (a) => ((e.x!.amount = a), true) });
    return out;
  }
  // « that creature's controller » sans cible (le contrôleur de la créature de l'événement) ne reçoit pas de décompte : dans
  // « Whenever ~ blocks a creature, ~ deals damage to that creature's controller equal to … » (Meglonoth), « that creature »
  // est la créature bloquée, pas celle de l'événement.
  if (e.type === "damageGroup" && e.players === "eventController") return out;
  const k = AMOUNT_FIELD[e.type];
  const v = k ? r[k] : undefined;
  if (k && (typeof v === "number" || v === "X" || v === "-X")) out.push({ value: v, set: (a) => ((r[k] = a), true) });
  if (e.type === "grantAll" && !e.xFrom && (e.power === "X" || e.power === "-X" || e.toughness === "X" || e.toughness === "-X")) {
    out.push({ value: "X", set: (a) => ((e.xFrom = a), true) });
  }
  return out;
}

/** Une modification de force / endurance (« +1/+0 », « +2/+2 », « -1/-1 ») mise à l'échelle d'un décompte. */
export function scalePump(e: Effect, per: Amount): boolean {
  if (e.type !== "pumpTarget" && e.type !== "pumpSelf" && e.type !== "grantAll") return false;
  if (e.type !== "grantAll" && e.x) return false;
  const p = e.power ?? 0;
  const t = e.toughness ?? 0;
  if (typeof p !== "number" || typeof t !== "number" || (p === 0 && t === 0)) return false;
  const k = p !== 0 ? p : t;
  if ((p !== 0 && p !== k) || (t !== 0 && t !== k)) return false;
  const scaled = times(per, Math.abs(k));
  const amount = scaled && k < 0 ? negate(scaled) : scaled;
  if (!amount) return false;
  if (e.type === "grantAll") {
    e.power = p !== 0 ? "X" : 0;
    e.toughness = t !== 0 ? "X" : 0;
    e.xFrom = amount;
  } else {
    e.power = 0;
    e.toughness = 0;
    e.x = { amount, power: p !== 0, toughness: t !== 0 };
  }
  return true;
}

/** Plus aucun X du lanceur dans les effets (sinon la quantité n'a pas tout remplacé). */
export const hasSpellX = (effects: Effect[]) =>
  effects.some((e) => {
    const r = { ...e } as Record<string, unknown>;
    if (e.type === "grantAll" && e.xFrom) delete r.power, delete r.toughness;
    if (e.type === "token" && e.sizeX !== undefined) delete r.token;
    return /"-?X"/.test(JSON.stringify(r));
  });

/** Pronoms et possessifs d'un autre joueur : le décompte serait celui du lanceur, à tort. */
const OTHER_PLAYER = /\b(they|their|them|that player|its controller|its owner|each player|each opponent)\b/i;

/** « twice X », « five times X », « X plus 3 », « half X …, rounded up » : la phrase avec X seul, et la quantité à mettre à sa place. */
function calculSurX(s: string): { phrase: string; valeur: Amount } | null {
  let m: RegExpExecArray | null;
  if ((m = /\b(?:(twice)|(\w+) times) X\b/i.exec(s))) {
    const n = m[1] ? 2 : NUMBER_WORDS[m[2]!.toLowerCase()];
    return n ? { phrase: s.replace(m[0], "X"), valeur: { q: { xPaid: true }, times: n } } : null;
  }
  if ((m = /\bX plus (\w+)\b/i.exec(s))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? Number(m[1]);
    return Number.isInteger(n) ? { phrase: s.replace(m[0], "X"), valeur: { q: { xPaid: true }, plus: n } } : null;
  }
  if ((m = /\bhalf X\b(.*?),? rounded (up|down)\b/i.exec(s))) return { phrase: s.replace(m[0], `X${m[1]!}`), valeur: { q: { xPaid: true }, half: m[2]!.toLowerCase() as "up" | "down" } };
  return null;
}

/**
 * « S for each T » et « S, where X is Q » : la phrase S lue sans la quantité, puis la quantité mise à la place de son
 * nombre (ou de ses X). `lastTargetOffset` : nombre de cibles déjà lues dans la carte (les cibles de S viennent après).
 */
export function parseFactoredQuantity(s: string, inner: InnerParse): { effects: Effect[]; targets: TargetSpec[] } | null {
  let m: RegExpExecArray | null;
  // Sanguine Sacrament : « You gain twice X life » ; Vitalizing Cascade : « X plus 3 life » ; Banshee : « half X damage, rounded down » (107.1a) :
  // la phrase lue avec X, puis X remplacé par ce calcul sur le X payé.
  const calcul = !/\bwhere X\b/i.test(s) && (s.match(/\bX\b/g) ?? []).length === 1 ? calculSurX(s) : null;
  if (calcul) {
    const read = inner(calcul.phrase);
    const xs = read && !/"amount":"X"|"maxX"|"manaValueX"/.test(JSON.stringify(read.targets)) ? read.effects.flatMap(slots).filter((slot) => slot.value === "X" || slot.value === "-X") : [];
    // Debt to the Deathless : « loses two times X life » (X lu « -X » par la perte de vie) : le calcul est nié.
    const valeur = xs.length === 1 && xs[0]!.value === "-X" ? negate(calcul.valeur) : calcul.valeur;
    return read && valeur && xs.length === 1 && xs[0]!.set(valeur) && !hasSpellX(read.effects) ? read : null;
  }
  // « … equal to Q » : la même phrase avec X, puis « where X is Q » (« gain life equal to its power » = « gain X life, where X is its power »).
  if (/\bequal to\b/i.test(s) && !/\bX\b/.test(s)) {
    const x = equalToAsX(s);
    return x ? parseFactoredQuantity(x, inner) : null;
  }
  if ((m = /^(.+?),? where X is (.+)$/i.exec(s)) && /\bX\b/.test(m[1]!) && !/\bX\b/.test(m[2]!)) {
    const read = inner(m[1]!);
    // Une cible « with power X or less » ou « X target … » garderait le X payé au lieu de la quantité.
    if (!read || /"amount":"X"|"maxX"|"manaValueX"/.test(JSON.stringify(read.targets))) return null;
    // « counters on it », « its power », « that creature's power » : avec une cible dans la phrase, le pronom serait lu comme la cible
    // alors qu'il désigne souvent la source ou la créature de l'événement : pas lu.
    if (/\b(?:it|its|that creature's|their|his|her)\b/i.test(m[2]!) && read.targets.length > 0) return null;
    // Corpse Augur : « the number of creature cards in target player's graveyard » : la cible joueur est ajoutée à la lecture.
    let qText = m[2]!;
    let ofTarget: number | undefined;
    const tg = /^(the number of .*?cards? in )target (player|opponent)'s graveyard$/i.exec(qText);
    if (tg && read.targets.length === 0) {
      ofTarget = inner.base?.() ?? 0;
      read.targets.push(tg[2]!.toLowerCase() === "opponent" ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true });
      qText = `${tg[1]!}your graveyard`;
    }
    // Carpet of Flowers : « where X is the number of Islands target opponent controls » : la cible joueur est ajoutée à la lecture, le compte porte sur ses permanents.
    const owned = !tg && read.targets.length === 0 ? /^the number of (.+?) target (player|opponent) controls$/i.exec(qText) : null;
    // Le nom au pluriel (« Islands ») se lit au singulier pour `countOf` (« Island you control » : `perPermanent`).
    const per = owned ? countOf(`${owned[1]!.replace(/s$/i, "")} you control`) : null;
    // Gerrard Capashen, Tibalt : « the number of cards in target opponent's hand » : le même décompte, chez la cible ajoutée à la lecture.
    const chez = !tg && read.targets.length === 0 ? chezLaCible(qText) : null;
    let q: Amount | null;
    if (owned && per && typeof per === "object" && "perPermanent" in per && !per.all) {
      read.targets.push(owned[2]!.toLowerCase() === "opponent" ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true });
      q = { ...per, ofPlayer: inner.base?.() ?? 0 };
    } else if (chez && (!owned || !per)) {
      read.targets.push(chez.target);
      q = { q: { playerCount: { of: inner.base?.() ?? 0, count: chez.count } } };
    } else q = quantityOf(qText, read.targets.length - 1);
    // Mjölnir : « … to each opponent equal to the number of tapped creatures that opponent controls » : propre à chaque joueur touché.
    if (q && typeof q === "object" && "q" in q && "playerCount" in q.q && /\beach (?:opponent|player)\b/i.test(m[1]!)) {
      if (q.plus || q.half) return null;
      q = { perPlayer: { count: q.q.playerCount.count }, ...(q.times ? { times: q.times } : {}), ...(q.negative ? { negative: true } : {}) };
    }
    if (q && typeof q === "object" && "q" in q && "graveyard" in q.q && ofTarget !== undefined) q.q.graveyard.of = ofTarget;
    else if (ofTarget !== undefined) return null;
    if (!q || (typeof q === "object" && "perPermanent" in q && q.ofPlayer === undefined && OTHER_PLAYER.test(m[2]!))) return null;
    let n = 0;
    for (const e of read.effects) {
      for (const slot of slots(e)) {
        if (slot.value === "X") n += slot.set(q) ? 1 : 0;
        else if (slot.value === "-X") {
          const neg = negate(q);
          n += neg && slot.set(neg) ? 1 : 0;
        }
      }
    }
    return n > 0 && !hasSpellX(read.effects) ? read : null;
  }
  // Gerrard Capashen : « you gain 1 life for each card in target opponent's hand ».
  if ((m = /^(.+?) for each (.+)$/i.exec(s)) && !/\bX\b/.test(s) && !OTHER_PLAYER.test(m[1]!) && !/\btarget\b/i.test(m[1]!)) {
    const chez = /'s (?:hand|graveyard|library)$/i.test(m[2]!) ? chezLaCible(m[2]!) : null;
    const read = chez ? inner(m[1]!, false) : null;
    if (chez && read && read.effects.length === 1 && read.targets.length === 0) {
      read.targets.push(chez.target);
      const numeric = slots(read.effects[0]!).filter((slot) => typeof slot.value === "number" && slot.value > 0);
      const scaled = numeric.length === 1 ? times({ q: { playerCount: { of: inner.base?.() ?? 0, count: chez.count } } }, numeric[0]!.value as number) : null;
      if (scaled && numeric[0]!.set(scaled)) return read;
    }
  }
  // Borrowing 100,000 Arrows : « Draw a card for each tapped creature target opponent controls ».
  if ((m = /^(.+?) for each (.+?) (another )?target (player|opponent) controls$/i.exec(s)) && !/\bX\b/.test(s) && !OTHER_PLAYER.test(m[1]!) && !/\btarget\b|\banother$/i.test(m[2]!)) {
    const per = countOf(`${m[2]!} you control`);
    if (!per || typeof per !== "object" || !("perPermanent" in per) || per.all) return null;
    const read = inner(m[1]!, false);
    if (!read || read.effects.length !== 1) return null;
    const index = read.targets.length + (inner.base?.() ?? 0);
    read.targets.push({ label: m[4]!.toLowerCase() === "opponent" ? "adversaire" : "joueur", player: true, ...(m[4]!.toLowerCase() === "opponent" ? { opponent: true } : {}), ...(m[3] ? { otherThanPrevious: true } : {}) });
    const numeric = slots(read.effects[0]!).filter((slot) => typeof slot.value === "number" && slot.value !== 0);
    if (numeric.length !== 1 || (numeric[0]!.value as number) < 0) return null;
    const scaled = times({ ...per, ofPlayer: index }, numeric[0]!.value as number);
    return scaled && numeric[0]!.set(scaled) ? read : null;
  }
  // Nissa, Ascended Animist : « creatures you control get +1/+1 for each Forest you control and gain trample » = « … get +1/+1 and gain trample for each Forest you control ».
  if ((m = /^(.+?) for each (.+?) and (gains?|has|have) ([a-z]+(?:, [a-z]+)*(?:,? and [a-z]+)?)$/i.exec(s)) && !/\bX\b/.test(s) && !countOf(`${m[2]!} and ${m[3]!} ${m[4]!}`) && countOf(m[2]!)) {
    return parseFactoredQuantity(`${m[1]!} and ${m[3]!} ${m[4]!} for each ${m[2]!}`, inner);
  }
  // Dark Salvation : « … for each Zombie that player controls » : les permanents du joueur désigné plus tôt (relié par `bindThatPlayer`).
  const thatPlayer = (m = /^(.+?) for each (.+?) that player controls$/i.exec(s)) && !/\bX\b/.test(s) ? [m[1]!, `${m[2]!} you control`] : null;
  if (thatPlayer) m = [s, thatPlayer[0], thatPlayer[1]] as unknown as RegExpExecArray;
  if ((thatPlayer || (m = /^(.+?) for each (.+)$/i.exec(s))) && !/\bX\b/.test(s) && !/\bfor each\b/i.test(m![2]!) && !OTHER_PLAYER.test(m![2]!)) {
    let per = countOf(m![2]!);
    if (per && thatPlayer) {
      if (typeof per !== "object" || !("perPermanent" in per)) return null;
      per = { ...per, ofPlayer: "event" };
    }
    if (!per) return null;
    const read = inner(m![1]!, !!thatPlayer);
    if (!read || read.effects.length !== 1) return null;
    // « for each creature blocking it » désigne la source : pas lu quand la phrase a une cible.
    if (/\b(?:it|its)\b/i.test(m![2]!) && read.targets.length > 0) return null;
    const e = read.effects[0]!;
    if (scalePump(e, per)) return read;
    const numeric = slots(e).filter((slot) => typeof slot.value === "number" && slot.value !== 0);
    if (numeric.length !== 1) return null;
    const v = numeric[0]!.value as number;
    const scaled = times(per, Math.abs(v));
    const amount = scaled && v < 0 ? negate(scaled) : scaled;
    return amount && numeric[0]!.set(amount) ? read : null;
  }
  return null;
}

/** Les quantités que `drawFirstCount` sait lire avant les effets (choix faits au début de la résolution : cartes regardées, défausse). */
export function lisibleAvantEffets(a: Amount): boolean {
  if (typeof a !== "object") return typeof a === "number" || a === "X";
  if ("perPermanent" in a) return a.ofPlayer === undefined;
  if (!("q" in a)) return false;
  if ("stat" in a.q) return typeof a.q.of !== "number";
  return /^(?:count|playersMoreLands|party|snowSpent|symbolsSpent|originSpent|colorsSpent|manaSpentOnSource|sacrificed|counters|greatest)$/.test(Object.keys(a.q)[0]!);
}

/** « … target player controls », « … in target opponent's hand » : le joueur ciblé et le décompte (écrit pour « you ») à évaluer chez lui. */
function chezLaCible(text: string): { target: TargetSpec; count: CountSpec } | null {
  const m = /\btarget (player|opponent)(?: controls\b|'s (?:hand|graveyard|library)\b| this turn$)/i.exec(text);
  if (!m || (text.match(/\btarget\b/gi) ?? []).length > 1) return null;
  const chez = text.replace(/\btarget (?:player|opponent)\b/i, "that player");
  const count = parseChezJoueur(chez) ?? null;
  if (!count) return null;
  return { target: m[1]!.toLowerCase() === "opponent" ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true }, count };
}

/**
 * Une phrase entière restée non lue (avec son point, son mot de capacité, son « Then ») : sa quantité en facteur,
 * ou `null`. Une condition de tête (« If you do, … ») renvoie aux phrases d'avant : pas relue hors contexte.
 */
export function parseFactoredSentence(sentence: string, inner: InnerParse): { effects: Effect[]; targets: TargetSpec[] } | null {
  const s = sentence
    .trim()
    .replace(/\.$/, "")
    .replace(/^[A-Z][\w' ]*? — /, "")
    .replace(/^then,? /i, "");
  // « For each creature card milled this way, create a 2/2 … token » = « Create a 2/2 … token for each creature card milled this way ».
  const each = /^for each (.+?), (.+)$/i.exec(s);
  // Bladewing, Deathless Tyrant : « For each creature card in your graveyard, create a 2/2 … token with menace ».
  // Murmuration : « For each spell you've cast this turn, create … » ; Endless Ranks of HYDRA : « For each opponent, you create … » (un décompte connu,
  // tant que l'effet ne renvoie pas au joueur compté : « tapped and attacking that player », Adeline).
  const eachCreate =
    each &&
    /^(?:you )?create\b/i.test(each[2]!) &&
    (/^(?:[a-z-]+ )*(?:creature|permanent|land|artifact|enchantment)(?: card)?s? (?:in your graveyard|you control)$/i.test(each[1]!) ||
      (/^(?:spells? you've cast this turn|opponents?(?: you have| you attacked this turn)?)$/i.test(each[1]!) && !/\b(?:that (?:player|opponent)|they|their|them)\b/i.test(each[2]!)));
  // Great Unclean One : « for each opponent who has less life than you, create … » ; Eumidian Hatchery : « for each hatchling counter on it, create … » :
  // tout décompte lu, tant que l'effet ne renvoie pas à l'objet ou au joueur compté (« a token that's a copy of it », « attached to that Rat »).
  const eachKnown = each && !eachCreate && /^(?:you )?create\b/i.test(each[2]!) && !/^(?:opponents?|players?)$/i.test(each[1]!) && !/\b(?:that|those|it|its|them|they|their)\b/i.test(each[2]!.replace(/"[^"]*"/g, "")) && !!countOf(each[1]!);
  // Refurbished Familiar : « each opponent discards a card. For each opponent who can't, you draw a card. »
  if (each && (/^opponents? who can't$/i.test(each[1]!) || eachCreate || eachKnown || thisWayOf(each[1]!) || /^(?:coin )?flip you win$/i.test(each[1]!))) return parseFactoredQuantity(`${each[2]!} for each ${each[1]!}`, inner);
  if (/^(?:if|when|whenever|otherwise|as long as|unless|for each|each time)\b/i.test(s)) return null;
  return parseFactoredQuantity(s, inner);
}

/** Tournures « equal to » ramenées à « X …, where X is … » (le nombre de l'effet est la quantité). `null` si aucune ne s'applique. */
export function equalToAsX(s: string): string | null {
  const rules: [RegExp, (m: RegExpExecArray) => string][] = [
    // « you gain life equal to its mana value », « each opponent loses life equal to … ».
    [/^(.*?\b(?:gain|gains|lose|loses)) life equal to (.+)$/i, (m) => `${m[1]} X life, where X is ${m[2]}`],
    // « ~ deals damage equal to its power to target creature », « … deals damage to any target equal to … ».
    [/^(.*?\bdeals?) damage equal to (.+?) to ((?:any|another|each|target|that|its|you\b).+)$/i, (m) => `${m[1]} X damage to ${m[3]}, where X is ${ownStat(m[1]!, m[2]!)}`],
    [/^(.*?\bdeals?) damage to (.+?) equal to (.+)$/i, (m) => `${m[1]} X damage to ${m[2]}, where X is ${ownStat(m[1]!, m[3]!)}`],
    // « draw cards equal to … », « target player mills cards equal to … ».
    [/^(.*?\b(?:draw|draws|mill|mills|discard|discards)) cards equal to (.+)$/i, (m) => `${m[1]} X cards, where X is ${m[2]}`],
    // « create a number of 1/1 white Soldier creature tokens equal to … ».
    [/^(.*?\b(?:create|creates)) a number of (.+? tokens?(?: named [A-Z][\w' -]*?)?(?: with [a-z, ]+?)?) equal to (.+)$/i, (m) => `${m[1]} X ${m[2]}, where X is ${m[3]}`],
    // First Responder : « put a number of +1/+1 counters equal to that creature's power on this creature ».
    [/^(.*?\b(?:put|puts)) a number of (\S+ counters) equal to (.+?) on (~|target .+)$/i, (m) => `${m[1]} X ${m[2]} on ${m[4]}, where X is ${m[3]}`],
    // « put a number of +1/+1 counters on it equal to … ».
    [/^(.*?\b(?:put|puts)) a number of (.+? counters) on (.+?) equal to (.+)$/i, (m) => `${m[1]} X ${m[2]} on ${m[3]}, where X is ${m[4]}`],
  ];
  for (const [re, make] of rules) {
    const m = re.exec(s);
    if (!m) continue;
    // Un calcul (« plus », « minus », « half », « twice ») seulement si la quantité entière se lit.
    const last = m[m.length - 1]!;
    if (!/\b(?:rather than|instead|the difference|the result)\b/i.test(last) && (!/\b(?:plus|minus|half|twice)\b(?! its (?:power|toughness)$)/i.test(last) || quantityOf(last, -1))) return make(m);
  }
  return null;
}

/** « ~ deals damage equal to its power » : « its » est la source qui inflige les blessures (« ~'s power »). */
function ownStat(subject: string, q: string): string {
  // Heliophial, Shrine of Burning Rage : « It deals damage equal to the number of charge counters on it to any target » : la source elle-même.
  if (/^(?:then )?(?:~|it|this [a-z]+) deals?$/i.test(subject.trim()) && /^the number of \w+ counters on it$/i.test(q.trim())) return q.trim().replace(/it$/i, "~");
  const m = /^(twice )?its (power|toughness)$/i.exec(q.trim());
  return m && /^(?:~|this [a-z]+) deals?$/i.test(subject.trim()) ? `${m[1] ?? ""}~'s ${m[2]!.toLowerCase()}` : q;
}
