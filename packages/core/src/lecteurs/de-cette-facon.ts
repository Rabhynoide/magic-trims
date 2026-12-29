/**
 * « … this way » : ce que les autres lecteurs ne lisent pas de ces renvois à l'effet précédent, en dernier recours
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `conditionDeCetteFacon` (appelée par `conditions.ts`) : « If that creature dies / is put into a graveyard this way, … », « If a Dragon is dealt damage
 *     this way, … », « If a player is dealt damage this way, … » : la condition est notée, le reste de la phrase est lu comme d'habitude ;
 *   - `corpsDeCetteFacon` (corps d'un déclencheur) et `relireDeCetteFacon` (texte d'un sort ou d'une capacité activée) : la même chose dite autrement ;
 *   - `lireDeCetteFacon` (une phrase) : « For each permanent exiled this way, its controller … », « When you exile a nonland card this way, … »…
 * Exécution : `spell-exec/de-cette-facon.ts`.
 */
import { parsePermanentFilter } from "../effects-filters.js";
import { parseToken } from "../effects-helpers.js";
import { parseSpellEffects } from "../effects.js";
import type { PermissionExil } from "../effects-types-effets-8.js";
import type { Amount, Effect, SpellEffects, ThisWay } from "../effects-types.js";
import { thisWayOf } from "../effects-variable.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

type Corps = { effects: SpellEffects; optional: boolean };
type LireCorps = (texte: string) => (Corps & Record<string, unknown>) | null;
type Reecriture = [RegExp, string | ((...a: string[]) => string)];

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);

/** « creature », « Dragon creature », « nonland permanent », « white creature » mis au cimetière depuis le champ de bataille. */
function mortDe(nom: string): ThisWay | null {
  const sousType = /^([A-Z][a-z]+)(?: creature)?$/.exec(nom);
  if (sousType && !/^(?:Creature|Artifact|Enchantment|Land|Planeswalker|Permanent|Card)$/.test(sousType[1]!)) return { from: "battlefield", to: "graveyard", types: [sousType[1]!] };
  const carte = / card$/.test(nom);
  const way = thisWayOf(`${nom} put into a graveyard this way`);
  // « a creature card » : pas un jeton (111.6).
  return way && { ...way, from: "battlefield", ...(carte ? { nontoken: true } : {}) };
}

/** Une condition « If … this way, » en tête de phrase : notée dans la lecture, et `c.s` devient le reste. */
export function conditionDeCetteFacon(c: Lecture): boolean {
  const { result } = c;
  const reste = (texte: string): true => {
    c.s = cap(texte);
    return true;
  };
  let m: RegExpExecArray | null;
  // Kaervek's Purge, Saw in Half, Tuktuk Scrapper, Cinder Cloud, Come Back Wrong. « that creature » : la cible de l'effet, seul objet qu'il détruit.
  if ((m = /^if (that|an?) ([^,"]+?) (?:dies|died|(?:is|was) put into (?:a|its owner's) graveyard) this way, (.+)$/i.exec(c.s)) && !/\binstead\b/i.test(m[3]!)) {
    if (/^that$/i.test(m[1]!) && !result.targets.at(-1)?.permanent) return false;
    const way = mortDe(m[2]!);
    if (!way) return false;
    c.pendingThisWay = { from: result.effects.length, way };
    // Come Back Wrong : « it » est la carte que ce sort vient de mettre au cimetière.
    return reste(/^return it to the battlefield under your control$/i.test(m[3]!) && result.targets.length > 0 ? "return each card put into a graveyard this way to the battlefield under your control" : m[3]!);
  }
  // Grindstone, Sphinx's Tutelage, Rowdy Crew.
  if ((m = /^if two (nonland )?cards that share an? (color|card type) (?:were|are) (milled|discarded) this way, (.+)$/i.exec(c.s))) {
    c.pendingThisWay = { from: result.effects.length, way: { ...thisWayOf(`cards ${m[3]!.toLowerCase()} this way`)!, partage: /color/i.test(m[2]!) ? "couleur" : "type", ...(m[1] ? { notTypes: ["Land"] } : {}) } };
    return reste(m[4]!);
  }
  // Chrome Courier : la carte du dessus mise dans la main.
  if ((m = /^if you put an? ([a-z]+) card into your hand this way, (.+)$/i.exec(c.s)) && result.effects.some((e) => e.type === "digTop" || e.type === "topTake")) {
    c.pendingThisWay = { from: result.effects.length, way: { from: "library", to: "hand", types: [cap(m[1]!)] } };
    return reste(m[2]!);
  }
  // Flood of Tears.
  if ((m = /^if you return ([a-z]+) or more nontoken permanents you control this way, (.+)$/i.exec(c.s))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    if (!n) return false;
    c.pendingThisWay = { from: result.effects.length, way: { from: "battlefield", to: "hand", nontoken: true, controlled: true, auMoins: n } };
    return reste(m[2]!);
  }
  // Trade Route Envoy, Mr. Foxglove.
  if ((m = /^if you (?:don't|didn't) draw (?:a card|cards) this way, (.+)$/i.exec(c.s)) && result.effects.some((e) => e.type === "draw")) {
    c.pendingThisWay = { from: result.effects.length, way: { from: "library", to: "hand", aucune: true } as ThisWay };
    return reste(m[1]!);
  }
  // Break the Spell.
  if ((m = /^if a permanent you controlled or a token was destroyed this way, (.+)$/i.exec(c.s))) {
    c.pendingThisWay = { from: result.effects.length, way: { from: "battlefield", destroyed: true, tienOuJeton: true } };
    return reste(m[1]!);
  }
  // Fold into Aether : le sort a bien été contrecarré (701.6a).
  if ((m = /^if (that|an?) ((?:[a-z]+ (?:or [a-z]+ )?)?)spell (?:is|was) countered this way, (.+)$/i.exec(c.s)) && !/\binstead\b/i.test(m[3]!) && result.effects.some((e) => e.type === "counter")) {
    const types = m[2]!.trim().split(" or ").filter(Boolean);
    if (types.some((t) => !/^(?:creature|artifact|enchantment|planeswalker|instant|sorcery)$/i.test(t))) return false;
    c.pendingThisWay = { from: result.effects.length, way: { from: "stack", ...(types.length > 0 ? { anyTypes: types.map(cap) } : {}) } };
    return reste(m[3]!);
  }
  // « they … » (Screaming Nemesis, Sonic Shrieker) : le joueur réellement blessé, lu ailleurs (`dealtThisWay`).
  // The Black Arrow, Silver Bolt, Redcap Melee, Burn from Within, Play with Fire, Marauding Raptor : blessée (120.3) par un effet de cette résolution.
  if ((m = /^if an? ([^,"]+?) is dealt damage this way, (.+)$/i.exec(c.s)) && !/\binstead\b/i.test(m[2]!) && !/^(?:they|that player)\b/i.test(m[2]!) && result.effects.some((e) => /^(?:damage|bite|fight)/.test(e.type))) {
    const rang = result.targets.length - 1;
    if (rang >= 0) {
      const cond = /^player$/i.test(m[1]!) ? { target: rang, joueur: true as const } : (() => {
        const filtre = parsePermanentFilter(m[1]!);
        return filtre && { target: rang, filtre };
      })();
      if (!cond) return false;
      c.pendingTargetIs = { from: result.effects.length, cond: { ...cond, blesse: true } };
      return reste(m[2]!);
    }
  }
  return false;
}

/** Le texte, dit comme les lecteurs l'attendent. */
const REECRITURES: Reecriture[] = [
  // Kalitas.
  [/\bcreate (an? [^".]+? creature token)\. Its power is equal to that creature's power and its toughness is equal to that creature's toughness\b/i, "jeton a l'image : $1"],
  // Saw in Half (107.1a).
  [/\bits controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness\. Round up each time\b/i, "deux moities de cette creature"],
  // Parley dont la pioche est dans la même phrase : la révélation d'abord, ce qui en dépend, puis la pioche (rien ne se passe entre les deux).
  [/\b(each player reveals the top card of their library), then draws a card\. ([^.]+\bthis way[^.]*)\.?$/i, "$1. $2. Then each player draws a card."],
  // Elder Brain, Hex Magic, Invasion of Kaldheim.
  [/\bexile all (?:the )?cards from your hand, then draw that many cards\b/i, "exil de la main de : you"],
  [/\bexile all cards from that player's hand, then they draw that many cards\b/i, "exil de la main de : event"],
  // Vengeful Rebirth.
  [/\bIf you return a nonland card to your hand this way\b/i, "If a nonland card was returned from your graveyard this way"],
  // Cait Sith, Hidetsugu : « When you exile a card this way » est lu comme « When a card is exiled this way ».
  [/\bWhen you (exile|sacrifice|discard|reveal) (an?) ([a-z ]*card|[A-Z][a-z]+|creature) this way, /g, (_, v, a, n) => `When ${a} ${n} is ${{ exile: "exiled", sacrifice: "sacrificed", discard: "discarded", reveal: "revealed" }[v!]!} this way, `],
  // Bottle-Cap Blast.
  [/\b(If excess damage was dealt to a permanent this way, create) that many (tapped [A-Z][a-z]+) tokens\b/i, "$1 X $2 tokens, where X is the excess damage dealt this way"],
  // Archaic's Agony.
  [/\bexile cards from the top of your library equal to the excess damage dealt to that creature this way\b/i, "exile the top X cards of your library, where X is the excess damage dealt this way"],
  // Paradoxical Outcome : des permanents à lui (707.10 : un jeton n'est pas une carte, l'effet ne cible que des non-jetons).
  [/\b(target nonland, nontoken permanents you control to their owners' hands\. Draw a card for each) card returned to your hand this way\b/i, "$1 permanent returned this way"],
  // Truce.
  [/^each player may draw up to two cards\. For each card less than two a player draws this way, that player gains (\d+) life\b/i, "pioche jusqu'a deux, sinon $1"],
  // Bloodsoaked Insight, Elder Brain : la permission et le mana qu'on peut dépenser, en une phrase.
  [/\. If you cast a spell this way, (?:mana of any type can be spent to cast it|you may spend mana as though it were mana of any (type|color) to cast it)(?=\.|$)/i, (_, sorte) => (/color/i.test(sorte ?? "") ? ", and you may spend mana as though it were mana of any color to cast those spells" : ", and mana of any type can be spent to cast those spells")],
  // Warren Weirding.
  [/\b(creates? [^".]+ tokens), and those tokens (gain haste until end of turn)\b/i, "$1. Those tokens $2"],
  // Vaevictis Asmadi.
  [/\b(reveals? the top card of (?:your|their) library), then puts? it onto the battlefield if it's a permanent card\b/i, "$1. If it's a permanent card, put it onto the battlefield"],
  // Gilgamesh : la seconde phrase suit la pose, le reste est rangé entre les deux sans effet sur elle.
  [/\bWhen you put one or more Equipment onto the battlefield this way, you may attach one of them to an? ([A-Z][a-z]+) you control\b/i, "attacher une de celles-ci : $1"],
  [/\bIf an Equipment is put onto the battlefield this way, you may attach it to a creature you control\. (Put the rest of those cards [^.]+)\.?$/i, "$1. attacher une de celles-ci : creature"],  // Ignite the Future.
  [/\bIf this spell was cast from a graveyard, you may play cards this way without paying their mana costs\b/i, "If ~ was cast from a graveyard, gratuites ainsi"],
  // Devouring Greed, Devouring Rage.
  [/\bloses 2 life plus 2 life for each ([A-Z][a-z]+) sacrificed this way\. You gain that much life\b/i, "loses X life, where X is 2 plus twice the number of $1s sacrificed this way. You gain X life, where X is 2 plus twice the number of $1s sacrificed this way"],
  [/\bgets \+(\d+)\/\+0 until end of turn\. For each ([A-Z][a-z]+) sacrificed this way, that creature gets an additional \+\1\/\+0 until end of turn\b/i, (_, n, t) => `gets +${n!}/+0 until end of turn. That creature gets +X/+0 until end of turn, where X is ${n === "3" ? "three times " : ""}the number of ${t!}s sacrificed this way`],
  // Burn at the Stake.
  [/\bdeals damage to any target equal to three times the number of creatures tapped this way\b/i, "brule trois fois les engagees"],
  // Boneyard Desecrator.
  [/\bIf an outlaw was sacrificed this way\b/i, "If the sacrificed creature was an outlaw"],
  // Doors of Durin, Runo Stromkirk : la carte révélée est celle du dessus (rien ne se passe si elle ne l'a pas été).
  [/\b(reveal (?:the top card of your library|that card)\. If) a creature card( with mana value \d+ or greater)? is revealed this way\b/i, (_, a, b) => `${a!} it's a creature card${b ?? ""}`],
  // Sparring Dummy.
  [/\bYou gain (\d+) life if an? ([A-Z][a-z]+) card is milled this way\b/i, "If a $2 card was milled this way, you gain $1 life"],
  // From the Ashes, Hired Giant : chacun cherche et mélange ; rien ne se passe entre les mélanges.
  [/\b(its controller may search their library for a basic land card) and put it onto the battlefield\. Then each player who searched their library this way shuffles\b/i, "$1, put it onto the battlefield, then shuffle"],
  [/\beach other player may search their library for a land card and put that card onto the battlefield\. Then each player who searched their library this way shuffles\b/i, "les autres cherchent : a land card"],
  // Fangs of Kalonia, Rise and Shine : la cible elle-même (chacune, avec la surcharge : 702.96).
  [/\bdouble the number of \+1\/\+1 counters on each creature that had a \+1\/\+1 counter put on it this way\b/i, "double the number of +1/+1 counters on that creature"],
  [/\bPut four \+1\/\+1 counters on each artifact that became a creature this way\b/i, "Put four +1/+1 counters on it"],
  // Violent Echoes.
  [/\bIf excess damage was dealt to that permanent this way, empower Jace X, where X is that excess damage\b/i, "habiliter Jace de l'exces"],
  // Astarion's Thirst, The Elderspell.
  [/\bExile target creature\. Put X \+1\/\+1 counters on a commander creature you control, where X is the power of the creature exiled this way\b/i, "Exile target creature. commandant grandi de sa force"],
  [/\bChoose a planeswalker you control\. Put two loyalty counters on it for each planeswalker destroyed this way\b/i, "loyaute pour chaque detruit"],
  // Recall.
  [/\bDiscard X cards, then return a card from your graveyard to your hand for each card discarded this way\b/i, "Discard X cards. Return a card from your graveyard to your hand for each card discarded this way"],
  // Memory Jar, Magus of the Jar.
  [/\bEach player exiles all cards from their hand face down and draws seven cards\. At the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way\b/i, "mains en bocal : 7"],
  // Unexplained Absence.
  [/\b(For each permanent exiled this way, its controller) cloaks\b/i, "$1 cloaks"],
];

const redire = (texte: string): string => REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), texte);

/** Les « may » portés par un effet de cette famille ou de la brique « dessus de la bibliothèque ». */
const MAY_PORTE = /\b(?:its controller may|each player(?: on your team)? may (?:draw|discard)|each player who [a-z]+ an? [^,.]*? this way may|you may put (?:any number of|an?) [^,.]*? from among them)\b/gi;

/** Les relectures en cours : un corps réécrit une fois ne l'est plus par ses propres relectures. */
let profondeur = 0;

export function corpsDeCetteFacon(texte: string, parse: LireCorps): ReturnType<LireCorps> {
  if (profondeur >= 2) return null;
  const t = redire(texte);
  const portes = /\bthis way\b|\bainsi\b|celles-ci/i.test(t);
  if (t === texte && !portes) return null;
  profondeur++;
  try {
    const lu = t === texte ? null : parse(t);
    if (lu && complet(lu.effects)) return lu;
    // Chaque « may » restant est porté par son effet (le choix se fait à la résolution) : la capacité n'est pas facultative.
    if (!portes || /\bmay\b/i.test(t.replace(/"[^"]*"/g, "").replace(MAY_PORTE, ""))) return null;
    const seul = parseSpellEffects(cap(t), "~");
    return complet(seul) ? { effects: seul, optional: false } : null;
  } finally {
    profondeur--;
  }
}

/** Le texte entier d'un sort ou d'une capacité activée, redit. */
export function relireDeCetteFacon(texte: string, relire: (t: string) => SpellEffects): SpellEffects | null {
  const t = redire(texte);
  if (t === texte) return null;
  const lu = relire(t);
  return complet(lu) ? lu : null;
}

/** Le corps d'une capacité réflexe ou d'un joueur désigné, lu seul. */
const corps = (texte: string, c: Lecture): SpellEffects | null => {
  const lu = parseSpellEffects(cap(texte), c.cardName);
  if (complet(lu)) return lu;
  // « gain 1 life », « lose 2 life » : le sujet élidé.
  const avecSujet = /^you /i.test(texte) ? null : parseSpellEffects(`You ${texte}`, c.cardName);
  return avecSujet && complet(avecSujet) ? avecSujet : null;
};

const infinitif = (v: string): string => v.replace(/(ch|sh|ss|x)es$/i, "$1").replace(/([^s])s$/i, "$1");
/**
 * Le corps d'une capacité réflexe dont l'objet déplacé est « it », « that card » (`eventCardId`). « that card's mana value », lu seul, serait celle de la
 * cible : c'est ici celle de la carte (dernière information connue, 608.2h).
 */
function corpsReflexe(texte: string, c: Lecture): SpellEffects | null {
  const t = texte.replace(/\bthe exiled card's\b/gi, "that card's").replace(/\bthe mana value of that card\b/gi, "that card's mana value");
  let m: RegExpExecArray | null;
  if ((m = /^it deals damage equal to its power to (?:up to one )?(target .+)$/i.exec(t))) {
    const lu = corps(`${/up to one/i.test(t) ? "up to one " : ""}${m[1]!} gains haste until end of turn`, c);
    return lu?.targets.length === 1 ? { ...lu, effects: [{ type: "evenementFrappe", cible: 0 }] } : null;
  }
  if (/^it fights ~$/i.test(t)) return { targets: [], effects: [{ type: "evenementCombatSource" }], unknown: [] };
  const lu = corps(t, c);
  if (!lu) return null;
  if (/\bit\b/i.test(t.replace(/\bit's\b/gi, "")) && !/~/.test(t)) return null;
  if (!/\bthat card's mana value\b/i.test(t)) return lu;
  const effets = JSON.stringify(lu.effects).replace(/\{"manaValueOf":\d+\}/g, '{"eventManaValue":true}');
  return effets.includes('"eventManaValue"') ? { ...lu, effects: JSON.parse(effets) as Effect[] } : null;
}

/** Une permission lue par une forme plus ancienne (`playExiledThisTurn`), redite par la brique commune ; `null` si elle porte autre chose. */
function enPermission(e: Effect | undefined): PermissionExil | null {
  if (e?.type === "permissionExil") return e;
  if (e?.type !== "playExiledThisTurn") return null;
  const { type: _t, duration, castOnly, anyColor, anyType, ...autre } = e;
  if (Object.keys(autre).length > 0 || (duration !== undefined && duration !== "untilEndOfYourNextTurn")) return null;
  return { type: "permissionExil", from: "thisWay", until: duration ? "nextTurnEnd" : "turn", ...(castOnly ? { castOnly } : {}), ...(anyColor ? { anyColor } : {}), ...(anyType ? { anyType } : {}) };
}

/** « creates a token, then puts … into their hand » → « create a token, then put … into your hand » : dit pour le joueur qui le fait. */
const pourLui = (texte: string): string =>
  texte
    .replace(/^[a-z]+/i, infinitif)
    .replace(/(,? (?:then|and) )(puts|reveals|shuffles|draws|loses|gains|creates|discards)\b/gi, (_, a: string, v: string) => a + infinitif(v))
    .replace(/, (puts|reveals)\b/gi, (_, v: string) => `, ${infinitif(v)}`)
    .replace(/\btheir\b/gi, "your");

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`), avec la condition qui les précède. */
export function lireDeCetteFacon(c: Lecture, phrase: string): boolean {
  if (lirePhrase(c, phrase)) return true;
  const si = /^(if [^,"]+), (.+)$/i.exec(phrase);
  if (!si || c.group) return false;
  const { result } = c;
  const debut = result.effects.length;
  const avant = [c.s, c.pendingThisWay, c.pendingTargetIs] as const;
  c.s = phrase;
  let cond: Partial<Effect> | null = null;
  let suite = si[2]!;
  if (conditionDeCetteFacon(c)) {
    cond = c.pendingThisWay && c.pendingThisWay !== avant[1] ? { ifThisWay: c.pendingThisWay.way } : c.pendingTargetIs ? { ifTargetIs: c.pendingTargetIs.cond } : null;
    suite = c.s;
  } else if (/\bthis way\b|\bainsi\b|^you may return another permanent card\b/i.test(suite)) {
    // Une condition que les autres lecteurs connaissent (« If the gift was promised », « If X is 6 or more ») : lue devant une phrase simple.
    const lu = parseSpellEffects(`${si[1]!}, draw a card.`, c.cardName);
    if (lu.unknown.length === 0 && lu.targets.length === 0 && lu.effects.length === 1 && lu.effects[0]!.type === "draw") {
      const { type: _t, who: _w, count: _c, ...reste } = lu.effects[0] as Extract<Effect, { type: "draw" }>;
      if (Object.keys(reste).length > 0) cond = reste as Partial<Effect>;
    }
  }
  [c.s, c.pendingThisWay, c.pendingTargetIs] = avant;
  if (!cond || !lirePhrase(c, suite)) return false;
  for (const e of result.effects.slice(debut)) Object.assign(e as object, cond);
  return true;
}

function lirePhrase(c: Lecture, phrase: string): boolean {
  const { result } = c;
  const pousser = (...e: Effect[]): true => {
    result.effects.push(...e);
    return true;
  };
  let m: RegExpExecArray | null;
  const cible = result.targets.length - 1;

  if ((m = /^jeton a l'image : an? (.+)$/i.exec(phrase)) && cible >= 0) {
    const token = parseToken(`0/0 ${m[1]!}`);
    return !!token && pousser({ type: "jetonALImage", token, de: cible });
  }
  if (/^deux moities de cette creature$/i.test(phrase) && cible >= 0) return pousser({ type: "copiesDeMoitie", de: cible, nombre: 2 });
  if ((m = /^exil de la main de : (you|event)$/i.exec(phrase))) return pousser({ type: "exilerMain", who: m[1]!.toLowerCase() as "you" | "event", pioche: "autant" });
  if ((m = /^pioche jusqu'a deux, sinon (\d+)$/i.exec(phrase))) return pousser({ type: "piocherJusqua", nombre: 2, vieParManque: parseInt(m[1]!, 10) });
  // Alexander, Ship's Fool.
  if (/^~ deals X damage to a random opponent, where X is the greatest mana value among cards revealed this way$/i.test(phrase)) return pousser({ type: "blesserAuHasard", amount: "plusGrandeRevelee" });
  // Ignite the Future : la même permission, sans payer si le sort vient du cimetière (118.9).
  if (/^gratuites ainsi$/i.test(phrase)) {
    const avant = enPermission(result.effects.at(-1));
    if (!avant || (avant as Effect).ifCastFromGraveyard !== undefined) return false;
    result.effects[result.effects.length - 1] = { ...avant, ifCastFromGraveyard: false };
    return pousser({ ...avant, free: true, ifCastFromGraveyard: true });
  }
  // Inside Information, Xander's Pact (118.9 : un coût alternatif) ; Soul Partition.
  const vie = /^if you cast a spell this way, pay life equal to (?:its|that spell's) mana value rather than pay its mana cost$/i.test(phrase);
  const surcout = /^a spell cast by an opponent this way costs \{(\d+)\} more to cast$/i.exec(phrase);
  if (vie || surcout) {
    const avant = enPermission(result.effects.at(-1));
    if (!avant || avant.free || avant.altCost) return false;
    result.effects[result.effects.length - 1] = { ...avant, ...(vie ? { vie: true } : { costMoreAdverse: parseInt(surcout![1]!, 10) }) };
    return true;
  }

  // --- Sort contrecarré, mis ailleurs qu'au cimetière (614.1a) ---
  // Remand, Hinder, Spell Crumple, Desertion, Thranduil's Decree, Faerie Trickery.
  if ((m = /^if (that|an?) (?:(non-[A-Z][a-z]+|[a-z]+(?: or [a-z]+)?) )?spell is countered this way, (exile it|put (?:it|that card) (?:into its owner's hand|on (?:the bottom|your choice of the top or bottom|the top or bottom) of its owner's library|onto the battlefield under your control)) instead of (?:putting it )?into (?:its owner's|that player's) graveyard$/i.exec(phrase.replace(/^(If .+, exile it instead) of putting it into/i, "$1 of into"))) || (m = /^if (that|an?) (?:(non-[A-Z][a-z]+|[a-z]+(?: or [a-z]+)?) )?spell is countered this way, (exile it) instead of into (?:its owner's|that player's) graveyard$/i.exec(phrase.replace(/ instead of putting it into /i, " instead of into ")))) {
    const contre = result.effects.at(-1);
    if (contre?.type !== "counter" || contre.instead) return false;
    contre.instead = /^exile/i.test(m[3]!) ? "exile" : /hand$/i.test(m[3]!) ? "hand" : /battlefield/i.test(m[3]!) ? "battlefield" : /the top or bottom|choice/i.test(m[3]!) ? "topOrBottom" : "libraryBottom";
    if (m[2] && /^non-/i.test(m[2])) contre.insteadSauf = m[2].slice(4);
    else if (m[2]) contre.insteadSi = m[2].toLowerCase().split(" or ");
    return true;
  }
  // Fold into Aether.
  if ((m = /^its controller may put (an? [a-z ]*card) from their hand onto the battlefield$/i.exec(phrase)) && cible >= 0) {
    const lu = corps(`put ${m[1]!} from your hand onto the battlefield`, c);
    return !!lu && lu.targets.length === 0 && pousser({ type: "commeJoueur", who: { controllerOf: cible }, effets: lu.effects });
  }

  // Marauding Raptor : la créature de l'événement, seule blessée par cet effet.
  if ((m = /^if an? ([A-Z][a-z]+) is dealt damage this way, (.+)$/.exec(phrase.replace(/^I/, "i"))) && cible < 0 && result.effects.at(-1)?.type === "damage") {
    const lu = corps(m[2]!, c);
    return !!lu && lu.targets.length === 0 && pousser(...lu.effects.map((e) => ({ ...e, siBlesse: true, ifEventEst: { sousType: m![1]! } }) as unknown as Effect));
  }

  // --- Cartes mises au cimetière ainsi, remises sur le champ de bataille ---
  if ((m = /^(?:then )?return (each|all|an?) (creature |permanent )?cards? put into (a|your) graveyard this way to the battlefield under your control$/i.exec(phrase))) {
    const quoi: ThisWay = { from: "battlefield", to: "graveyard", nontoken: true, ...(/creature/i.test(m[2] ?? "") ? { types: ["Creature"] } : {}) };
    return pousser({ type: "remettreMortes", quoi, ...(/^an?$/i.test(m[1]!) ? { nombre: 1 } : {}), ...(/your/i.test(m[3]!) ? { tonCimetiere: true } : {}) });
  }

  if ((m = /^attacher une de celles-ci : (.+)$/i.exec(phrase))) {
    const hote = parsePermanentFilter(`${m[1]!} you control`);
    return !!hote && pousser({ type: "attacherUneAinsi", quoi: { to: "battlefield", types: ["Equipment"] }, hote });
  }
  // Burn from Within, avec sa condition.
  if ((m = /^it loses ([a-z ]+) until end of turn$/i.exec(phrase)) && cible >= 0) {
    const lu = corps(`target creature gets +0/+0 and loses ${m[1]!} until end of turn`, c);
    return lu?.targets.length === 1 && lu.effects.length === 1 && lu.effects[0]!.type === "pumpTarget" && pousser({ ...lu.effects[0], target: cible } as unknown as Effect);
  }
  // Redcap Melee.
  if ((m = /^you (sacrifice an? [a-z]+)$/i.exec(phrase)) && cible >= 0) {
    const lu = corps(m[1]!, c);
    return !!lu && lu.targets.length === 0 && pousser(...lu.effects);
  }
  // Sorin, Lord of Innistrad : « other » ne concerne que la source, un planeswalker.
  if ((m = /^(destroy up to (?:one|two|three) target creatures and\/or )other (planeswalkers)$/i.exec(phrase)) && result.targets.length === 0) {
    const lu = corps(m[1]! + m[2]!, c);
    if (!lu) return false;
    result.targets.push(...lu.targets.map((t) => ({ ...t, another: true })));
    return pousser(...lu.effects);
  }
  // Grindstone, Sphinx's Tutelage : la meule reprend, avec une condition qui ne regarde que les nouvelles cartes.
  if (/^repeat this process$/i.test(phrase) && result.effects.at(-1)?.type === "mill") return pousser({ type: "repeatProcess", from: result.effects.length - 1 });
  // Tishana's Tidebinder.
  if ((m = /^counter up to one (target .+)$/i.exec(phrase))) {
    const lu = corps(`counter ${m[1]!}`, c);
    if (lu?.targets.length !== 1 || lu.effects.length !== 1 || lu.effects[0]!.type !== "counter") return false;
    return pousser({ ...lu.effects[0], target: c.target({ ...lu.targets[0]!, upTo: true }) } as unknown as Effect);
  }
  if (/^habiliter jace de l'exces$/i.test(phrase)) return pousser({ type: "empower", subtype: "Jace", count: { q: { excessDamage: true } }, ifExces: true });
  // Burn at the Stake : les créatures engagées pour le coût (601.2h).
  if (/^~ brule trois fois les engagees$/i.test(phrase)) {
    const lu = corps("~ deals 1 damage to any target", c);
    const e = lu?.effects[0];
    return e?.type === "damage" && lu!.targets.length === 1 && pousser({ ...e, target: c.target(lu!.targets[0]!), amount: { q: { tappedThisWay: true }, times: 3 } });
  }
  // Hired Giant.
  if ((m = /^les autres cherchent : (.+)$/i.exec(phrase))) {
    const lu = corps(`search your library for ${m[1]!}, put it onto the battlefield, then shuffle`, c);
    return !!lu && lu.targets.length === 0 && pousser({ type: "autresFont", effets: lu.effects, facultatif: "chercher une carte de terrain dans ta bibliothèque ?" });
  }
  if (/^commandant grandi de sa force$/i.test(phrase) && cible >= 0) return pousser({ type: "marqueursSurUnChoisi", filtre: { types: ["creature"], notTypes: [], controller: "you" }, kind: "+1/+1", nombre: { q: { stat: "power", of: cible } }, commandant: true });
  if (/^loyaute pour chaque detruit$/i.test(phrase)) return pousser({ type: "marqueursSurUnChoisi", filtre: { types: ["planeswalker"], notTypes: [], controller: "you" }, kind: "loyalty", nombre: { q: { thisWay: { from: "battlefield", destroyed: true, types: ["Planeswalker"] } }, times: 2 } });
  if ((m = /^mains en bocal : (\d+)$/i.exec(phrase))) return pousser({ type: "exilerMain", who: "all", pioche: parseInt(m[1]!, 10), cachee: true }, { type: "rendreMains" });
  if (/^each player discards their hand and returns to their hand each card they exiled with ~$/i.test(phrase)) return pousser({ type: "rendreMains", maintenant: true });
  // Deadly Brew, Rise of the Witch-king : « another » : pas une carte que ce sort vient d'y mettre.
  if ((m = /^you may return another permanent card from your graveyard to (your hand|the battlefield)$/i.exec(phrase))) return pousser({ type: "reprendreDuCimetiere", vers: /hand/i.test(m[1]!) ? "hand" : "battlefield", permanent: true, nombre: 1, facultatif: true, autre: { from: "battlefield", to: "graveyard", controlled: true } });
  // Recall, Rofellos's Gift.
  if ((m = /^return an? (?:([a-z]+) )?card from your graveyard to your hand for each card (discarded|revealed) this way$/i.exec(phrase))) {
    const nombre: Amount = { q: { thisWay: /discarded/i.test(m[2]!) ? { from: "hand", discarded: true } : { revealed: true } } };
    return pousser({ type: "reprendreDuCimetiere", vers: "hand", ...(m[1] ? { types: [cap(m[1])] } : {}), nombre });
  }
  // Expand the Sphere.
  if ((m = /^if you put fewer than two lands onto the battlefield this way, proliferate a number of times equal to the difference$/i.exec(phrase))) return pousser({ type: "prolifererManque", quoi: { from: "library", to: "battlefield", types: ["Land"] }, attendu: 2 });
  // Unleash the Inferno (603.12, 120.10).
  if ((m = /^when it deals excess damage this way, (.+?)( with mana value less than or equal to that amount of excess damage)?$/i.exec(phrase))) {
    const lu = corps(`${m[1]!}${m[2] ? " with mana value X or less" : ""}`, c);
    return !!lu && pousser({ type: "reflexive", exces: true, effects: { targets: lu.targets, effects: lu.effects, unknown: [] } });
  }
  // Trickbind, Tishana's Tidebinder.
  if ((m = /^if (?:a permanent's ability|an ability of an? ([a-z]+(?:, [a-z]+)*,? or [a-z]+)) is countered this way, (?:activated abilities of that permanent can't be activated this turn|(that permanent loses all abilities for as long as (?:~|this creature) remains on the battlefield))$/i.exec(phrase))) {
    const contre = result.effects.at(-1);
    if (contre?.type !== "counter") return false;
    contre.sourceContree = { quoi: m[2] ? "vide" : "muette", ...(m[1] ? { types: m[1].split(/,? or |, /).map(cap) } : {}) };
    return true;
  }
  // Azra Bladeseeker : toi et tes coéquipiers (810).
  if (/^each player on your team may discard a card$/i.test(phrase)) return pousser({ type: "equipeFait", effets: [{ type: "peutDefausser", who: "you", nombre: 1 }] });
  // Soldevi Sentry.
  if (/^choose target opponent$/i.test(phrase) && result.targets.length === 0 && /^when it regenerates this way, that player\b/i.test(c.sentences[c.index + 2] ?? "")) {
    c.target({ label: "adversaire ciblé", player: true, opponent: true });
    return true;
  }
  // Krenko's Buzzcrusher.
  if ((m = /^for each player, destroy up to one ((?!target)[a-z ]+) that player controls$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return !!filtre && pousser({ type: "detruireParJoueur", filtre });
  }

  // --- Un effet par objet ou par joueur ---
  // Krenko's Buzzcrusher, Unexplained Absence.
  if ((m = /^for each (.+? (?:destroyed|exiled|sacrificed|returned) this way), its controller (may )?(.+)$/i.exec(phrase))) {
    const quoi = thisWayOf(m[1]!);
    const lu = quoi && corps(pourLui(m[3]!), c);
    return !!lu && lu.targets.length === 0 && pousser({ type: "pourChacunAinsi", quoi: quoi!, effets: lu.effects, ...(m[2] ? { facultatif: "le faire ?" } : {}) });
  }
  // Faerie Slumber Party, Shai-Hulud.
  if ((m = /^for each (opponent|player) who controlled an? (.+? (?:destroyed|exiled|sacrificed|returned) this way), (?:you )?(.+)$/i.exec(phrase))) {
    const quoi = thisWayOf(m[2]!);
    const lu = quoi && corps(m[3]!, c);
    return !!lu && lu.targets.length === 0 && pousser({ type: "parJoueurAinsi", quoi: { ...quoi!, ...(quoi!.from ? {} : { from: "battlefield" as const }) }, effets: lu.effects, parToi: true, ...(/^opponent$/i.test(m[1]!) ? { adversaires: true } : {}) });
  }
  // Kwain, Azra Bladeseeker, Vaevictis Asmadi, Desolation.
  if ((m = /^(?:then )?each player who (drew|discarded|sacrificed) an? ([a-z ]*card|permanent|creature|[A-Z][a-z]+) this way (may )?(.+)$/i.exec(phrase))) {
    const verbe = { drew: "drawn", discarded: "discarded", sacrificed: "sacrificed" }[m[1]!.toLowerCase() as "drew"];
    const nom = /^[A-Z]/.test(m[2]!) ? `${m[2]!} card` : m[2]!;
    const quoi = thisWayOf(`${nom} ${verbe} this way`);
    const lu = quoi && corps(pourLui(m[4]!), c);
    return !!lu && lu.targets.length === 0 && pousser({ type: "parJoueurAinsi", quoi: quoi!, effets: lu.effects, ...(m[3] ? { facultatif: "le faire ?" } : {}) });
  }

  // --- Capacités réflexes (603.12) dont « it / that card » est la carte déplacée ---
  // Vivien's Invocation, Gilgamesh, Hans Eriksson, Hidetsugu, Cait Sith, Yuna's Whistle.
  if ((m = /^when (?:an?|you put an?|you put one or more) (.+?) (?:is (exiled|destroyed|sacrificed|discarded|revealed|put onto the battlefield)|(onto the battlefield)) this way, (.+)$/i.exec(phrase))) {
    const nom = /^[A-Z][a-z]+$/.test(m[1]!) ? `${m[1]!} card` : m[1]!;
    const pose = !!m[3] || /^put/i.test(m[2] ?? "");
    // Yuna's Whistle : révélée par « until you reveal … », puis mise dans la main.
    const enMain = /^revealed$/i.test(m[2] ?? "") && result.effects.some((e) => (e.type === "revealUntil" && e.to === "hand") || e.type === "topLook");
    const quoi = thisWayOf(`${nom} ${pose || enMain ? "exiled" : m[2]!} this way`);
    if (pose && quoi) quoi.to = "battlefield";
    if (enMain && quoi) quoi.to = "hand";
    const lu = quoi && corpsReflexe(m[4]!, c);
    return !!lu && pousser({ type: "reflexive", ceci: quoi!, effects: { targets: lu.targets, effects: lu.effects, ...(lu.modes ? { modes: lu.modes } : {}), unknown: [] } });
  }

  // --- Régénération (701.19a) ---
  // Debt of Loyalty.
  if (/^you gain control of that creature if it regenerates this way$/i.test(phrase) && result.effects.at(-1)?.type === "regenerate" && cible >= 0) return pousser({ type: "suiteDeRegeneration", cible, controle: true });
  // Matopi Golem, Skeleton Scavengers, Soldevi Sentry.
  if ((m = /^when it regenerates this way, (that player may )?(.+)$/i.exec(phrase)) && result.effects.at(-1)?.type === "regenerate") {
    const joueur = m[1] ? result.targets.findIndex((t) => t.player) : -1;
    if (m[1] && joueur < 0) return false;
    const lu = corps(m[2]!.replace(/\bon it$/i, "on ~"), c);
    return !!lu && lu.targets.length === 0 && pousser({ type: "suiteDeRegeneration", effets: lu.effects, ...(m[1] ? { joueur } : {}) });
  }
  return false;
}
