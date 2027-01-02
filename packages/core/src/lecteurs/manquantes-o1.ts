/**
 * Cartes Commander manquantes, lot O1 : effets qui en remplacent d'autres (« … instead ») que les autres lecteurs ne lisaient pas.
 *
 * Comme `manquantes-s1.ts` : relecture d'un texte resté non lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/manquantes-o1.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpO1 } from "../effects-types-effets-44.js";
import type { StaticCondition } from "../statics-types.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";
import { parseStaticCondition } from "../statics-conditions.js";

type Lire = (texte: string) => SpellEffects;
type Cond = Pick<Effect, "ifCond" | "condNote" | "condNon" | "ifManaSpent" | "ifSacrificed" | "ifExtra" | "ifTargetIs" | "ifCastFromGraveyard" | "ifFlip">;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpO1): Effect => ({ type: "manquantesO1", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? (parseInt(mot, 10) || 0);
const avec = (effects: Effect[], cond: Cond): Effect[] => effects.map((e) => ({ ...e, ...cond }) as Effect);

/** « A. If C, B instead » : B si la condition (vérifiée une seule fois, 608.2c) est remplie, sinon A. Les cibles sont celles de A. */
function aLaPlace(cond: StaticCondition | null, a: SpellEffects, b: Effect[]): SpellEffects | null {
  if (!cond || !complet(a) || b.length === 0) return null;
  const condNote = "a-la-place";
  return { ...a, effects: [...avec(a.effects, { ifCond: cond, condNote, condNon: true }), ...avec(b, { ifCond: cond, condNote })] };
}

const creature = (texte: string, lire: Lire): TargetSpec | null => {
  const r = lire(`Exile ${texte}.`);
  return r.targets.length === 1 && r.unknown.length === 0 ? r.targets[0]! : null;
};

const EPHEMERE_OU_RITUEL = ["instant", "sorcery"];

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const gardeKick = (e: Effect, ifKicked: boolean): Effect => Object.assign(e, { ifKicked });

const MOTIFS: Motif[] = [
  // Delay (702.62).
  [/^Counter target spell\. If (?:the|that) spell is countered this way, exile it with (\w+) time counters on it instead of putting it into its owner's graveyard\. If it doesn't have suspend, it gains suspend\.$/i, (m, lire) => {
    const r = lire("Counter target spell.");
    const n = nombre(m[1]!);
    return complet(r) && n ? lu([lot({ op: "contrerEtSuspendre", cible: 0, n })], r.targets) : null;
  }],
  // Invoke Calamity.
  [/^You may cast up to (\w+) instant and\/or sorcery spells with total mana value (\d+) or less from your graveyard and\/or hand without paying their mana costs\. If those spells would be put into your graveyard, exile them instead\. Exile ~\.$/i, (m) => {
    const max = nombre(m[1]!);
    return max ? { ...lu([{ type: "castFree", from: "handOrGraveyard", any: true, max, totalMv: parseInt(m[2]!, 10), exileInstead: true, filter: { types: EPHEMERE_OU_RITUEL } }]), exileSelf: true } : null;
  }],
  // Accumulate Wisdom, See the Truth.
  [/^(Look at the top (\w+) cards of your library\. Put one of those cards into your hand and the rest on the bottom of your library in any order\.) (?:Put each of those cards into your hand instead if ([^.]+)|If ~ was cast from anywhere other than your hand, put each of those cards into your hand instead)\.$/i, (m, lire) => {
    const tout = lire(`Look at the top ${m[2]!} cards of your library. Put them into your hand.`);
    return complet(tout) ? aLaPlace(m[3] ? parseStaticCondition(m[3]) : { kind: "sourceCeTour", quoi: "horsMain" }, lire(m[1]!), tout.effects) : null;
  }],
  // Abstruse Appropriation : seul le mana incolore paie comme s'il était de toute couleur (609.4b).
  [/^(Exile target nonland permanent\. You may cast that card for as long as it remains exiled, and you may spend) colorless( mana as though it were mana of any color to cast that spell\.)$/i, (m, lire) => {
    const r = lire(`${m[1]!}${m[2]!}`);
    return complet(r) ? { ...r, effects: r.effects.map((e) => (e.type === "permissionExil" ? { type: "permissionExil", from: e.from, castOnly: true, until: "exiled", incoloreLibre: true } : e)) } : null;
  }],
  // The Great Work (chapitre III).
  [/^(Until end of turn, you may cast instant and sorcery spells from any graveyard\. If a spell cast this way would be put into a graveyard, exile it instead\.)( .+)?$/i, (m, lire) => {
    const suite = m[2] ? lire(m[2].trim()) : lu([]);
    return suite.unknown.length === 0
      ? { ...suite, effects: [{ type: "statiqueTour", statique: { kind: "permissionDeJouer", zone: "cimetiere", tousLesCimetieres: true, exileSpell: true, sorts: [{ types: ["instant"] }, { types: ["sorcery"] }] } }, ...suite.effects] }
      : null;
  }],
  // Detection Tower.
  [/^Until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof\.$/i, () => lu([{ type: "statiqueTour", statique: { kind: "malgreTalisman", joueurs: true } }])],
  // Delirium : « that player » est l'adversaire dont c'est le tour (le sort ne se lance que pendant son tour).
  [/^Tap target creature that player controls\. That creature deals damage equal to its power to the player\. (Prevent all combat damage that would be dealt to and dealt by the creature this turn\.)$/i, (m, lire) => {
    const r = lire(`Tap target creature an opponent controls. That creature deals damage equal to its power to its controller. ${m[1]!.replace("by the creature", "by that creature")}`);
    return complet(r) ? { ...r, targets: r.targets.map((t) => ({ ...t, duJoueurActif: true as const })) } : null;
  }],
  // Quicksilver Elemental.
  [/^~ gains all activated abilities of target creature until end of turn\.$/i, (_m, lire) => {
    const t = creature("target creature", lire);
    return t ? lu([lot({ op: "gagnerActivees", cible: 0 })], [t]) : null;
  }],
  // Intellect Devourer.
  [/^each opponent exiles a card from their hand until ~ leaves the battlefield\.$/i, () => lu([lot({ op: "exilerDeLeurMain" })])],
  // Curse of Hospitality.
  [/^that player exiles the top card of their library\. Until end of turn, that creature's controller may play that card and they may spend mana as though it were mana of any color to cast that spell\.$/i, () => lu([lot({ op: "exilerPourLAttaquant" })])],
  // Green Sun's Twilight.
  [/^Reveal the top X plus one cards of your library\. Choose a creature card and\/or a land card from among them\. Put those cards into your hand and the rest on the bottom of your library in a random order\. If X is (\d+) or more, instead put the chosen cards onto the battlefield or into your hand and the rest on the bottom of your library in a random order\.$/i, (m) => lu([lot({ op: "creatureEtTerrain", seuil: parseInt(m[1]!, 10) })])],
  // Bilbo.
  [/^you may cast an artifact, instant, or sorcery spell from your graveyard\. If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead\.$/i, () => lu([{ type: "castFree", from: "graveyard", pay: true, exileInstead: true, exilSiSort: true, filter: { types: ["artifact", ...EPHEMERE_OU_RITUEL] } }])],
  // Bane's Contingency.
  [/^(Counter target spell\.) If that spell targets a commander you control, instead counter that spell, scry (\d+), then draw a card\.$/i, (m, lire) => {
    const b = lire(`Counter target spell. Scry ${m[2]!}, then draw a card.`);
    return complet(b) ? aLaPlace({ kind: "cibleViseTonCommandant" }, lire(m[1]!), b.effects) : null;
  }],
  // Mythos of Snapdax.
  [/^(Each player chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest\.) If ((?:\{[WUBRG]\})+) was spent to cast ~, you choose the permanents for each player instead\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    const symbols = m[2]!.replace(/[{}]/g, "");
    return complet(r) ? lu([...avec(r.effects, { ifManaSpent: { symbols, not: true } }), ...avec([lot({ op: "garderPourChacun", types: ["artifact", "creature", "enchantment", "planeswalker"] })], { ifManaSpent: { symbols } })]) : null;
  }],
  // Dragon's Fire.
  [/^As an additional cost to cast ~, you may reveal an? (\w+) card from your hand or choose an? \1 you control\. (~ deals \d+ damage to target creature or planeswalker\.) If you revealed an? \1 card or chose an? \1 as you cast ~, ~ deals damage equal to the power of that card or creature instead\.$/i, (m, lire) => {
    const r = lire(`As an additional cost to cast this spell, you may behold a ${m[1]!}.\n${m[2]!}`);
    return complet(r) && r.optionalCost ? { ...r, effects: [...avec(r.effects, { ifExtra: false }), ...avec([lot({ op: "blesserForceMontree", cible: 0 })], { ifExtra: true })] } : null;
  }],
  // Secret of Bloodbending (723).
  [/^(As an additional cost to cast ~, you may waterbend \{10\}\.) You control target opponent during their next combat phase\. If ~'s additional cost was paid, you control that player during their next turn instead\. Exile ~\.$/i, (_m, lire) => {
    const r = lire("As an additional cost to cast this spell, you may waterbend {10}.\nYou control target opponent during their next turn.");
    return complet(r) && r.optionalCost ? { ...r, exileSelf: true, effects: [...avec([lot({ op: "controlerCombat", cible: 0 })], { ifExtra: false }), ...avec(r.effects, { ifExtra: true })] } : null;
  }],
  // Urdnan.
  [/^(target attacking creature with a \+1\/\+1 counter on it gains first strike until end of turn\.) If that creature has two or more \+1\/\+1 counters on it, it gains double strike until end of turn instead\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    const e = r.effects[0];
    return complet(r) && e?.type === "pumpTarget" ? { ...r, effects: [{ ...e, ifTargetIs: { target: 0, minCounters: { kind: "+1/+1", atLeast: 2 }, not: true } }, { ...e, keywords: ["double strike"], ifTargetIs: { target: 0, minCounters: { kind: "+1/+1", atLeast: 2 } } }] } : null;
  }],
  // Shilgengar : la première capacité.
  [/^Create a Blood token\. If you sacrificed an? ([A-Z]\w+) this way, create a number of Blood tokens equal to its toughness instead\.$/, (m, lire) => {
    const r = lire("Create a Blood token.");
    const e = r.effects[0];
    return complet(r) && e?.type === "namedToken" ? lu([{ ...e, ifSacrificed: { type: m[1]!, not: true } }, { ...e, count: { q: { sacrificed: "toughness" } }, ifSacrificed: { type: m[1]! } }]) : null;
  }],
  // Shilgengar : la seconde.
  [/^Return each creature card from your graveyard to the battlefield with a finality counter on it\. Those creatures are ([A-Z]\w+?)s in addition to their other types\.$/, (m) => lu([lot({ op: "ramenerToutFinal", sousType: m[1]! })])],
  // Yidaro (702.29).
  [/^shuffle (?:it|~) into your library from your graveyard\. If you've cycled a card named ~ (\w+) or more times this game, put (?:it|~) onto the battlefield from your graveyard instead\.$/i, (m) => {
    const n = nombre(m[1]!);
    return n ? lu([lot({ op: "recyclerVersJeu", n })]) : null;
  }],
  // Back for Seconds.
  [/^(Return up to two target creature cards from your graveyard to your hand\.) If ~ was bargained, you may put one of those cards with mana value (\d+) or less onto the battlefield instead of putting it into your hand\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) && r.targets.length === 2 ? lu([lot({ op: "reprendreUneEnJeu", cibles: [0, 1], mv: parseInt(m[2]!, 10) })], r.targets) : null;
  }],
  // Gandalf's Sanction, Ravenous Tyrannosaurus (120.4a).
  [/^(.+ deals? (?:X damage|damage equal to its power) to (?:up to one other )?target creature(?:, where X is [^.]+)?\.) Excess damage is dealt to that creature's controller instead\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    const e = r.effects[0];
    return complet(r) && r.effects.length === 1 && e?.type === "damage" && typeof e.target === "number" ? { ...r, effects: [lot({ op: "blesserExcesAuControleur", cible: e.target as number, montant: e.amount })] } : null;
  }],
  // Megatron, Destructive Force.
  [/^you may sacrifice another artifact\. When you do, ~ deals damage equal to the sacrificed artifact's mana value to target creature\. If excess damage would be dealt to that creature this way, instead that damage is dealt to that creature's controller and you convert ~\.$/i, (_m, lire) => {
    const r = lire("You may sacrifice another artifact. When you do, ~ deals damage equal to the sacrificed artifact's mana value to target creature.");
    const ref = r.effects.find((e) => e.type === "reflexive");
    const e = ref?.type === "reflexive" ? ref.effects.effects[0] : undefined;
    if (!complet(r) || ref?.type !== "reflexive" || e?.type !== "damage" || typeof e.target !== "number") return null;
    return { ...r, effects: r.effects.map((x) => x === ref ? { ...ref, effects: { ...ref.effects, effects: [lot({ op: "blesserExcesAuControleur", cible: e.target as number, montant: e.amount, convertir: true })] } } : x) };
  }],
  // The Eagles Are Coming!
  [/^Kicker ((?:\{[^}]+\})+) Choose target creature you own\. If ~ was kicked, instead choose any number of target creatures you own\. Return each chosen creature to your hand\. At the beginning of the next upkeep, create an? (.+? creature token(?: with [a-z ]+?)?) for each creature returned to your hand this way\.$/i, (m, lire) => {
    const r = lire(`Kicker ${m[1]!}\nReturn target creature you own to your hand. If ~ was kicked, instead return any number of target creatures you own to your hand.`);
    if (!complet(r) || r.effects.length !== 2 || r.effects.some((e) => e.type !== "bounce") || !complet(lire(`Create a ${m[2]!}.`))) return null;
    const jeton = m[2]!;
    return { ...r, effects: [gardeKick(lot({ op: "renvoyerPuisJetons", depuis: 0, jeton }), false), gardeKick(lot({ op: "renvoyerPuisJetons", depuis: 1, tous: true, jeton }), true)] };
  }],
  // Sorcerous Squall.
  [/^(Target opponent mills \w+ cards), then you may cast an instant or sorcery spell from that player's graveyard without paying its mana cost\. If that spell would be put into a graveyard, exile it instead\.$/i, (m, lire) => {
    const r = lire(`${m[1]!}.`);
    return complet(r) ? { ...r, effects: [...r.effects, { type: "castFree", from: "cimetiereDe", de: 0, exileInstead: true, filter: { types: EPHEMERE_OU_RITUEL } }] } : null;
  }],
  // Talent of the Telepath.
  [/^Target opponent reveals the top (\w+) cards of their library\. You may cast an instant or sorcery spell from among them without paying its mana cost\. Then that player puts the rest into their graveyard\. Spell mastery [—-] If (there are two or more instant and\/or sorcery cards in your graveyard), you may cast up to two instant and\/or sorcery spells from among the revealed cards instead of one\.$/i, (m, lire) => {
    const cible = lire("Target opponent mills seven cards.").targets;
    const e: Extract<Effect, { type: "castFree" }> = { type: "castFree", from: "dessusDe", de: 0, count: nombre(m[1]!), reveal: true, rest: "graveyard", filter: { types: EPHEMERE_OU_RITUEL } };
    return cible.length === 1 ? aLaPlace(parseStaticCondition(m[2]!), lu([e], cible), [{ ...e, any: true, max: 2 }]) : null;
  }],
  // Starnheim Unleashed.
  [/^Create an? (.+?) creature token with ([^.]+)\. If ~ was foretold, create X of those tokens instead\.$/i, (m, lire) => {
    const x = lire(`Create X ${m[1]!} creature tokens with ${m[2]!}.`);
    return complet(x) ? aLaPlace({ kind: "sourceCeTour", quoi: "presagee" }, lire(`Create a ${m[1]!} creature token with ${m[2]!}.`), x.effects) : null;
  }],
  // Increasing Confusion.
  [/^(Target player mills X cards\.) If ~ was cast from a graveyard, that player mills twice that many cards instead\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    const e = r.effects[0];
    return complet(r) && e?.type === "mill" ? { ...r, effects: [{ ...e, ifCastFromGraveyard: false }, { ...e, count: { q: { xPaid: true }, times: 2 }, ifCastFromGraveyard: true }] } : null;
  }],
  // Mavinda.
  [/^(You may cast target instant or sorcery card from your graveyard this turn\.) If that spell doesn't target a creature you control, it costs \{(\d+)\} more to cast this way\. If that spell would be put into your graveyard, exile it instead\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([lot({ op: "lancerDuCimetiereCher", cible: 0, surcout: parseInt(m[2]!, 10) })], r.targets) : null;
  }],
  // Robber of the Rich.
  [/^exile the top card of their library\. During any turn you attacked with an? ([A-Z]\w+), you may cast that card and you may spend mana as though it were mana of any color to cast that spell\.$/i, (m) => lu([lot({ op: "volerEnAttaquant", sousType: m[1]! })])],
  // Goblin Charbelcher.
  [/^(Reveal cards from the top of your library until you reveal a land card\. ~ deals damage equal to the number of nonland cards revealed this way to any target\.) If the revealed land card was an? (\w+), ~ deals double that damage instead\. (Put the revealed cards on the bottom of your library in any order\.)$/i, (m, lire) => {
    const r = lire(`${m[1]!} ${m[3]!}`);
    return complet(r) && r.effects.some((e) => e.type === "damage") ? { ...r, effects: r.effects.map((e) => e.type === "damage" ? lot({ op: "blesserSelonReveles", cible: 0, double: m[2]! }) : e) } : null;
  }],
  // Cut Propulsion.
  [/^(Target creature deals damage to itself equal to its power\.) If that creature has (\w+), it deals twice that much damage to itself instead\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    const e = r.effects[0];
    return complet(r) && e?.type === "damageSelf" ? { ...r, effects: [{ ...e, ifTargetIs: { target: 0, keyword: majuscule(m[2]!.toLowerCase()), not: true } }, { ...e, fois: 2, ifTargetIs: { target: 0, keyword: majuscule(m[2]!.toLowerCase()) } }] } : null;
  }],
  // Fated Clash.
  [/^(Target creature you control) and (target creature an opponent controls) each gain (indestructible) until end of turn\. Then destroy all creatures\.$/i, (m, lire) => {
    const r = lire(`${m[1]!} gains ${m[3]!} until end of turn. ${majuscule(m[2]!)} gains ${m[3]!} until end of turn. Destroy all creatures.`);
    return complet(r) ? r : null;
  }],
  // Judgment of Alexander.
  [/^Prevent all damage that would be dealt to you this turn by sources your opponents control\. Whenever damage from a creature is prevented this way, each commander creature you control deals damage equal to its power to that creature\.$/i, () => lu([{ type: "preventDamage", to: { you: true }, by: { notYours: true }, thenFrom: { types: ["creature"] }, then: [{ type: "reflexive", effects: lu([lot({ op: "commandantsFrappent" })]) }] }])],
  // Anoint with Affliction.
  [/^Exile target creature if it has mana value (\d+) or less\. (?:Corrupted [—-] )?Exile that creature instead if its controller has (\w+) or more poison counters\.$/i, (m, lire) => {
    const t = creature("target creature", lire);
    return t && nombre(m[2]!) ? lu([lot({ op: "exilerSiFaible", cible: 0, mv: parseInt(m[1]!, 10), poison: nombre(m[2]!) })], [t]) : null;
  }],
  // Teachings of the Archaics.
  [/^If (.+?), draw (\w+) cards\. Draw (\w+) cards instead if ([^.]+)\.$/i, (m, lire) => {
    const [c1, c2] = [parseStaticCondition(m[1]!), parseStaticCondition(m[4]!)];
    const [a, b] = [lire(`Draw ${m[2]!} cards.`), lire(`Draw ${m[3]!} cards.`)];
    if (!c1 || !c2 || !complet(a) || !complet(b)) return null;
    return lu([...avec(a.effects, { ifCond: { kind: "all", conds: [c1, { kind: "not", cond: c2 }] }, condNote: "premier" }), ...avec(b.effects, { ifCond: { kind: "all", conds: [c2, { kind: "not", cond: { kind: "all", conds: [c1, { kind: "not", cond: c2 }] } }] }, condNote: "second" })]);
  }],
  // Wishing Well.
  [/^(Put a (\w+) counter on ~\. When you do, you may cast target instant or sorcery card with mana value equal to the number of \2 counters on ~ from your graveyard without paying its mana cost\.) If that spell would be put into your graveyard, exile it instead\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    if (!complet(r) || !r.effects.some((e) => e.type === "reflexive" && e.effects.effects[0]?.type === "castGraveyardFree")) return null;
    return { ...r, effects: r.effects.map((e) => e.type === "reflexive" ? { ...e, effects: { ...e.effects, effects: e.effects.effects.map((x) => x.type === "castGraveyardFree" ? { ...x, exileInstead: true } : x) } } : e) };
  }],
  // Desperate Gambit.
  [/^Choose a source you control and flip a coin\. If you win the flip, the next time that source would deal damage this turn, it deals double that damage instead\. If you lose the flip, the next time it would deal damage this turn, prevent that damage\.$/i, () => lu([lot({ op: "doubleOuRien" })])],
  // Jeska : le troisième mode (« 0 »).
  [/^Choose target creature\. Until your next turn, if that creature would deal combat damage to one of your opponents, it deals triple that damage to that player instead\.$/i, (_m, lire) => {
    const t = creature("target creature", lire);
    return t ? lu([lot({ op: "modifierBlessures", cible: 0, jusquATonTour: true, texte: "If a creature would deal combat damage to an opponent, it deals triple that damage instead" })], [t]) : null;
  }],
  // Taii Wakeen.
  [/^(If a source you control would deal noncombat damage to a permanent or player) this turn, it deals that much damage plus X instead\.$/i, (m) => lu([lot({ op: "modifierBlessures", texte: `${m[1]!}, it deals that much damage plus X instead` })])],
  // Fblthp : l'arrivée.
  [/^draw a card\. If it entered from your library or was cast from your library, draw two cards instead\.$/i, () => lu([lot({ op: "piocherSelonProvenance" })])],
  // Fblthp : le mélange.
  [/^shuffle ~ into its owner's library\.$/i, () => lu([lot({ op: "melangerSource" })])],
  // Biomancer's Familiar.
  [/^The next time target creature adapts this turn, it adapts as though it had no \+1\/\+1 counters on it\.$/i, (_m, lire) => {
    const t = creature("target creature", lire);
    return t ? lu([lot({ op: "adaptationLibre", cible: 0 })], [t]) : null;
  }],
  // Omnath, Locus of All.
  [/^look at the top card of your library\. You may reveal that card if it has three or more colored mana symbols in its mana cost\. If you do, add three mana in any combination of its colors and put it into your hand\. If you don't reveal it, put it into your hand\.$/i, () => lu([lot({ op: "regarderTroisSymboles" })])],
  // Azula : deux phrases déjà lues, le même adversaire ciblé.
  [/^(target opponent exiles a nontoken creature they control), then they (exile a nonland card from their graveyard)\.$/i, (m, lire) => {
    const a = lire(`${majuscule(m[1]!)}.`);
    const b = lire(`Target opponent ${m[2]!.replace(/^exile/i, "exiles")}.`);
    return complet(a) && complet(b) ? { ...a, effects: [...a.effects, ...b.effects] } : null;
  }],
];

/** Let's Play a Game : « Choose one. If C, choose one or more instead. » : les mêmes modes que « you may choose … instead » (Flame of Anor). */
function modesSi(texte: string, lire: Lire): SpellEffects | null {
  const m = /^(?:[A-Z][a-z]+ — )?(Choose one\. If [^.•\n]+), choose (one or more) instead\.\s*(?=•)/i.exec(texte);
  if (!m) return null;
  const r = lire(`${m[1]!}, you may choose ${m[2]!} instead.\n${texte.slice(m[0].length)}`);
  return r.unknown.length === 0 && r.modes?.maxSi ? r : null;
}

/** Le premier motif qui lit ce texte entier. */
function unMotif(t: string, lire: Lire): SpellEffects | null {
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (res) return res;
  }
  return null;
}

export function relireManquantesO1(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) {
    // Molten Collapse : le rappel entre parenthèses de la condition cache les modes.
    const sansRappel = oracleText.replace(/(choose both instead\.) \(You descended [^)]*\)/i, "$1");
    return modesSi(oracleText, lire) ?? (sansRappel !== oracleText ? lire(sansRappel) : null);
  }
  const propre = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "").trim();
  const entier = unMotif(propre.replace(/\s+/g, " "), lire);
  if (entier) return entier;
  // Une ligne à part (coût supplémentaire, mot-clé, moment) : elle reste à sa place, lue seule.
  const lignes = propre.split("\n").filter((l) => l.trim() !== "");
  if (lignes.length < 2) return null;
  for (let i = 0; i < lignes.length; i++) {
    const res = unMotif(lignes[i]!.trim(), lire);
    if (!res) continue;
    const reste = lignes.filter((_, k) => k !== i).join("\n");
    const autre = lire(reste);
    if (autre.unknown.length > 0 || autre.effects.length > 0 || autre.targets.length > 0) return null;
    return { ...autre, ...res, unknown: [] };
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : seulement les motifs de ce module, lus sur le corps entier. */
export function corpsManquantesO1(texte: string): SpellEffects | null {
  const res = relireManquantesO1(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
