/**
 * La défausse (701.9) : ce que les autres lecteurs ne lisent pas, en dernier recours
 *
 * Trois entrées, qui ne changent jamais une lecture existante :
 *   - `relireDefausse` (texte entier) : la même chose dite autrement (`REECRITURES`), relue par tous les lecteurs ;
 *   - `lireDefausse` (une phrase, avec les effets d'avant) : « each player may discard … », « each opponent who didn't discard … this way »,
 *     « reveals N cards from their hand », « you choose two cards from it », « discards all X cards », « if the discarded card was … » ;
 *   - `corpsDefausse` (corps d'un déclencheur) : « you may sacrifice X or discard Y. If you do, … » et les corps dont chaque « may » est porté par un effet.
 * Un filtre de carte passe par `filtreDeCarte`, un nombre par `nombre`.
 */
import { corpsPeutPayer } from "./peut-payer.js";
import { parseSpellEffects } from "../effects.js";
import { parsePermanentFilter, playerTarget } from "../effects-filters.js";
import type { ChoixDansLaMain } from "../effects-types-effets-18.js";
import type { Amount, Defausseurs } from "../effects-types-quantites.js";
import type { Effect, PermanentFilter, SpellEffects, TargetSpec, Who } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import type { Lecture } from "./contexte.js";

type Lire = (texte: string) => SpellEffects;
type Lu = { targets: TargetSpec[]; effects: Effect[] };

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);

const nombre = (mot: string): Amount | null => {
  const m = mot.trim().toLowerCase();
  if (m === "a" || m === "an" || m === "one" || m === "another") return 1;
  if (m === "x") return "X";
  if (m === "that many") return "event";
  return NUMBER_WORDS[m] ?? (/^\d+$/.test(m) ? parseInt(m, 10) : null);
};

/** « nonland », « creature or battle », « multicolored », « Trap », « land card with … » : le filtre d'une carte en main ; `undefined` : toute carte ; `null` : non compris. */
export function filtreDeCarte(texte: string): PermanentFilter | undefined | null {
  const t = texte.trim().replace(/,(?= non)/g, "");
  if (t === "") return undefined;
  if (/^(?:multicolored|monocolored)$/i.test(t)) return { types: [], notTypes: [], [t.toLowerCase()]: true };
  // « all Trap cards », « a Goblin card » : le sous-type seul ; un piège est un éphémère, une carte tribale n'est pas une créature (205.3, 308.2).
  if (/^[A-Z][a-z]+$/.test(t)) return { types: [], notTypes: [], subtype: t };
  // « white » seul : une carte de cette couleur.
  const f = parsePermanentFilter(t) ?? (/^[a-z]+$/i.test(t) ? parsePermanentFilter(`${t} permanent`) : null);
  if (!f) return null;
  // Une carte de permanent n'est ni un éphémère ni un rituel (110.4a).
  return { ...f, ...(/\bpermanent$/i.test(t) ? { notTypes: [...new Set([...f.notTypes, "instant", "sorcery"])] } : {}) };
}

const N = "(?:an?|another|one|two|three|four|five|six|seven|X|that many|\\d+)";

/** « a nonland card », « two cards », « X creature cards », « a nonland card with mana value 3 or less ». */
function lireChoix(texte: string): ChoixDansLaMain | null {
  const m = new RegExp(`^(${N}|up to ${N}) (?:(.+?) )?cards?(?: with mana value (\\d+|X) or (less|greater))?$`, "i").exec(texte.trim());
  if (!m) return null;
  const n = nombre(m[1]!.replace(/^up to /i, ""));
  const filtre = filtreDeCarte(m[2] ?? "");
  if (n === null || filtre === null) return null;
  const f: PermanentFilter | undefined = m[3] && !/^x$/i.test(m[3]) ? { ...(filtre ?? { types: [], notTypes: [] }), [/^less$/i.test(m[4]!) ? "maxManaValue" : "minManaValue"]: parseInt(m[3], 10) } : filtre;
  if (m[3] && /^x$/i.test(m[3]) && !/^less$/i.test(m[4]!)) return null;
  return { ...(f ? { filtre: f } : {}), ...(m[3] && /^x$/i.test(m[3]) ? { valeurMax: "X" } : {}), nombre: n };
}

type Reecriture = [RegExp, string | ((...a: string[]) => string)];
const MAIN = "(?:their|your) hand";

/** Le texte entier, dit comme les lecteurs l'attendent. */
const REECRITURES: Reecriture[] = [
  [/\ball (?:the )?cards (?:in|from) (their|your) hand\b/gi, "$1 hand"],
  // Rules of Acquisition : après « target … an opponent controls », c'est le contrôleur de la cible, pas le joueur d'un événement.
  [/(?<!an opponent controls\. )\bthat opponent (discards|loses|draws|reveals)\b/gi, "that player $1"],
  // « …, then draws that many cards » : une seule phrase, gardée entière par le découpage.
  [new RegExp(`\\b(discards?) (any number of (?:[a-z]+ )?cards|${MAIN})(?:,? then|\\.? Then|\\.)? (you )?(draws?) that many cards( plus one)?(?=[.,]|$)`, "gi"), (_, d, quoi, _toi, _p, plus = "") => `${d} ${quoi} to redraw${plus}`],
  // Every Hope Shall Vanish, River's Grasp : trois propositions, une action sur la main révélée.
  [/\b(reveals?) their hand, you choose ([^.,]+?) from it,? (?:and|then) (?:that player|they) discards? (?:that card|those cards)\b/gi, "$1 their hand and discards $2 of your choice"],
  [/\bLook at ([^.]+?)'s hand and choose ([^.]+?) from it(, where X is [^.]+)?\. (?:That|The) player discards (?:that card|those cards)\b/gi, (_, qui, quoi, x = "") => `Look at ${qui}'s hand. You choose ${quoi} from it${x}. That player discards those cards`],
  [/\bchoose from it (an? (?:[^.]+? )?card(?: with [^.]+?)?) and (an? (?:[^.]+? )?card(?: with [^.]+?)?)\./gi, "choose $1 and $2 from it."],
  [/\b(reveals? their hand) and you choose ([^.,]+? of that color) from it\. That player discards that card\b/gi, "$1 and discards $2 of your choice"],
  // « You choose a nonlegendary, nonland card from it. They discard that card. »
  [/\bThey discard (it|that card|those cards)\b/g, (_, x) => `That player discards ${x === "it" ? "that card" : x}`],
  [/\bIf you do, they discard (?:it|that card)\b/gi, "If you do, that player discards that card"],
  // Azula, Mog : « Then you get … », « Each player who discarded a card this way draws a card ».
  // Gruesome Discovery : « Morbid — If …, instead … » porte sur la ligne d'avant.
  [/\n(?:[A-Z][\w' -]* — )?(?=If )/g, " "],
  [/^Choose a color\.\s+(?=[^.]*\bthat color\b)/i, "Choose a color, then "],
  [/^Until end of turn, ~ becomes the color of your choice and gains hexproof from that color\.?$/i, "Choose a color, then ~ becomes that color until end of turn. ~ gains hexproof from that color until end of turn."],
  [/^(~ gets \S+) and (becomes the color of your choice until end of turn)\.?$/i, "$1 until end of turn. ~ $2."],
  [/\bprotection from (\w+) and from (\w+)\b/gi, "protection from $1 and protection from $2"],
  [/\bgains (\w+) and (protection from \w+) and (protection from \w+)\b/gi, "gains $1, $2, and $3"],
  [/^put (an? \S+ counter or an? \S+ counter) on\b/i, "Put your choice of $1 on"],
  [/\b(each opponent) also (discards)\b/gi, "$1 $2"],
  [/\bThen if any player pays ((?:\{[^}]+\})+), /gi, (_, prix) => `Any player may pay ${prix!}. If a player does, `],
  [/\b(you may discard [^.]+\. )When you discard (?:a card|one or more cards) this way, /gi, "$1When you do, "],
  [/\bWhen you do, ~ deals twice that much damage to (target [^.]+)/gi, "When you do, ~ deals damage equal to twice the number of cards discarded this way to $1"],
  [/\bmill (\w+ cards?), draw (\w+ cards?), then (?=discard)/gi, "mill $1. Draw $2. "],
  [/\bfor each time it was kicked\b/gi, "for each time ~ was kicked"],
  // Sonic Shrieker : « any target » : seulement si c'est un joueur qui a reçu les blessures.
  [/\bIf a player is dealt damage this way, they (discard) /gi, "Each player dealt damage this way $1s "],
  // Skullknocker Ogre, Curse of Chaos.
  [/\bIf the player does, /gi, "If they do, "],
  // Witch-king of Angmar.
  [/\bTap (?:him|her)\b/g, "Tap ~"],
  // « that card » : la carte que la phrase d'avant a fait défausser (jamais une carte seulement révélée : Erratic Mutation).
  [/\bthat card's (mana value|power|toughness)\b/gi, (tout: string, valeur: string, rang: string, texte: string) => (/\bdiscard/i.test(texte.slice(0, Number(rang))) ? `the ${valeur} of the card discarded this way` : tout)],
  [/\bthe total mana value of the discarded cards\b/gi, "the total mana value of cards discarded this way"],
  [/\bthe number of card types the discarded card has\b/gi, "the number of card types of the card discarded this way"],
  [/^(~ deals damage) equal to ([^.]+?) to (each of up to X target [^.]+?)\.?$/i, "$1 to $3 equal to $2"],
  [/^Choose (target player)\. They may\b/i, "$1 may"],
  [/\bThen they draw a card for each card discarded this way\b/gi, "That player draws a card for each card discarded this way"],
  // Mangara's Blessing : le gain de vie n'est pas retardé.
  [/^(you gain \d+ life), and you (return ~ from your graveyard to your hand at the beginning of the next end step)\b/i, (_, a, b) => `${a!}. ${cap(b!)}`],
  [/^return it to your hand\.?$/i, "Return ~ from your graveyard to your hand"],
  [/^you gain (\d+) life and you may draw a card\.?$/i, "you gain $1 life. You may draw a card"],
  [/^exile it from their graveyard with an? (\w+) counter on it\.?$/i, "Exile that card with a $1 counter on it"],
  // Zoyowa, Osseous Sticktwister, Professor Onyx (118.12a : le paiement, puis la sanction de ceux qui n'ont pas payé).
  [/\bEach opponent may ((?:discard|sacrifice) [^.]+?)\. (?:Then )?~ deals ([^.]+?) to each opponent who didn't(?: sacrifice a permanent or discard a card this way)?\./gi, (_, a, d) => `For each opponent, ~ deals ${d!} to that player unless they ${a!.replace(/ of their choice\b/gi, "")}.`],
  [/\bEach opponent may (discard a card)\. If they don't, they lose (\d+) life\. Repeat this process (\w+) more times\.?/gi, (_, a, pv, fois) => Array.from({ length: (NUMBER_WORDS[fois!.toLowerCase()] ?? 0) + 1 }, () => `Each opponent loses ${pv!} life unless they ${a!}.`).join(" ")],
  // Skull Raid (la cible, puis la différence).
  [/\bIf fewer than two cards were discarded this way, you draw cards equal to the difference\b/i, "Draw cards equal to two minus the number of cards discarded this way"],
  [/\bto each player equal to 3 minus the number of cards they discarded this way\b/i, "to each player equal to three minus the number of cards they discarded this way"],
  // Noxious Vapors, Monomania, Breakthrough.
  [/\b(chooses?) one card of each color from it, then discards all other nonland cards\b/i, "keeps one card of each color and discards the other nonland cards"],
  [new RegExp(`\\bchooses? (${N}) cards? in (?:their|your) hand and discards? the rest\\b`, "gi"), "keeps $1 cards and discards the rest"],
  [/, then keeps (\w+) cards and discards the rest\b/gi, ". You keeps $1 cards and discards the rest"],
  // Krovikan Sorcerer, Soldevi Sage, Casting of Bones ; Sindbad, Fa'adiyah Seer.
  [/\b(draw (?:two|three|four) cards), then discard one of them\b/gi, "$1. Discard one of the drawn cards"],
  [/\bdraw a card and reveal it\. If it isn't a land card, discard it\b/gi, "draw a card. Reveal the drawn card and discard it unless it's a land"],
  // « If you discard a creature card this way » : la même condition que « if a creature card is discarded this way » dite de toi.
  [/\bif (?:you|that player|the player) discards? (an? (?:[a-z]+ (?:or [a-z]+ )?)?card) this way\b/gi, "if $1 was discarded this way"],
  [/\bif the discarded card was an? ((?:[a-zA-Z]+ )?card)\b/gi, "if a $1 was discarded this way"],
  [/\bif the discarded card wasn't an? (creature|land|artifact) card\b/gi, "if a non$1 card was discarded this way"],
  // Highway Robbery : « If you do, draw two cards. » garde le même sens après un paiement au choix.
  [/\bdiscard a card unless they put\b/gi, "discards a card unless they put"],
];

/** Les phrases de la forme « You may discard … or … . If you do, … » : un paiement proposé pendant la résolution (`corpsPeutPayer`). */
const RE_PAIEMENT = /^(?:[^"]*?(?:\. |, then ))?(?:you|that player|they|any player|that attacking player) may (?:discard|sacrifice|pay)\b/i;

/** Le texte réécrit par les règles ci-dessus. */
export const reecrireDefausse = (texte: string): string => REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);

export function relireDefausse(texte: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/•/.test(texte)) return null;
  const t = selfToTilde(texte, cardName).trim().replace(/^Then /, "");
  const reecrit = reecrireDefausse(t);
  if (reecrit !== t) {
    const lu = lire(reecrit);
    // Necromantic Summons : la créature est déjà arrivée ; ce n'est pas le sort d'un événement.
    if (complet(lu) && !lu.effects.some((e) => e.type === "eventSpellEntersCounter")) return lu;
  }
  if (/\bdiscard/i.test(reecrit) && RE_PAIEMENT.test(reecrit)) {
    const lu = corpsPeutPayer(reecrit);
    if (lu && complet(lu)) return lu;
  }
  return null;
}

/** Le corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas ; chaque « may » du texte doit être porté par un effet. */
export function corpsDefausse(texte: string): SpellEffects | null {
  if (!/\bdiscard|\bexiled with ~/i.test(texte)) return null;
  const lu = parseSpellEffects(cap(texte.trim()), "~");
  if (!complet(lu)) return null;
  const mays = (texte.replace(/"[^"]*"/g, "").match(/\bmay\b/gi) ?? []).length;
  return mays <= lu.effects.filter(porteLeMay).length ? lu : null;
}

const porteLeMay = (e: Effect): boolean =>
  (e.type === "mayPayCost" && !e.obligatoire) || (e.type === "peutDefausser" && (!!e.jusqua || e.nombre === "main" || e.piocheAutant === undefined)) || (e.type === "choisirDansLaMain" && !!e.facultatif) || (e.type === "discardChoose" && !!e.optional) || (e.type === "deplacerDefaussees" && !!e.facultatif) || (e.type === "discardHandDraw" && !!e.optional) || e.type === "peut" || e.type === "castFree" || e.type === "chacunSauf";

/** « each opponent who didn't discard two nonland cards this way » : ces joueurs. */
function lireDefausseurs(texte: string): Defausseurs | null {
  const m = new RegExp(`^(player|opponent|of those opponents) who (discarded|didn't discard|didn't) ?(.*?)(?: this way)?$`, "i").exec(texte.trim());
  if (!m) return null;
  const base = { ...(/^player$/i.test(m[1]!) ? {} : { adversaires: true as const }), ...(/^didn't/i.test(m[2]!) ? { not: true as const } : {}) };
  if (/^their hand$/i.test(m[3]!)) return { defausseurs: { ...base, main: true } };
  if (/^a card with the greatest mana value among cards discarded$/i.test(m[3]!)) return { defausseurs: { ...base, plusGrande: true } };
  if (/^a card that shares a card type with the card you discarded$/i.test(m[3]!)) return { defausseurs: { ...base, typeCommun: true } };
  const c = lireChoix(m[3]! === "" ? "a card" : m[3]!);
  if (!c || typeof c.nombre !== "number" || c.valeurMax !== undefined) return null;
  return { defausseurs: { ...base, ...(c.filtre ? { filtre: c.filtre } : {}), ...(c.nombre > 1 ? { moins: c.nombre } : {}) } };
}

/** Remplace, partout dans ces effets, un joueur par un autre. */
function remplacerQui(effets: Effect[], de: (w: Who) => boolean, par: Who): number {
  let n = 0;
  for (const e of effets as (Effect & { who?: Who })[]) if (e.who !== undefined && de(e.who)) { e.who = par; n++; }
  return n;
}

const dernierRang = (cibles: TargetSpec[], ok: (t: TargetSpec) => boolean): number => cibles.map(ok).lastIndexOf(true);

const QUI: [RegExp, Who][] = [
  [/^you$/i, "you"],
  [/^each player$/i, "all"],
  [/^each opponent$/i, "opponents"],
  [/^defending player$/i, "defending"],
  [/^(?:that player|they)$/i, "event"],
];

/** Une phrase que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireDefausse(c: Lecture, phrase: string, lire: (texte: string) => Lu | null): boolean {
  const { result, target, sentences, followUps } = c;
  if (/["•]/.test(phrase)) return false;
  let m: RegExpExecArray | null;
  const avant = result.effects.at(-1);
  const suivantes = sentences.slice(sentences.indexOf(c.sentence) + 1).map((p) => p.trim().replace(/\.$/, ""));
  const ajouter = (lu: Lu, ifPaid?: boolean): true => {
    result.targets.push(...lu.targets.slice(result.targets.length));
    if (ifPaid !== undefined) for (const e of lu.effects) e.ifPaid = ifPaid;
    result.effects.push(...lu.effects);
    return true;
  };
  /** Le joueur dit par ces mots ; une nouvelle cible au besoin. « that player » : la cible d'avant, sinon le joueur de l'événement. */
  const joueur = (mots: string): Who | null => {
    if (/^target (?:player|opponent)$/i.test(mots)) return { target: target(playerTarget(mots)) };
    if (/^(?:that player|they)$/i.test(mots)) {
      const rang = dernierRang(result.targets, (t) => !!t.player);
      if (rang >= 0) return result.targets[rang]!.permanent ? { controllerOf: rang } : { target: rang };
      const memes = [...result.effects].reverse().find((e) => "who" in e && e.who !== undefined) as { who?: Who } | undefined;
      return memes?.who === "all" || memes?.who === "opponents" ? null : "event";
    }
    if (/^(?:its|that (?:creature|permanent|spell)'s) controller$/i.test(mots)) {
      const rang = dernierRang(result.targets, (t) => !t.player);
      return rang >= 0 ? { controllerOf: rang } : null;
    }
    return QUI.find(([re]) => re.test(mots))?.[1] ?? null;
  };
  const DEFAUSSE = /^(?:that player|the player|they|those players) discards? (?:that card|those cards|them|it)$/i;

  // « If COND, target player reveals their hand and discards … » : la condition, lue sur une phrase connue, est portée par chaque effet (608.2c) ;
  // Devour Intellect, Gruesome Discovery : « If COND, instead … » : la phrase d'avant n'a lieu que si elle est fausse.
  if ((m = /^if (?!(?:you|they|that player|the player|a player) (?:do|don't|does|doesn't),)([^,]+), (instead )?(.+)$/i.exec(phrase)) && /\bdiscards?\b/i.test(m[3]!) && !(/^a player is dealt damage this way$/i.test(m[1]!) && /^(?:they|that player)\b/i.test(m[3]!))) {
    const essai = lire(`If ${m[1]!}, you gain 1 life`);
    if (essai?.effects.length !== 1) return false;
    const cond = structuredClone(essai.effects[0]) as unknown as Record<string, unknown>;
    for (const cle of ["type", "who", "amount"]) delete cond[cle];
    if (Object.keys(cond).length === 0) return false;
    if (m[2] && (Object.keys(cond).some((k) => !/^(?:ifCond|condNote|ifManaSpent)$/.test(k)) || !("ifCond" in cond || "ifManaSpent" in cond) || !avant)) return false;
    const lu = lire(cap(m[3]!));
    if (!lu || lu.effects.some((e) => Object.keys(cond).some((k) => k in e))) return false;
    if (m[2]) {
      Object.assign(avant!, "condNote" in cond ? { ...cond, condNon: true } : "ifCond" in cond ? { ifCond: { kind: "not", cond: cond.ifCond } } : { ifManaSpent: { ...(cond.ifManaSpent as object), not: true } });
    }
    for (const e of lu.effects) Object.assign(e, structuredClone(cond));
    return ajouter(lu);
  }
  // « That player or that planeswalker's controller discards two cards » (Blightning) : la cible, ou le contrôleur de la cible.
  if ((m = /^that player or that planeswalker's controller (discards? .+|draws? .+|loses? .+)$/i.exec(phrase))) {
    const rang = dernierRang(result.targets, (t) => !!t.player || !!t.permanent);
    const lu = rang >= 0 ? lire(`That player ${m[1]!}`) : null;
    if (!lu || remplacerQui(lu.effects, () => true, { controllerOf: rang }) !== lu.effects.length) return false;
    return ajouter(lu);
  }
  // Skull Rend : « Those players each discard two cards at random. »
  if ((m = /^those players each (discard|draw|lose) (.+)$/i.exec(phrase))) {
    const rang = result.targets.findIndex((t) => !!t.player);
    const lu = rang >= 0 ? lire(`That player ${m[1]!}s ${m[2]!}`) : null;
    if (!lu || remplacerQui(lu.effects, () => true, { targetsFrom: rang }) !== lu.effects.length) return false;
    return ajouter(lu);
  }
  // « discards any number of cards, then draws that many cards [plus one] », « discards their hand, then draws that many cards ».
  if ((m = /^(?:(.+?) )?discards? (?:(any number of) (?:(\w+) )?cards|(?:their|your) hand) to redraw( plus one)?$/i.exec(phrase))) {
    const who = joueur(m[1] ?? "you");
    const filtre = filtreDeCarte(m[3] ?? "");
    if (!who || filtre === null) return false;
    result.effects.push(m[2] ? { type: "peutDefausser", who, nombre: "tout", ...(filtre ? { filtre } : {}), piocheAutant: m[4] ? 1 : 0 } : { type: "discardHandDraw", who, minus: m[4] ? -1 : 0 });
    return true;
  }
  if ((m = /^(?:(.+?) )?keeps? one card of each color and discards the other nonland cards$/i.exec(phrase))) {
    const who = avant?.type === "revealHand" ? avant.who : joueur(m[1] ?? "you");
    if (!who) return false;
    result.effects.push({ type: "garderEnMain", who, nombre: 0, parCouleur: true });
    return true;
  }
  if ((m = new RegExp(`^(?:(.+?) )?keeps? (${N}) cards and discards the rest$`, "i").exec(phrase))) {
    const who = joueur(m[1] ?? "you");
    const n = nombre(m[2]!);
    if (!who || n === null) return false;
    result.effects.push({ type: "garderEnMain", who, nombre: n });
    return true;
  }
  if (/^discard one of the drawn cards$/i.test(phrase) && avant?.type === "draw" && avant.who === "you") {
    result.effects.push({ type: "defausserPiochees", nombre: 1 });
    return true;
  }
  if (/^reveal the drawn card and discard it unless it's a land$/i.test(phrase) && avant?.type === "draw" && avant.who === "you") {
    result.effects.push({ type: "defausserPiochees", nombre: 1, saufTerrain: true });
    return true;
  }

  // « Discard X cards » (Occult Epiphany, Recall), « … then discard that many cards » (Last Stand, Laquatus's Creativity : autant que de cartes piochées), « … at random ».
  if ((m = /^(?:then )?(?:(.+?) )?discards? (X|that many|any number of) cards( at random)?$/i.exec(phrase))) {
    const libre = /^any/i.test(m[2]!);
    const autant = /^that/i.test(m[2]!);
    if (libre && !m[3]) return false;
    const rang = dernierRang(result.targets, (t) => !!t.player);
    // « Target player draws …, then discards … » : le même joueur.
    const who = m[1] ? joueur(m[1]) : avant && "who" in avant && /discards/i.test(phrase) ? (avant.who as Who) : "you";
    if (!who || (autant && (avant?.type !== "draw" || JSON.stringify(avant.who) !== JSON.stringify(who))) || (typeof who === "object" && "target" in who && who.target !== rang)) return false;
    if (libre) result.effects.push({ type: "peutDefausser", who, nombre: "tout", jusqua: true, hasard: true });
    else result.effects.push({ type: "discardPlayers", who, count: 1, countAmount: autant ? (avant?.type === "draw" && avant.count === "event" ? "event" : { q: { thisWay: { from: "library", to: "hand" } } }) : "X", ...(m[3] ? { random: true } : {}) });
    return true;
  }
  // « That player discards that card, then discards a card at random. » (Tourach's Canticle).
  if (/^(?:then )?discards a card at random$/i.test(phrase) && (avant?.type === "chooseDiscard" || avant?.type === "choisirDansLaMain")) {
    result.effects.push({ type: "discardPlayers", who: avant.who, count: 1, random: true });
    return true;
  }
  if ((m = /^(.+?) reveals their hand$/i.exec(phrase)) && suivantes.some((p) => /\bchoose\b/i.test(p))) {
    const who = joueur(m[1]!);
    if (!who) return false;
    result.effects.push({ type: "revealHand", who });
    return true;
  }
  // « Each opponent may discard a card », « they may discard up to X cards », « each player may discard their hand and draw seven cards ».
  if ((m = /^(.+?) may discard (.+)$/i.exec(phrase))) {
    const who = joueur(m[1]!);
    if (!who) return false;
    let t = m[2]!;
    let pioche: Amount | undefined;
    const suite = /^(their|your) hand and draw (?:(\w+) cards|cards equal to (.+))$/i.exec(t);
    if (suite) {
      const q = suite[2] ? nombre(suite[2]) : quantityOf(suite[3]!, -1);
      if (q === null) return false;
      pioche = q;
      t = `${suite[1]!} hand`;
    }
    if (/^(?:their|your) hand$/i.test(t)) {
      result.effects.push({ type: "peutDefausser", who, nombre: "main", ...(pioche !== undefined ? { pioche } : {}) });
      return true;
    }
    const tout = /^any number of (?:(.+?) )?cards$/i.exec(t);
    const hasard = / at random$/i.test(t);
    const choix = tout ? null : lireChoix(t.replace(/ at random$/i, ""));
    const filtre = tout ? filtreDeCarte(tout[1] ?? "") : choix?.filtre;
    if (filtre === null || (!tout && !choix) || choix?.valeurMax !== undefined) return false;
    result.effects.push({ type: "peutDefausser", who, nombre: tout ? "tout" : choix!.nombre, ...(tout || /^up to /i.test(t) ? { jusqua: true as const } : {}), ...(filtre ? { filtre } : {}), ...(hasard ? { hasard: true as const } : {}) });
    return true;
  }
  // « Each player who discarded a card this way draws a card », « each opponent who didn't … loses 3 life ».
  if ((m = /^(?:then )?each (player|opponent) who ((?:discarded|didn't discard) .+? this way) (.+)$/i.exec(phrase)) || (m = /^(?:then )?each (player|opponent) who (discarded (?:a card that shares a card type with the card you discarded)) (.+)$/i.exec(phrase))) {
    const who = lireDefausseurs(`${m[1]!} who ${m[2]!}`);
    // Lu avec le joueur de l'événement, pour que « that mana value » et « their » désignent chacun de ces joueurs.
    const suite = m[3]!.replace(/^loses life equal to that mana value$/i, "loses life equal to the greatest mana value among cards discarded this way");
    const lu = who && lire(`Each player ${suite}`);
    if (!lu || remplacerQui(lu.effects, (w) => w === "all", who!) !== lu.effects.length) return false;
    return ajouter(lu);
  }
  // Hellhole Rats : « ~ deals damage to that player equal to that card's mana value ».
  if ((m = /^~ deals damage to that player equal to (.+)$/i.exec(phrase))) {
    const lu = lire("~ deals 1 damage to that player");
    const amount = quantityOf(m[1]!, -1);
    const e = lu?.effects[0];
    if (amount === null || lu?.effects.length !== 1 || e?.type !== "damage") return false;
    // Cerebral Vortex, Inquisition : « cards they've drawn », « cards in their hand » : le joueur ciblé qui reçoit les blessures, pas celui d'un événement.
    if (typeof e.target === "number" && typeof amount === "object" && "q" in amount && "playerCount" in amount.q && amount.q.playerCount.of === "event") amount.q.playerCount.of = e.target;
    e.amount = amount;
    return ajouter(lu);
  }
  if (/^each player dealt damage this way discards a card$/i.test(phrase)) {
    result.effects.push({ type: "discardPlayers", who: "dealtThisWay", count: 1 });
    return true;
  }
  if ((m = /^(?:then )?~ deals (.+?) damage to each (player|opponent) who (.+)$/i.exec(phrase))) {
    const who = lireDefausseurs(`${m[2]!} who ${m[3]!}`);
    const lu = who && lire(`~ deals ${m[1]!} damage to each opponent`);
    const e = lu?.effects[0];
    if (lu?.effects.length !== 1 || e?.type !== "damageGroup" || e.players !== "opponents") return false;
    result.effects.push({ ...e, players: who! });
    return true;
  }
  // « For each opponent who didn't discard two nonland cards this way, you draw a card. »
  if ((m = /^for each ((?:of those opponents|opponent|player) who (?:discarded|didn't discard) .+?(?: this way)?), (?:you )?draw a card$/i.exec(phrase))) {
    const nb = lireDefausseurs(m[1]!);
    if (!nb) return false;
    // Hollow Marauder : « each of those opponents » : ceux que l'effet d'avant vise ; les autres n'ont rien défaussé.
    if (/^of those/i.test(m[1]!)) return false;
    result.effects.push({ type: "draw", who: "you", count: { q: { nbJoueurs: nb } } });
    return true;
  }

  // Mire's Toll, Blackmail, Thieving Sprite, Noggin Whack : les cartes que ce joueur choisit de révéler, puis celles que tu choisis.
  if ((m = new RegExp(`^(.+?) reveals (?:(${N}) cards from their hand|a number of cards from their hand equal to (.+?))(?:, where X is (.+?))?( and you choose one of them)?$`, "i").exec(phrase))) {
    const q = m[3] ?? m[4];
    const base = q ? quantityOf(q, -1) : nombre(m[2]!);
    if (base === null) return false;
    const i = m[5] ? -1 : suivantes.findIndex((p) => /^you choose (one|two) of (?:them|those cards)$/i.test(p));
    const deux = i === 0 && / two /i.test(suivantes[0]!);
    if (!m[5] && i !== 0) return false;
    if (!DEFAUSSE.test(suivantes[m[5] ? 0 : 1] ?? "")) return false;
    const who = joueur(m[1]!);
    if (!who) return false;
    followUps.push(/^you choose (?:one|two) of (?:them|those cards)$/i, DEFAUSSE);
    result.effects.push({ type: "revelerEtDefausser", who, nombre: base, ...(deux ? { choisies: 2 } : {}) });
    return true;
  }
  // Fall : « reveals two cards at random from their hand, then discards each nonland card revealed this way ».
  if ((m = /^(.+?) reveals (\w+) cards at random from their hand$/i.exec(phrase)) && /^(?:then )?discards each (?:(\w+) )?cards? revealed this way$/i.test(suivantes[0] ?? "")) {
    const filtre = filtreDeCarte(/^(?:then )?discards each (?:(\w+) )?card/i.exec(suivantes[0]!)![1] ?? "");
    const who = joueur(m[1]!);
    const n = nombre(m[2]!);
    if (!who || n === null || filtre === null) return false;
    followUps.push(/^(?:then )?discards each (?:\w+ )?cards? revealed this way$/i);
    result.effects.push({ type: "revelerEtDefausser", who, nombre: n, hasardPuis: filtre ?? { types: [], notTypes: [] } });
    return true;
  }
  // « Target player reveals their hand and discards all nonland cards / a creature card at random / two cards of your choice. »
  if ((m = /^(.+?) reveals? their hand and discards? (.+)$/i.exec(phrase))) {
    const quoi = m[2]!;
    let effet: ((who: Who) => Effect[]) | null = null;
    let x: RegExpExecArray | null;
    if ((x = /^(.+?) of your choice$/i.exec(quoi))) {
      const choix = lireChoix(x[1]!);
      if (choix) effet = (who) => [{ type: "revealHand", who }, { type: "choisirDansLaMain", who, choix: [choix] }];
    } else if (/^all cards with that spell's mana value$/i.test(quoi)) effet = (who) => [{ type: "defausserFiltre", who, filtre: { types: [], notTypes: [] }, valeur: { q: { eventManaValue: true } } }];
    else if (/^all cards of each of the sacrificed creature's colors$/i.test(quoi)) effet = (who) => [{ type: "defausserFiltre", who, filtre: { types: [], notTypes: [] }, couleursSacrifiee: true }];
    else if ((x = /^all (.+?) cards$/i.exec(quoi)) || (x = /^an? (.+?) card at random$/i.exec(quoi))) {
      const filtre = filtreDeCarte(x[1]!);
      const hasard = / at random$/i.test(quoi);
      if (filtre) effet = (who) => [{ type: "defausserFiltre", who, filtre, ...(hasard ? { hasard: 1 } : {}) }];
    }
    const who = effet && joueur(m[1]!);
    if (!who) return false;
    result.effects.push(...effet!(who));
    return true;
  }
  // « You choose two cards from it. That player discards those cards. », « You may choose a nonland card from it. If you do, that player discards that card[, then draws a card]. If you don't, … »
  if ((m = /^you (may )?choose (.+?) from it(?:, where X is (.+)| (for each card discarded this way))?$/i.exec(phrase))) {
    const main = [...result.effects].reverse().find((e) => e.type === "revealHand") as Extract<Effect, { type: "revealHand" }> | undefined;
    const suite = suivantes[0] ?? "";
    const pioche = m[1] ? /^if you do, that player discards (?:that card|it)(?:(?:,| and) then (draws a card)|, (then draws a card))?$/i.exec(suite) : null;
    if (!main || !(m[1] ? pioche || /^if you do, that player discards that card$/i.test(suite) : DEFAUSSE.test(suite))) return false;
    // Lay Bare the Heart : « a nonlegendary, nonland card » ; Venarian Glimmer : « a nonland card with mana value X or less » (après « from it » dans d'autres textes).
    const choix = m[2]!.split(/ and (?=an? )/i).map(lireChoix);
    if (!choix.every((k): k is ChoixDansLaMain => !!k)) return false;
    const q = m[3] ? quantityOf(m[3], -1) : m[4] ? quantityOf("the number of cards discarded this way", -1) : undefined;
    if (q === null || (q !== undefined && !m[4] && choix[0]!.nombre !== "X")) return false;
    if (q !== undefined) choix[0]!.nombre = q;
    followUps.push(m[1] ? /^if you do, that player discards (?:that card|it)$/i : DEFAUSSE);
    result.effects.push({ type: "choisirDansLaMain", who: main.who, choix, ...(m[1] || /^up to /i.test(m[2]!) ? { facultatif: true as const } : {}) });
    return true;
  }
  if ((m = /^if you do, that player discards (?:that card|it),? then (draws a card)$/i.exec(phrase)) && avant?.type === "choisirDansLaMain") {
    result.effects.push({ type: "draw", who: avant.who, count: 1, ifPaid: true });
    return true;
  }
  // « You may choose a nonland card from it. » déjà lu (`chooseDiscard`) : la suite dépend du choix, demandé pendant la résolution.
  if ((m = /^if you do, that player discards (?:that card|it)(?:(?:,| and)? then (draws a card))?$/i.exec(phrase)) && avant?.type === "chooseDiscard" && avant.optional && !avant.exile) {
    const filtre: PermanentFilter = avant.filter ?? { types: avant.types, notTypes: [] };
    result.effects.splice(-1, 1, { type: "choisirDansLaMain", who: avant.who, choix: [{ filtre, nombre: 1 }], facultatif: true });
    if (m[1]) result.effects.push({ type: "draw", who: avant.who, count: 1, ifPaid: true });
    return true;
  }
  // « If you don't, … », « Otherwise, … », « If you do, … » après ces choix.
  // « Then you may draw a card. If you do, discard a card. » (Gate to the Afterlife).
  if ((m = /^(?:then )?you may (draw (?:a card|\w+ cards)|discard a card)$/i.exec(phrase)) && /^if you do, /i.test(suivantes[0] ?? "") && /^draw/i.test(m[1]!)) {
    const lu = lire(cap(m[1]!));
    if (!lu) return false;
    result.effects.push({ type: "peut" });
    return ajouter(lu, true);
  }
  if ((m = /^if (?:you|they) do, (.+)$/i.exec(phrase)) && ((avant?.ifPaid && result.effects.at(-2)?.type === "peut") || (avant?.type === "discardPlayers" && avant.who !== "all" && avant.who !== "opponents"))) {
    // Lue seule : après une pioche, « discard a card » serait fondue avec elle.
    const seule = parseSpellEffects(cap(`${m[1]!}.`), "~");
    const lu = complet(seule) && seule.targets.length === 0 && !seule.modes ? { targets: result.targets, effects: seule.effects } : lire(cap(m[1]!));
    if (!lu || lu.effects.some((e) => e.ifPaid !== undefined)) return false;
    return ajouter(lu, true);
  }
  const choixDAvant = [...result.effects].reverse().find((e) => e.type === "choisirDansLaMain" || e.type === "peutDefausser" || e.type === "deplacerDefaussees");
  if (choixDAvant && (m = /^(?:(if (?:you|the player|that player|they|a player) (?:do|does))|if (?:you|that player|they) (?:don't|doesn't)|otherwise), (.+)$/i.exec(phrase))) {
    const lu = lire(cap(m[2]!));
    if (!lu || lu.effects.some((e) => e.ifPaid !== undefined)) return false;
    return ajouter(lu, !!m[1]);
  }

  // Silvan Reveler, Mind Roots : la carte défaussée change de zone.
  if ((m = /^if an? (?:(\w+) )?card was discarded this way, put it from your graveyard onto the battlefield( tapped)?$/i.exec(phrase))) {
    const filtre = filtreDeCarte(m[1] ?? "");
    if (filtre === null) return false;
    result.effects.push({ type: "deplacerDefaussees", vers: "battlefield", ...(filtre ? { filtre } : {}), ...(m[2] ? { engagee: true as const } : {}) });
    return true;
  }
  if ((m = /^put up to (one|two) (?:(\w+) )?cards? discarded this way onto the battlefield( tapped)? under your control$/i.exec(phrase))) {
    const filtre = filtreDeCarte(m[2] ?? "");
    if (filtre === null) return false;
    result.effects.push({ type: "deplacerDefaussees", vers: "battlefield", max: nombre(m[1]!) as number, facultatif: true, ...(filtre ? { filtre } : {}), ...(m[3] ? { engagee: true as const } : {}) });
    return true;
  }
  // Heightened Awareness, Bomat Courier, Toluz (607.2a).
  if ((m = /^put (?:all cards|the cards|all cards from exile) exiled with (?:~|it) into their owners?'s? (hand|graveyard)s?$/i.exec(phrase))) {
    result.effects.push({ type: "exileesEnMain", vers: m[1]!.toLowerCase() as "hand" | "graveyard" });
    return true;
  }
  return false;
}

