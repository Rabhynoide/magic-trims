/**
 * « [Qui] may pay <coût>. If / When / If … don't, … » : un paiement proposé pendant la résolution (608.2d, 118.12), et ses suites
 *
 * Trois derniers recours, qui ne changent jamais une lecture existante :
 *   - `relireEntier` : un texte de plusieurs phrases (sort, corps de capacité), réécrit ou relu par morceaux (`ENTIERS`) : Licides, « join forces », énergie au choix ;
 *   - `corpsPeutPayer` : le corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas. Trois parties lues à part : qui paie (`JOUEURS`), le coût
 *     (`coutsProposes` : mana avec d'autres coûts, X au choix, « any number of times », « A or B »), et les suites (`mayPayCost`, puis effets `ifPaid`) ;
 *   - `lireSuitePayee` : des phrases qui suivent souvent un paiement, réécrites sous une forme que les lecteurs connaissent (`REECRITURES`), ou relues une fois
 *     par couleur (« choose a color, then … that color »).
 * Une nouvelle tournure de suite va dans `REECRITURES` ; un nouveau genre de coût dans `coutsProposes` et `ResolutionCost`.
 */
import { resolutionCostOf } from "../activated.js";
import { lireCouts } from "./a-moins-que.js";
import { parseSpellEffects } from "../effects.js";
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import type { ResolutionCost } from "../effects-types-cibles.js";
import { graveyardLabel } from "../effects-types.js";
import type { Effect, SpellEffects, TargetSpec, Who } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { NUMBER_WORDS } from "../text.js";

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

type Lu = { targets: TargetSpec[]; effects: Effect[] };

const COULEURS: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };

/** Suites réécrites : la forme rendue (une ou plusieurs phrases) est relue par les lecteurs ordinaires, et gardée seulement si elle est lue entière. */
const REECRITURES: ((p: string) => string | string[] | null)[] = [
  // Hellkite Charger : « untap all attacking creatures and after this phase, there is an additional combat phase » ; Quiet Contemplation, Goblin Vandal, Moku, Mind Whip :
  // deux propositions de sujets différents, l'une après l'autre.
  (p) => {
    const m = /^(.+?),? and (after this phase, .+|it doesn't untap .+|you tap .+|~ assigns no combat damage .+|an opponent gains control of .+)$/i.exec(p);
    return m ? `${m[1]!}. ${cap(m[2]!.replace(/^you tap /i, "tap "))}` : null;
  },
  (p) => {
    const m = /^(.+? gets? [+-]\S+) and ((?:other )?creatures .+? (?:gain|get) .+?) until end of turn$/i.exec(p);
    return m ? `${m[1]!} until end of turn. ${cap(m[2]!)} until end of turn` : null;
  },
];

const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && lu.effects.length > 0 && !lu.modes;

/** Énergie ou mana payés par l'effet d'avant : leur nombre est X pour la suite (`state.nombrePaye`). */
const enX = (t: string): string =>
  t
    .replace(/\bmana value less than or equal to the amount of \{E\} paid this way\b/gi, "mana value X or less")
    .replace(/\bgets -1\/-1 until end of turn for each \{E\} paid this way\b/gi, "gets -X/-X until end of turn")
    .replace(/\bpays \{1\} for each \{E\} paid this way\b/gi, "pays {X}")
    .replace(/\bthat much damage\b/gi, "X damage")
    .replace(/, where X is the (?:total )?amount of (?:mana|\{E\}) paid this way\b/gi, "")
    .replace(/\bequal to the amount of \{E\} paid this way\b/gi, "equal to X");

/** Textes de plusieurs phrases : la relecture complète, ou `null`. */
const ENTIERS: ((t: string, lire: (texte: string) => SpellEffects) => SpellEffects | null)[] = [
  // Les Licides (Tempête) : redevenir une créature est une action spéciale (`auraDeLicide`).
  (t) => {
    const m = /^~ loses this ability and becomes an Aura enchantment with enchant creature\. Attach it to target creature\. You may pay ((?:\{[^}]+\})+) to end this effect\.?$/i.exec(t);
    return m ? { targets: [{ label: "créature", permanent: { types: ["creature"], notTypes: [] } }], effects: [{ type: "devientAura", target: 0, cout: m[1]! }], unknown: [] } : null;
  },
  // Dromar : « choose a color, then return all creatures of that color to their owners' hands ».
  (t, lire) => {
    const m = /^choose a color, then (.+\bthat color\b.*)$/i.exec(t);
    return m ? parCouleur(m[1]!, lire) : null;
  },
  // Collective Voyage, Mana-Charged Dragon : « each player may pay any amount of mana. … where X is the total amount of mana paid this way ».
  (t, lire) => {
    const m = /^(?:Join forces — )?(?:Starting with you, each player|each player starting with you) may pay any amount of mana\. ([^]+)$/i.exec(t);
    const suite = m && /\bX\b/.test(m[1]!) ? lire(cap(enX(m[1]!))) : null;
    return suite && complet(suite) && suite.targets.length === 0 ? { ...suite, effects: [{ type: "unirLesForces" }, ...suite.effects] } : null;
  },
  // Harnessed Lightning : « Choose target creature. You get {E}{E}{E}, then you may pay any amount of {E}. ~ deals that much damage to that creature. »
  (t, lire) => {
    const m = /^([^]*?\b(?:you|then you) may pay (?:any amount of|one or more) \{E\})\. ([^]+)$/i.exec(t);
    const x = m ? enX(m[2]!) : null;
    return m && x !== m[2] ? siComplet(lire(`${m[1]!}. ${x!}`)) : null;
  },
  // « Choose target creature. … that creature … » : la cible dite à l'endroit où l'effet la touche (elle est de toute façon choisie en lançant le sort, 601.2c).
  (t, lire) => {
    const m = /^Choose (target [^.]+)\. ([^]*\b(?:pay any amount of \{E\}|Counter that spell)[^]*)$/i.exec(t);
    const mot = m && /\b(?:that|the) (?:creature|permanent|spell)\b/gi;
    return m && mot && (m[2]!.match(mot) ?? []).length === 1 ? siComplet(lire(cap(m[2]!.replace(mot, m[1]!)))) : null;
  },
  // Rhystic Circle, et toute capacité activée ou tout sort dont le paiement a plusieurs suites.
  (t) => (/^(?:any player|you) may pay\b/i.test(t) && !/\n/.test(t) ? corpsPeutPayer(t) : null),
];

const siComplet = (lu: SpellEffects): SpellEffects | null => (complet(lu) ? lu : null);

/** Le texte entier, quand la lecture phrase par phrase a échoué ; `null` s'il n'est pas de cette famille. */
export function relireEntier(texte: string, lire: (texte: string) => SpellEffects): SpellEffects | null {
  if (/[•"]/.test(texte)) return null;
  for (const regle of ENTIERS) {
    const lu = regle(texte.trim(), lire);
    if (lu) return lu;
  }
  return null;
}

/** Une lecture par couleur : le joueur choisit la couleur à la résolution. */
function parCouleur(suite: string, lire: (texte: string) => { targets: TargetSpec[]; effects: Effect[]; unknown?: string[] } | null): SpellEffects | null {
  const choix: Record<string, Effect[]> = {};
  let cibles: TargetSpec[] | undefined;
  for (const [lettre, mot] of Object.entries(COULEURS)) {
    const lu = lire(cap(selonLaCouleur(suite, mot)));
    // Persecute, Addle : les cibles sont les mêmes d'une couleur à l'autre.
    if (!lu || lu.unknown?.length || lu.effects.length === 0 || (cibles && JSON.stringify(lu.targets) !== JSON.stringify(cibles))) return null;
    cibles = lu.targets;
    choix[lettre] = lu.effects;
  }
  return { targets: cibles ?? [], effects: [{ type: "choixCouleur", parCouleur: choix }], unknown: [] };
}

/** Phrases isolées qu'aucun lecteur ne connaît, et leur effet. */
function phraseIsolee(p: string, lire: (texte: string) => Lu | null): Effect[] | null {
  let m: RegExpExecArray | null;
  if ((m = /^that player reveals their hand and discards all (white|blue|black|red|green) cards$/i.exec(p))) {
    const colors = [Object.entries(COULEURS).find(([, mot]) => mot === m![1]!.toLowerCase())![0]];
    return [{ type: "defausserFiltre", who: "event", filtre: { types: [], notTypes: [], colors } }];
  }
  if ((m = /^(they|that player) returns? (an? .+?) they control to (?:its|their) owner's hand$/i.exec(p))) {
    const filter = parsePermanentFilter(m[2]!.replace(/^an? /i, ""));
    return filter ? [{ type: "mayPayCost", who: "event", obligatoire: true, cost: { text: "renvoyer un permanent dans la main de son propriétaire", permanentsVers: { filter, count: 1, vers: "hand" } } }] : null;
  }
  if (/^return a card exiled with ~ to the battlefield$/i.test(p)) return [{ type: "revenirDeLExilLie" }];
  if ((m = /^put your choice of an? (.+?) counter on (that creature|enchanted creature|equipped creature)$/i.exec(p))) {
    const lu = lire(`Put your choice of a ${m[1]!} counter on ~`)?.effects.at(-1);
    return lu?.type === "counterSelf" && lu.choiceKinds ? [{ type: "marqueurAuChoix", sur: /^that/i.test(m[2]!) ? "event" : "hote", genres: lu.choiceKinds }] : null;
  }
  // Leshrac's Sigil : « look at that player's hand and choose a card from it. The player discards that card. » (en une phrase : voir `SUITES`).
  if (/^that player discards a card you choose from their hand$/i.test(p)) return [{ type: "revealHand", who: "event", look: true }, { type: "chooseDiscard", who: "event", types: [] }];
  if (/^that player reveals X cards from their hand and discards one you choose$/i.test(p)) return [{ type: "revelerEtDefausser", who: "event", nombre: "X" }];
  // Wrath of the Skies : « destroy each artifact, creature, and enchantment with mana value X or less ».
  if ((m = /^destroy each (.+) with mana value X or less$/i.exec(p))) {
    const e = lire(`Destroy each ${m[1]!}`)?.effects.at(-1);
    return e?.type === "destroyAll" ? [{ ...e, filter: { ...e.filter, manaValueX: "max" } }] : null;
  }
  // Marshland Bloodcaster (118.9) : coût alternatif du prochain sort, proposé en le lançant (`grantedAltCosts`).
  if (/^rather than pay the mana cost of the next spell you cast this turn, you may pay life equal to that spell's mana value$/i.test(p)) return [{ type: "prochainSortEnPv" }];
  return null;
}

/** Phrases isolées dont la cible est nouvelle (la cible est la dernière de la liste). */
function phraseIsoleeCiblee(p: string, lire: (texte: string) => Lu | null): Lu | null {
  let m: RegExpExecArray | null;
  // Tester of the Tangential : « move X +1/+1 counters from ~ onto another target creature ».
  if ((m = /^move (an?|X) (\S+) counters? from ~ onto (another )?target (.+)$/i.exec(p))) {
    const lu = lire(`Move a ${m[2]!} counter from ~ onto target ${m[4]!}`);
    const e = lu?.effects.at(-1);
    if (!lu || e?.type !== "moveCounterSelfToTarget") return null;
    if (m[3]) lu.targets[e.target] = { ...lu.targets[e.target]!, another: true };
    if (/^X$/i.test(m[1]!)) e.nombre = "X";
    return lu;
  }
  // Primal Adversary : « up to X target lands you control become 3/3 Wolf creatures with haste that are still lands ».
  if ((m = /^up to X target (\w+)s( you control)? become (\S+ .+) creatures( with .+?)? that are still lands$/i.exec(p))) {
    const lu = lire(`Target ${m[1]!}${m[2] ?? ""} becomes a ${m[3]!} creature${m[4] ?? ""}. It's still a land`);
    const e = lu?.effects.at(-1);
    if (!lu || e?.type !== "animate" || e.target === undefined) return null;
    lu.targets[e.target] = { ...lu.targets[e.target]!, anyNumber: true, distinct: true, maxX: true };
    e.each = true;
    return lu;
  }
  return null;
}

/** La phrase (dernier recours d'`effects.ts`), relue réécrite ; `lire` relit les phrases d'avant suivies du texte donné. */
export function lireSuitePayee(phrase: string, lire: (texte: string) => Lu | null): Lu | null {
  if (/["•]/.test(phrase)) return null;
  const isolee = phraseIsolee(phrase, lire);
  if (isolee) return { targets: [], effects: isolee };
  const ciblee = phraseIsoleeCiblee(phrase, lire);
  if (ciblee) return ciblee;
  for (const regle of REECRITURES) {
    const formes = regle(phrase);
    for (const forme of formes === null ? [] : [formes].flat()) {
      const lu = lire(forme);
      if (lu) return lu;
    }
  }
  return null;
}

/** « each permanent of that color » → « each white permanent » ; « creatures of that color » → « white creatures ». */
const selonLaCouleur = (texte: string, mot: string): string =>
  texte
    // Darigaaz : « that player reveals their hand and ~ deals damage to the player equal to the number of cards of that color revealed this way ».
    .replace(/^that player reveals their hand and (~ deals damage to )the player (equal to the number of cards of that color) revealed this way/i, "$1that player $2 in their hand")
    .replace(/\b(permanents?|creatures?|cards?|spells?) of that color\b/gi, `${mot} $1`)
    // Mondo Gecko : « becomes that color », « hexproof from that color ».
    .replace(/\b(becomes|from) that color\b/gi, `$1 ${mot}`);

/** Mots d'une suite rendus sous la forme que les lecteurs connaissent ; ici « that card » et « it » sont toujours l'objet de l'événement. */
const SUITES: [RegExp, string][] = [
  [/\breturn that card to your hand\b/gi, "return it to its owner's hand"],
  [/\breturn that card under your control\b/gi, "return that card to the battlefield under your control"],
  [/\bcreate a token that's a copy of that artifact$/gi, "create a token that's a copy of it"],
  [/\buntap the creature\b/gi, "untap enchanted creature"],
  [/^(?:he|she) deals\b/gi, "~ deals"],
  [/^counter ~$/gi, "counter that spell"],
  // Depala, Monstrosity of the Lake, T-45 Power Armor, Bloodthirsty Adversary : une énumération, une phrase par étape (608.2c).
  [/, put (all .+ from among them into your hand), then put the rest\b/gi, ". Put $1. Put the rest"],
  [/^(tap all creatures (.+?)), then put (an? \w+ counter) on each of those creatures$/gi, "$1. Put $3 on each creature $2"],
  [/^untap equipped creature, then put your choice of (.+) counter on it$/gi, "untap equipped creature. Put your choice of $1 counter on equipped creature"],
  [/ and copy them\. /gi, ". Copy them. "],
  [/^(?:look at that player's hand and choose a card from it)\. The player discards that card$/gi, "that player discards a card you choose from their hand"],
  [/^that player reveals X cards from their hand and you choose one of them\. That player discards that card$/gi, "that player reveals X cards from their hand and discards one you choose"],
];

/** Qui paie : les mots du texte, et le joueur (`undefined` : le contrôleur). */
const JOUEURS: [RegExp, Who | undefined][] = [
  [/^you$/i, undefined],
  [/^(?:that player|that attacking player|they|its controller|that creature's controller)$/i, "event"],
  [/^defending player$/i, "defending"],
  // 101.4 : chacun à son tour, jusqu'au premier qui paie (`sauf: "quiconque"`).
  [/^any player$/i, "all"],
  // Innocent Traveler ; Gravestorm : la cible du déclencheur, la première.
  [/^any opponent$/i, "opponents"],
  [/^target opponent$/i, { target: 0 }],
];

/** Le coût en jeu dit au joueur ; `texte` (l'Oracle) si ce coût n'a pas de nom ici. */
const enFrancais = (cout: ResolutionCost, texte: string): string =>
  cout.discard && !cout.discard.filter && !cout.discard.type && !cout.discard.subtype ? `défausser ${cout.discard.count === 1 ? "une carte" : `${cout.discard.count} cartes`}`
    : cout.discard?.count === 1 && cout.discard.filter && !cout.discard.type && !cout.discard.subtype ? `défausser une carte (${permanentLabel({ ...cout.discard.filter, controller: undefined }).replace(/^permanent /, "")})`
    : /^exile /i.test(texte) && cout.exileFromGraveyard ? `exiler ${cout.exileFromGraveyard.count > 1 ? `${cout.exileFromGraveyard.count} ${graveyardLabel(cout.exileFromGraveyard.filter).replace(/^carte\b/, "cartes")}` : `une ${graveyardLabel(cout.exileFromGraveyard.filter)}`}`
    : cout.sacrifice?.count === 1 ? `sacrifier : ${permanentLabel({ ...cout.sacrifice.filter, controller: undefined })}`
    : texte;

/** « {1}{W} any number of times », « {3} and sacrifice an artifact », « {R}{R} or 2 life », « any amount of life », « {2} for each wage counter on it » ; `null` si une partie n'est pas comprise. */
export function coutsProposes(texte: string): ResolutionCost[] | null {
  const t = texte.trim();
  let m: RegExpExecArray | null;
  const mana = (s: string): string | null => (/^(?:\{(?:\d+|[WUBRGCS]|[WUBRGC2]\/[WUBRGC])\})+$/.test(s) ? s : null);
  if ((m = /^(\{.+\}) or (\d+ life)$/i.exec(t)) && mana(m[1]!)) {
    const autre = resolutionCostOf(`pay ${m[2]!}`);
    return autre ? [{ text: `payer ${m[1]!}`, mana: m[1]! }, { ...autre, text: `payer ${parseInt(m[2]!, 10)} PV` }] : null;
  }
  if ((m = /^(\{.+\}) (any number of|up to (\w+)) times$/i.exec(t)) && mana(m[1]!)) {
    const max = m[3] ? NUMBER_WORDS[m[3].toLowerCase()] : undefined;
    return m[3] && !max ? null : [{ text: `payer ${m[1]!}`, mana: m[1]!, fois: { min: 1, ...(max ? { max } : {}) } }];
  }
  if (/^\{X\}$/i.test(t)) return [{ text: "payer {X}", mana: "{1}", fois: { min: 0 } }];
  if (/^any amount of mana$/i.test(t)) return [{ text: "payer du mana", mana: "{1}", fois: { min: 1 } }];
  if ((m = /^any amount of (\{[WUBRG]\})$/i.exec(t))) return [{ text: `payer autant de ${m[1]!} que voulu`, mana: m[1]!, fois: { min: 1 } }];
  if (/^(?:one or more|any amount of) \{E\}$/i.test(t)) return [{ text: "payer de l'énergie", energieAuChoix: true }];
  if (/^any amount of life$/i.test(t)) return [{ text: "payer des PV", vieAuChoix: true }];
  if (/^that much life$/i.test(t)) return [{ text: "payer autant de PV", lifeOf: "event" }];
  if ((m = /^life equal to (.+)$/i.exec(t))) {
    const lifeOf = quantityOf(m[1]!, -1);
    return lifeOf === null ? null : [{ text: `pay ${t}`, lifeOf }];
  }
  if ((m = /^(\{\d+\}) for each (.+)$/i.exec(t)) || (m = /^(\{X\}), where X is (.+)$/i.exec(t))) {
    const quantite = quantityOf(/^\{X\}$/i.test(m[1]!) ? m[2]! : `the number of ${m[2]!.replace(/^(\w+ counter|\w+)\b/, "$1s")}`, -1);
    return quantite === null ? null : [{ text: `payer ${m[1]!}`, manaPar: { quantite, symbole: /^\{X\}$/i.test(m[1]!) ? "{1}" : m[1]! } }];
  }
  if (mana(t)) return [{ text: `payer ${t}`, mana: t }];
  if ((m = /^(\{.+?\}) and (.+)$/i.exec(t)) && mana(m[1]!)) {
    const vie = /^(\d+) life$/i.exec(m[2]!)?.[1];
    const reste = resolutionCostOf(vie ? `pay ${m[2]!}` : m[2]!);
    return reste ? [{ ...reste, text: `payer ${m[1]!} et ${vie ? `${vie} PV` : enFrancais(reste, m[2]!)}`, mana: m[1]! }] : null;
  }
  const seul = resolutionCostOf(`pay ${t}`);
  return seul ? [seul.life !== undefined ? { ...seul, text: `payer ${seul.life} PV` } : seul] : null;
}

/** « sacrifice an artifact or discard a card », « discard a card or pay {2} », « discard your hand » : lus comme les coûts des phrases « … unless … ». */
function coutsEnObjets(texte: string): ResolutionCost[] | null {
  const couts = lireCouts(texte.replace(/ of their choice\b/gi, ""), undefined, -1);
  return couts && couts.map((k) => ({ ...k, text: enFrancais(k, k.text) }));
}

/** Les suites : « If you do, A[. Otherwise, B] », « If they don't, B », « When you do, A », « When you pay this cost one or more times, A ». */
function suites(texte: string): { siPaye?: string; sinon?: string; reflexe?: boolean } | null {
  const t = texte.trim();
  const QUI = "(?:you|they|the player|that player|that opponent|a player|no one)";
  let m: RegExpExecArray | null;
  // Avant « if … does » : personne n'a payé.
  if ((m = /^if no one does, ([^]+)$/i.exec(t))) return { sinon: m[1]! };
  if ((m = new RegExp(`^(?:if ${QUI} (?:do|does|pays?)|(when) (?:you|they) do|(when) you pay this cost one or more times), ([^]+)$`, "i").exec(t))) {
    const non = new RegExp(`^([^]+?)\\. (?:Otherwise|If ${QUI} (?:don't|doesn't)), ([^]+)$`, "i").exec(m[3]!);
    return { siPaye: non ? non[1]! : m[3]!, ...(non ? { sinon: non[2]! } : {}), ...(m[1] || m[2] ? { reflexe: true } : {}) };
  }
  m = new RegExp(`^if ${QUI} (?:don't|doesn't)(?: pay)?, ([^]+)$`, "i").exec(t);
  return m ? { sinon: m[1]! } : null;
}

export function corpsPeutPayer(text: string): SpellEffects | null {
  const lire = (t: string) => parseSpellEffects(cap(t.trim().replace(/\.?$/, ".")), "~");
  if (/^each player starting with you may pay\b/i.test(text)) return siComplet(lire(text));
  // Ezio Auditore da Firenze : « you may pay {W}{U}{B}{R}{G} if that player has 10 or less life. When you do, … ».
  const siCout = /^((?:[^."]+\. (?:Then )?)?you may pay [^.]+?) if ([^.]+)(\. When you do, .+)$/i.exec(text);
  if (siCout) {
    const condition = lire(`If ${siCout[2]!}, draw a card`);
    const lu = corpsPeutPayer(`${siCout[1]!}${siCout[3]!}`);
    const effet = condition.unknown.length === 0 && condition.effects.length === 1 ? condition.effects[0]! : null;
    if (!lu || !effet) return null;
    const { type: _t, who: _w, count: _c, ...cond } = effet as Effect & { who?: unknown; count?: unknown };
    if (Object.keys(cond).length === 0) return null;
    // Sans la condition, on ne peut pas payer : la capacité réflexe n'existe pas.
    for (const e of lu.effects) if (e.type === "mayPayCost") Object.assign(e, cond);
    return lu;
  }
  const m = /^(?:([^"]+?)(?:\. |, then )(?:Then )?)?(you|that player|they|its controller|that creature's controller|defending player|any player|any opponent|target opponent|that attacking player) may (?:pay|(?=discard|sacrifice|exile|reveal|return another|have ~ deal)) ?([^."]+)\. ([^]+)$/i.exec(text);
  if (!m || /\bmay\b/i.test(m[1] ?? "")) return null;
  // Relentless Dead : la cible, choisie avant le paiement, fixe X (107.3) : « another target Zombie creature card with mana value X ».
  const cibleX = /^\{X\}$/i.test(m[3]!) && !m[1] ? /^(If you do, .*\btarget [^.]+?) with mana value X\b([^.]*)$/i.exec(m[4]!.replace(/\.$/, "")) : null;
  if (cibleX) {
    const lu = corpsPeutPayer(`you may pay {0}. ${cibleX[1]!}${cibleX[2]!}.`);
    const paiement = lu?.effects[0];
    if (!lu || paiement?.type !== "mayPayCost" || lu.targets.length !== 1) return null;
    paiement.cost = { text: "payer {X}, la valeur de mana de la carte ciblée", manaPar: { quantite: { q: { manaValueOf: 0 } }, symbole: "{1}" } };
    return lu;
  }
  const joueur = JOUEURS.find(([re]) => re.test(m[2]!));
  const couts = /^(?:discard|sacrifice|exile|reveal|return) /i.test(m[3]!) ? coutsEnObjets(m[3]!) : coutsProposes(m[3]!);
  const suite = suites(m[4]!);
  if (!joueur || !couts || !suite) return null;
  const who = joueur[1];
  const cible = /^target opponent$/i.test(m[2]!);
  if (cible && m[1]) return null;
  const avant: SpellEffects = m[1] ? lire(m[1]) : { targets: cible ? [{ label: "adversaire", player: true, opponent: true }] : [], effects: [], unknown: [] };
  if (avant.unknown.length > 0 || avant.modes) return null;
  const fois = couts[0]!.fois ?? couts[0]!.energieAuChoix;
  // « that many » : le nombre de paiements ; écrit X pour les lecteurs (603.12 : la capacité réflexe le connaît).
  const nombre = (t: string) => (fois ? enX(t).replace(/\bthat many\b/gi, "X").replace(/\bchoose up to X\b/i, "choose any number") : t);
  const out: SpellEffects = { targets: [...avant.targets], effects: [...avant.effects, { type: "mayPayCost", cost: couts[0]!, ...(couts.length > 1 ? { ou: couts.slice(1) } : {}), ...(who ? { who } : {}), ...(who === "all" || who === "opponents" ? { sauf: "quiconque" as const } : {}) }], unknown: [] };
  const ajouter = (t: string, paye: boolean): boolean => {
    // La source d'abord : « put a counter on it » suit l'objet de l'événement, comme dans tout corps de déclencheur.
    const suiteLue = SUITES.reduce((texte, [re, par]) => texte.replace(re, par), nombre(t).replace(/\.$/, ""));
    let lu = lire(suiteLue);
    // Ripples of Undeath : « … put a card from among those cards into your hand » dépend de l'effet d'avant le paiement.
    if (lu.unknown.length > 0 && m[1] && !(paye && suite.reflexe)) {
      const ensemble = lire(`${m[1]!}. ${cap(suiteLue)}`);
      const n = avant.effects.length;
      if (JSON.stringify(ensemble.effects.slice(0, n)) === JSON.stringify(avant.effects) && ensemble.targets.length === avant.targets.length) lu = { ...ensemble, targets: [], effects: ensemble.effects.slice(n) };
    }
    if (lu.unknown.length > 0 || (lu.effects.length === 0 && !lu.modes)) return false;
    if (paye && suite.reflexe) {
      out.effects.push({ type: "reflexive", afterCost: true, effects: { targets: lu.targets, effects: lu.effects, ...(lu.modes ? { modes: lu.modes } : {}), unknown: [] }, ...(couts[0]!.fois && lu.modes ? { modesPayes: true as const } : {}) });
      return true;
    }
    if (lu.modes || lu.effects.some((e) => e.ifPaid !== undefined || (e.type === "mayPayCost" && !e.obligatoire)) || (lu.targets.length > 0 && out.targets.length > 0)) return false;
    out.targets.push(...lu.targets);
    out.effects.push(...lu.effects.map((e) => ({ ...e, ifPaid: paye })));
    return true;
  };
  if (suite.siPaye && !ajouter(suite.siPaye, true)) return null;
  if (suite.sinon && !ajouter(suite.sinon, false)) return null;
  return out;
}
