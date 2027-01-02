/**
 * Cartes Commander manquantes, lot O2 : copies (707) que les autres lecteurs ne lisaient pas.
 *
 * Comme `manquantes-s1.ts` : relecture d'un texte resté non lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/manquantes-o2.ts`.
 */
import type { CopyExcept, Effect, PermanentFilter, SpellEffects, TargetSpec } from "../effects-types.js";
import { parseStaticCondition } from "../statics.js";
import type { OpO2 } from "../effects-types-effets-46.js";
import { amount } from "../effects-filters.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";
import { parseCopyExcept } from "../effects-helpers.js";
import { parseTriggerBody } from "../triggers-corps.js";

type Lire = (texte: string) => SpellEffects;
/** `facultatif` : « you may … » en tête du corps d'une capacité déclenchée (`TriggeredAbility.optional`). */
type Lu = SpellEffects & { facultatif?: true };

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpO2): Effect => ({ type: "manquantesO2", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? (typeof amount(mot) === "number" ? (amount(mot) as number) : 0);

/** Une phrase lue, puis ces effets ; `null` si elle n'est pas lue entière. */
function puis(r: SpellEffects, ...suite: Effect[]): SpellEffects | null {
  return complet(r) ? { ...r, effects: [...r.effects, ...suite] } : null;
}

/** La cible nommée par « target … ». */
const cibleDe = (texte: string, lire: Lire): TargetSpec | null => {
  const r = lire(`Exile ${texte}.`);
  return r.targets.length === 1 && r.unknown.length === 0 ? r.targets[0]! : null;
};

/** « except … » lu comme pour un jeton copie. */
const exception = (texte: string): CopyExcept | null => parseCopyExcept(texte) ?? null;

/** 205.2a : les types d'une carte non-terrain. */
const TYPES_NON_TERRAIN: [string, string][] = [["artifact", "artefact"], ["battle", "bataille"], ["creature", "créature"], ["enchantment", "enchantement"], ["instant", "éphémère"], ["kindred", "kindred"], ["planeswalker", "planeswalker"], ["sorcery", "rituel"]];

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => Lu | null];

const MOTIFS: Motif[] = [
  // --- Jetons copies ---
  // Ultron.
  [/^(Create a token that's a copy of .+?\.) If the token isn't a creature, it becomes an? (\d+)\/(\d+) ((?:[A-Z]\w+ )+)creature in addition to its other types\.$/, (m, lire) => puis(lire(m[1]!), lot({ op: "animerJetons", power: +m[2]!, toughness: +m[3]!, sousTypes: m[4]!.trim().split(" ") }))],
  // Firion : la phrase qui suit la capacité entre guillemets.
  [/^(Create a token that's a copy of it, except it has "[^"]+\.") ((?:Sacrifice|Exile) that token at the beginning of the next (?:end step|upkeep)\.)$/i, (m, lire) => {
    const b = lire(`Create a token that's a copy of it. ${m[2]!}`);
    const a = lire(m[1]!);
    return complet(a) && complet(b) && b.effects.length === 2 ? { ...a, effects: [...a.effects, b.effects[1]!] } : null;
  }],
  // Court of Vantress.
  [/^Choose (up to one other target enchantment or artifact)\. If you're the monarch, you may create a token that's a copy of it\. If you're not the monarch, you may have ~ become a copy of it, except it has this ability\.$/i, (m, lire) => {
    const t = cibleDe(m[1]!, lire);
    return t ? lu([lot({ op: "jetonOuDevenir", cible: 0 })], [t]) : null;
  }],
  // Yenna.
  [/^Choose (target enchantment you control) that doesn't have the same name as another permanent you control\. (Create a token that's a copy of )it(, except it isn't legendary)\. If the token is an Aura, (untap ~, then scry 2)\.$/i, (m, lire) => {
    const r = lire(`${m[2]!}${m[1]!}${m[3]!}.`);
    const b = lire(`${majuscule(m[4]!)}.`);
    const t = r.targets[0];
    if (!complet(r) || !complet(b) || r.targets.length !== 1 || !t?.permanent) return null;
    return { ...r, targets: [{ ...t, permanent: { ...t.permanent, nomUniqueChezToi: true } }], effects: [...r.effects, lot({ op: "siJetonAura", effets: b.effects })] };
  }],
  // Ochre Jelly (et la capacité retardée qu'elle crée).
  [/^Create a token that's a copy of (?:it|~) at the beginning of the next end step\. The token enters with half that many \+1\/\+1 counters on it, rounded down\.$/i, () => lu([lot({ op: "scissionPlusTard" })])],
  [/^Create a token that's a copy of ~\. The token enters with (\d+) \+1\/\+1 counters on it\.$/i, (m) => lu([lot({ op: "jetonDeLaSource", n: +m[1]! })])],
  // Arna Kennerüd.
  [/^(Double the number of each kind of counter on it\.) Then for each nontoken permanent attached to it, create a token that's a copy of that permanent attached to that creature\.$/i, (m, lire) => puis(lire(m[1]!), lot({ op: "copierAttaches", a: "event", nonJeton: true }))],
  // Stangg.
  [/^(Create [A-Z][\w ]+, a legendary .+? creature token\.) It enters tapped and attacking\. For each Aura and Equipment attached to ~, create a token that's a copy of it attached to [A-Z][\w ]+\. Sacrifice all tokens created this way at the beginning of the next end step\.$/, (m, lire) => {
    const r = lire(m[1]!);
    const jeton = r.effects[0];
    return r.effects.length === 1 && jeton?.type === "token" ? puis({ ...r, effects: [{ ...jeton, tapped: true, attacking: true }] }, lot({ op: "copierAttaches", a: "source", surLeJeton: true }), lot({ op: "sacrifierCreesPlusTard" })) : null;
  }],
  // Altaïr.
  [/^Exile (up to one target .+? card from your graveyard) with a (\w+) counter on it\. Then for each creature card you own in exile with an? \2 counter on it, create a tapped and attacking token that's a copy of it\. Exile those tokens at end of combat\.$/i, (m, lire) => {
    const fin = lire("Create a tapped and attacking token that's a copy of it. Exile it at end of combat.").effects.at(-1);
    return fin?.type === "delayedObject" ? puis(lire(`Exile ${m[1]!}.`), { type: "counterExiled", kind: m[2]!.toLowerCase(), count: 1 }, lot({ op: "jetonsDesMarquees", marqueur: m[2]!.toLowerCase() }), fin) : null;
  }],
  // The Animus.
  [/^(Exile up to one target .+? card from a graveyard) with a (\w+) counter on it\.$/i, (m, lire) => puis(lire(`${m[1]!}.`), { type: "counterExiled", kind: m[2]!.toLowerCase(), count: 1 })],
  [/^Until your next turn, (target legendary creature you control) becomes a copy of target creature card in exile with a (\w+) counter on it\.$/i, (m, lire) => {
    const t = cibleDe(m[1]!, lire);
    return t ? lu([{ type: "devientCopie", sujet: { cible: 0 }, modele: { cible: 1 }, duration: "untilYourNextTurn" }], [t, { label: "carte de créature exilée avec le marqueur voulu", exiledFaceUp: true, exileeMarquee: { marqueur: m[2]!.toLowerCase(), type: "Creature" } }]) : null;
  }],
  // Grub.
  [/^(You may blight (\d+)\.) If you do, create a tapped and attacking token that's a copy of the blighted creature, except (it has ".+")$/i, (m, lire) => {
    const r = lire(`${m[1]!} If you do, draw a card.`);
    const except = exception(m[3]!);
    return complet(r) && except ? { ...r, effects: [...r.effects.slice(0, -1), { type: "manquantesO2", op: { op: "copierFletrie", except }, ifPaid: true }] } : null;
  }],
  // Coiling Rebirth : « that creature » est la cible, revenue en jeu.
  [/^(.*Return target creature card from your graveyard to the battlefield\. Then if the gift was promised) and that creature isn't legendary, (create a token that's a copy of that creature, except it's 1\/1\.)$/i, (m, lire) => {
    const r = lire(`${m[1]!}, ${m[2]!}`);
    const e = r.effects.at(-1);
    return complet(r) && e?.type === "copyEventCard" && e.except ? { ...r, effects: [...r.effects.slice(0, -1), { type: "jetonsCopies", de: "cible", target: 0, except: e.except, ifGift: true, ifTargetIs: { target: 0, etat: { permanent: { types: [], notTypes: [], legendary: true } }, not: true } }] } : null;
  }],
  // Sin, Spira's Punishment.
  [/^Exile a permanent card from your graveyard at random, then create a tapped token that's a copy of that card\. If the exiled card is a land card, repeat this process\.$/i, () => lu([lot({ op: "exilerAuHasardEtCopier" })])],
  // Lucy MacLean.
  [/^You may have target player other than its controller create a token that's a copy of it, then you draw a card if an opponent created a token this way\.$/i, () => ({ ...lu([lot({ op: "jetonPourLeJoueur", cible: 0 })], [{ label: "joueur autre que le contrôleur du jeton", player: true, saufEvenement: true }]), facultatif: true })],
  // Twilight Diviner.
  [/^Create a token that's a copy of one of them\.$/i, () => lu([{ type: "jetonsCopies", de: "lot", une: true }])],
  // Dual Nature, Imperial Mask.
  [/^Its controller creates a token that's a copy of that creature\.$/i, () => lu([{ type: "jetonsCopies", de: "event", qui: "event" }])],
  [/^Exile all tokens with the same name as that creature\.$/i, () => lu([lot({ op: "exilerJetonsHomonymes" })])],
  [/^Exile all tokens created with ~\.$/i, () => lu([lot({ op: "exilerJetonsDeLaSource" })])],
  [/^Each of your teammates creates a token that's a copy of ~\.$/i, () => lu([lot({ op: "jetonsDesCoequipiers" })])],
  // Grist.
  [/^(Create a 1\/1 black and green Insect creature token, then mill two cards\.) Put an? (\w+) counter on the token if a (black) card was milled this way\.$/i, (m, lire) => puis(lire(m[1]!), lot({ op: "marqueurSiMeulee", marqueur: m[2]!.toLowerCase(), couleur: "B" }))],
  [/^For each creature card in your graveyard, create a token that's a copy of it, except (.+?)\.?$/i, (m) => {
    const except = exception(m[1]!);
    return except ? lu([lot({ op: "jetonsDuCimetiere", except })]) : null;
  }],
  // Leonardo da Vinci.
  [/^(Draw a card, then discard a card\.) If the discarded card was an (artifact) card, exile it from your graveyard\. If you do, (create a token that's a copy of )it(, except .+)$/i, (m, lire) => {
    const r = lire(`${majuscule(m[3]!)}target creature${m[4]!}`);
    const e = r.effects[0];
    return complet(r) && e?.type === "copyTarget" && e.except ? puis(lire(m[1]!), lot({ op: "exilerDefaussee", type: "Artifact" }), { type: "jetonsCopies", de: "exiled", siExile: true, except: e.except }) : null;
  }],
  // Daretti.
  [/^Choose target artifact card in a graveyard or artifact on the battlefield\. Create (\w+) tokens that are copies of it\.$/i, (m) => lu([{ type: "jetonsCopies", de: "cible", target: 0, nombre: nombre(m[1]!) }], [{ label: "carte d'artefact d'un cimetière ou artefact sur le champ de bataille", permanent: { types: ["artifact"], notTypes: [] }, graveyard: { types: ["artifact"], whose: "any" } }])],
  // Soul Separator.
  [/^(Exile target creature card from your graveyard\.) Create a token that's a copy of that card, except (.+?)\. Create a black Zombie creature token with power equal to that card's power and toughness equal to that card's toughness\.$/i, (m, lire) => {
    const except = exception(m[2]!);
    return except ? puis(lire(m[1]!), { type: "jetonsCopies", de: "exiled", siExile: true, except }, lot({ op: "zombieDeLaCarte", cible: 0 })) : null;
  }],

  // --- Devenir une copie ---
  // Taskmaster.
  [/^Until your next turn, ~ becomes a copy of up to one target creature on the battlefield or creature card in a graveyard, except (?:his|her|its|their) name is ~ and (?:he|she|it|they)(?:'s| is|'re) (a legendary .+? creature)\.$/i, (m, lire) => {
    const r = lire(`Create a token that's a copy of target creature, except its name is ~ and it's ${m[1]!}.`);
    const e = r.effects[0];
    return complet(r) && e?.type === "copyTarget" && e.except
      ? lu([{ type: "devientCopie", sujet: "source", modele: { cible: 0 }, duration: "untilYourNextTurn", except: e.except }], [{ label: "créature sur le champ de bataille ou carte de créature d'un cimetière", permanent: { types: ["creature"], notTypes: [] }, graveyard: { types: ["creature"], whose: "any" }, upTo: true }])
      : null;
  }],
  // Niko.
  [/^(Exile target nonlegendary creature you control\.) ([A-Z]\w+?)s you control become copies of it until the next end step\. (Return it to the battlefield under its owner's control at the beginning of the next end step\.)$/, (m, lire) => {
    const r = lire(`${m[1]!} ${m[3]!}`);
    return complet(r) && r.effects.length === 2 ? { ...r, effects: [...r.effects, lot({ op: "copiesJusquaEtapeDeFin", cible: 0, sousType: m[2]! })] } : null;
  }],
  // Assimilation Aegis, Blade of Shared Souls.
  [/^For as long as ~ remains attached to it, that creature becomes a copy of a creature card exiled with ~\.$/i, () => lu([lot({ op: "copieLieeALaSource", sujet: "event", modele: "exilee", attachee: true })])],
  [/^For as long as ~ remains attached to it, you may have that creature become a copy of another (target creature you control)\.$/i, (m, lire) => {
    const t = cibleDe(m[1]!, lire);
    return t ? lu([lot({ op: "copieLieeALaSource", sujet: "event", modele: { cible: 0 }, attachee: true, facultatif: true })], [{ ...t, label: "autre créature que tu contrôles", ...(t.permanent ? { permanent: { ...t.permanent, saufHote: true } } : {}) }]) : null;
  }],
  // Secret Invasion.
  [/^(Exile up to one target creature) other than enchanted creature (until ~ leaves the battlefield\.) Enchanted creature becomes a copy of that creature until ~ leaves the battlefield\.$/i, (m, lire) => {
    const r = lire(`${m[1]!} ${m[2]!}`);
    const t = r.targets[0];
    return complet(r) && t?.permanent ? { ...r, targets: [{ ...t, permanent: { ...t.permanent, saufHote: true } as PermanentFilter }], effects: [...r.effects, lot({ op: "copieLieeALaSource", sujet: "hote", modele: "exileeAinsi", attachee: false })] } : null;
  }],
  // Deceiver of Form.
  [/^Reveal the top card of your library\. If a creature card is revealed this way, you may have creatures you control other than ~ become copies of that card until end of turn\. You may put that card on the bottom of your library\.$/i, () => lu([lot({ op: "revelerEtDevenir" })])],
  // Lazav, Familiar Stranger.
  [/^(Put a \+1\/\+1 counter on ~\.) Then (you may exile a card from a graveyard\.) (If a creature card was exiled this way, )you may have ~ become a copy of that card until end of turn\.$/i, (m, lire) => {
    const b = lire(`${majuscule(m[2]!)} ${m[3]!}draw a card.`);
    const si = b.effects.at(-1)?.ifThisWay;
    const pose = b.effects[0];
    if (!complet(b) || !si || pose?.type !== "graveyardPick") return null;
    return puis(lire(m[1]!), { ...pose, upTo: true }, { type: "devientCopie", sujet: "source", modele: "exileeAinsi", optional: true, ifThisWay: si });
  }],
  // Dermotaxi.
  [/^Until end of turn, ~ becomes a copy of the exiled card, except (.+?)\.$/i, (m) => {
    const except = exception(m[1]!);
    return except ? lu([{ type: "devientCopie", sujet: "source", modele: { exileeAvec: ["Creature"] }, except }]) : null;
  }],
  // Mimeoplasm, Revered One.
  [/^~ becomes a copy of target creature card exiled with (?:it|him|her|~), except (.+?)\.$/i, (m, lire) => {
    const r = lire(`~ becomes a copy of target creature, except ${m[1]!}.`);
    const e = r.effects[0];
    return complet(r) && e?.type === "becomeCopy" && e.except ? lu([{ type: "devientCopie", sujet: "source", modele: { cible: 0 }, except: e.except, duration: "forever" }], [{ label: "carte de créature exilée avec la source", exiledWithSource: { types: ["creature"] } }]) : null;
  }],
  // Shapeshifter's Marrow.
  [/^That player reveals the top card of their library\. If it's a creature card, the player puts the card into their graveyard and ~ becomes a copy of that card\.$/i, () => lu([lot({ op: "moelle" })])],
  // Vesuvan Doppelganger.
  [/^You may have (?:~|this (?:creature|permanent)) become a copy of (target creature), except it doesn't copy that creature's color and it has this ability\.$/i, (m, lire) => {
    const t = cibleDe(m[1]!, lire);
    return t ? lu([lot({ op: "devenirSansCouleur", cible: 0 })], [t]) : null;
  }],
  // Mystic Reflection.
  [/^Choose (target nonlegendary creature)\. The next time one or more creatures or planeswalkers enter this turn, they enter as copies of the chosen creature\.$/i, (m, lire) => {
    const t = cibleDe(m[1]!, lire);
    return t ? lu([lot({ op: "prochainesEnCopies", cible: 0 })], [t]) : null;
  }],

  // --- Copies de cartes à lancer ---
  // Jadzi.
  [/^Reveal the top card of your library\. If it's a nonland card, you may cast it by paying (\{\d+\}) rather than paying its mana cost\. If it's a land card, put it onto the battlefield\.$/i, (m) => lu([lot({ op: "revelerPuisJouer", cout: m[1]! })])],
  // Zethi.
  [/^(Exile up to X target instant cards from your graveyard, where X is the number of times ~ was kicked\.) Put a (\w+) counter on each of them\.$/i, (m, lire) => puis(lire(m[1]!), { type: "counterExiled", kind: m[2]!.toLowerCase(), count: 1 })],
  [/^Copy each exiled card you own with a (\w+) counter on it\. You may cast the copies\.$/i, (m) => lu([lot({ op: "lancerCopiesMarquees", marqueur: m[1]!.toLowerCase() })])],
  // Spellweaver Helix : renoncer à copier revient à renoncer à lancer la copie.
  [/^You may copy the other\. If you do, you may cast the copy without paying its mana cost\.$/i, () => lu([lot({ op: "copierLAutre" })])],
  // Saruman of Many Colors.
  [/^(Each opponent mills two cards\.) When one or more cards are milled this way, exile (target enchantment, instant, or sorcery card) with equal or lesser mana value than that spell (from an opponent's graveyard)\. (Copy the exiled card\. You may cast the copy without paying its mana cost\.)$/i, (m, lire) => {
    const b = lire(`Exile ${m[2]!} ${m[3]!}. ${m[4]!}`);
    const t = b.targets[0];
    if (!complet(b) || b.targets.length !== 1 || !t?.graveyard) return null;
    return puis(lire(m[1]!), { type: "reflexive", effects: { ...b, targets: [{ ...t, graveyard: { ...t.graveyard, threshold: { stat: "manaValue", cmp: "le", amount: { q: { eventSpell: "manaValue" } } } } }] }, ifThisWay: { to: "graveyard", from: "library" } });
  }],
  // Uldaros Theorix (205.2a : une carte à plusieurs types ne compte que pour un des choix, 115.3).
  [/^Exile up to one target nonland card of each card type from your graveyard\. (Copy those cards\. You may cast any number of spells with total mana value \d+ or less from among the copies without paying their mana costs\.)$/i, (m, lire) => {
    const b = lire(`Exile the top card of your library. ${m[1]!}`);
    return complet(b) ? lu([{ type: "graveyardCards", first: 0, to: "exile" }, ...b.effects.slice(1)], TYPES_NON_TERRAIN.map(([type, fr]) => ({ label: `carte non-terrain de ton cimetière (${fr})`, graveyard: { types: [type], notTypes: ["land"], whose: "you" }, upTo: true, distinct: true }))) : null;
  }],
  // Chandra, Pyromaster.
  [/^(Exile the top (?:\w+) cards of your library\.) Choose an instant or sorcery card exiled this way and copy it (\w+) times\. You may cast the copies without paying their mana costs\.$/i, (m, lire) => puis(lire(m[1]!), { type: "castCopies", from: "thisWay", une: true, nombre: nombre(m[2]!), filter: { types: ["instant", "sorcery"] } })],
  // Infinite Diversity.
  [/^(?:Federation — )?(Exile target instant or sorcery card from your graveyard\.) Copy that card X times, where X is the number of creature types among non-(\w+) creatures you control\. (You may cast the copies without paying their mana costs\.)( Exile ~\.)?$/i, (m, lire) => {
    const q = lire("Draw cards equal to the number of creature types among creatures you control.").effects[0];
    const r = lire(m[1]!);
    if (!complet(r) || q?.type !== "draw" || typeof q.count !== "object" || !("q" in q.count) || !("count" in q.count.q) || typeof q.count.q.count !== "object" || q.count.q.count.kind !== "typesCreatureParmi") return null;
    const compte = q.count.q.count;
    const sans = { q: { ...q.count.q, count: { ...compte, filter: { ...compte.filter, notSubtype: m[2]! } } } } as typeof q.count;
    return { ...puis(r, { type: "castCopies", from: "thisWay", nombre: sans })!, ...(m[4] ? { exileSelf: true } : {}) };
  }],
  // Massimo.
  [/^(Exile up to one target instant or sorcery card with mana value (\d+)) (from your graveyard\.) If a card is exiled this way, that creature gains "(Whenever (?:~|this creature) deals combat damage to a player, copy the exiled card\. You may cast the copy without paying its mana cost\.)"\.?$/i, (m, lire) => {
    const r = lire(`${m[1]!} or less ${m[3]!}`);
    const t = r.targets[0];
    return t?.graveyard ? puis({ ...r, targets: [{ ...t, label: t.label.replace(" ou moins", ""), graveyard: { ...t.graveyard, minManaValue: +m[2]! } }] }, lot({ op: "lierEtDonner", texte: m[4]! })) : null;
  }],
  // Jacob Frye.
  [/^(Exile up to one target )([A-Z]\w+) card or card with (\w+) (from your graveyard\. If you do, copy it\. You may cast the copy\.)$/, (m, lire) => {
    const r = lire(`${m[1]!}card ${m[4]!}`);
    const t = r.targets[0];
    return complet(r) && t?.graveyard ? { ...r, targets: [{ ...t, label: `carte ${m[2]!} ou avec ${m[3]!} de ton cimetière`, graveyard: { ...t.graveyard, anyOf: [{ types: [], subtype: m[2]!, whose: "you" }, { types: [], withKeyword: m[3]!, whose: "you" }] } }] } : null;
  }],
  // The Fourteenth Doctor.
  [/^Reveal the top (\w+) cards of your library\. Put all ([A-Z]\w+) cards revealed this way into your graveyard and the rest on the bottom of your library in a random order\.$/, (m) => (nombre(m[1]!) ? lu([lot({ op: "revelerAuCimetiere", n: nombre(m[1]!), sousType: m[2]! })]) : null)],

  // --- Copies de sorts ---
  // Wandering Archaic : « they may pay {2}. If they don't, you may copy that spell » (refuser la copie ne change rien d'autre).
  [/^They may pay ((?:\{[^}]+\})+)\. If they don't, you may copy that spell\. You may choose new targets for the copy\.$/i, (m) => {
    return lu([{ type: "mayPayCost", cost: { text: `payer ${m[1]!}`, mana: m[1]! }, who: "event" }, { type: "copySpell", newTargets: true, ifPaid: false }]);
  }],
  [/^Each player looks at the top (\w+) cards of their library and may reveal a land card and\/or an instant or sorcery card from among them\. Each player puts the cards they revealed this way into their hand and the rest on the bottom of their library in a random order\. (Each player gains \d+ life\.)$/i, (m, lire) => {
    const b = lire(m[2]!);
    return complet(b) ? lu([lot({ op: "chacunTerrainEtSort", n: nombre(m[1]!) }), ...b.effects]) : null;
  }],
  // Spider-Verse.
  [/^You may copy it\. If you do, you may choose new targets for the copy\. (If the copy is a permanent spell, it gains haste\.)$/i, (m, lire) => {
    const r = lire(`Copy that spell. You may choose new targets for the copy. ${m[1]!}`);
    return complet(r) ? { ...r, facultatif: true } : null;
  }],
  // Chef's Kiss.
  [/^Gain control of target spell that targets only a single permanent or player\. Copy it, then reselect the targets at random for the spell and the copy\. The new targets can't be you or a permanent you control\.$/i, () => lu([lot({ op: "baiserDuChef", cible: 0 })], [{ label: "sort qui cible un seul permanent ou joueur", spell: { types: [], notTypes: [] }, onlyPermanentOrPlayer: true }])],
  // Radiate.
  [/^Choose target instant or sorcery spell that targets only a single permanent or player\. Copy that spell for each other permanent or player the spell could target\. Each copy targets a different one of those permanents and players\.$/i, () => lu([{ type: "copyForEachOtherTarget", target: 0 }], [{ label: "éphémère ou rituel qui cible un seul permanent ou joueur", spell: { types: ["instant", "sorcery"], notTypes: [] }, onlyPermanentOrPlayer: true }])],
  // Display of Power.
  [/^Copy any number of target instant and\/or sorcery spells\. You may choose new targets for the copies\.$/i, () => lu([lot({ op: "copierLesSorts" })], [{ label: "sort d'éphémère ou de rituel", spell: { types: ["instant", "sorcery"], notTypes: [] }, anyNumber: true }])],
  // Psychic Rebuttal.
  [/^(Counter target instant or sorcery spell that targets you\.) Spell mastery — If there are two or more instant and\/or sorcery cards in your graveyard, you may copy the spell countered this way\. You may choose new targets for the copy\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "contrerEtCopier", cible: 0 })], r.targets) : null;
  }],
  // Howl of the Horde : la seconde copie du même sort vient d'une autre capacité retardée.
  [/^(When you next cast an instant or sorcery spell this turn, copy that spell\. You may choose new targets for the copy\.) (?:Raid — )?If (you attacked this turn), when you next cast an instant or sorcery spell this turn, copy that spell an additional time\. You may choose new targets for the copy\.$/i, (m, lire) => {
    const a = lire(m[1]!);
    const cond = parseStaticCondition(m[2]!);
    return complet(a) && cond ? { ...a, effects: [...a.effects, ...a.effects.map((e) => ({ ...e, ifCond: cond }) as Effect)] } : null;
  }],
  // Dynaheir, Invoker Adept.
  [/^When you next (activate an ability that isn't a mana ability) this turn( by spending \w+ or more mana to activate it, copy that ability\.) You may choose new targets for the copy\.$/i, (m) => lu([{ type: "delayedCopyTriggers", texts: [`Whenever you ${m[1]!}${m[2]!} You may choose new targets for the copies.`], label: "la prochaine capacité qui convient" }])],
  // --- Autres ---
  // Kaya, Spirits' Justice.
  [/^You may choose a creature card from among them\. Until end of turn, (target token you control) becomes a copy of it, except (.+?)\.$/i, (m, lire) => {
    const t = cibleDe(m[1]!, lire);
    const except = exception(m[2]!);
    return t && except ? lu([lot({ op: "copierUneExilee", cible: 0, except })], [{ ...t, label: "jeton que tu contrôles" }]) : null;
  }],
  // Barroom Brawl.
  [/^Target creature you control fights target creature the opponent to your left controls\. Then that player may copy ~ and may choose new targets for the copy\.$/i, (_m, lire) => {
    const r = lire("Target creature you control fights target creature an opponent controls.");
    const [a, b] = r.targets;
    return complet(r) && a && b?.permanent ? puis({ ...r, targets: [a, { ...b, label: "créature de l'adversaire à ta gauche", permanent: { ...b.permanent, chezAdversaireDeGauche: true } }] }, lot({ op: "copieParLaGauche" })) : null;
  }],
  // Echo Chamber.
  [/^An opponent chooses (target creature) they control\. (Create a token that's a copy of )that creature(\. .+)$/i, (m, lire) => {
    const r = lire(`${m[2]!}${m[1]!}${m[3]!}`);
    return complet(r) && r.targets.length === 1 ? { ...r, targets: [{ label: "créature d'un adversaire, à son choix", permanent: { types: ["creature"], notTypes: [], controller: "opponent" }, parAdversaire: true }] } : null;
  }],
  // Chandra, Pyromaster (+1).
  [/^~ deals (\d+) damage to target player or planeswalker and \1 damage to up to one target creature that player or that planeswalker's controller controls\. That creature can't block this turn\.$/i, (m, lire) => {
    const a = lire(`~ deals ${m[1]!} damage to target player or planeswalker.`);
    const b = lire("Target creature can't block this turn.");
    const t = a.targets[0];
    const e = b.effects[0];
    return complet(a) && complet(b) && t && e?.type === "pumpTarget" ? lu([...a.effects, { type: "damage", target: 1, amount: +m[1]! }, { ...e, target: 1 }], [{ ...t, memeControleurs: true }, { ...b.targets[0]!, label: "créature du même joueur", upTo: true, memeControleurs: true }]) : null;
  }],
  // Elemental Expressionist : la capacité donnée n'existe que sur le champ de bataille, l'exil vient donc de là (603.6c).
  [/^Choose (target creature you control)\. Until end of turn, it gains "If (?:~|this creature) would leave the battlefield, exile it instead of putting it anywhere else" and ("When (?:~|this creature) is put into exile, .+")$/i, (m, lire) => puis(lire(`Until end of turn, ${m[1]!} gains ${m[2]!.replace(" is put into exile,", " is put into exile from the battlefield,")}`), lot({ op: "exilSiPart", cible: 0 }))],
  // Firebender Ascension.
  [/^(Put a \w+ counter on ~\. Then if it has \w+ or more \w+ counters on it, )you may (copy that ability\. You may choose new targets for the copy\.)$/i, (m) => {
    const r = parseTriggerBody(`${m[1]!}${m[2]!}`)?.effects;
    return r && complet(r) ? { ...r, effects: r.effects.map((e) => (e.type === "copyEventAbility" ? { ...e, optional: true } : e)) } : null;
  }],
  // Kaya, Spirits' Justice (−2).
  [/^(Exile target creature you control\.) For each other player, (exile up to one target creature that player controls\.)$/i, (m, lire) => {
    const a = lire(m[1]!);
    const b = lire(`For each opponent, ${m[2]!}`);
    const t = b.targets[0];
    const e = b.effects[0];
    return complet(a) && complet(b) && b.targets.length === 1 && t && e?.type === "exileTargets" ? lu([...a.effects, { ...e, first: 1 }], [...a.targets, t]) : null;
  }],
];

/** Le premier motif qui lit ce texte entier. */
function unMotif(t: string, lire: Lire): Lu | null {
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (res) return res;
  }
  return null;
}

/** Un texte neuf : certaines phrases ne sont lues qu'en première lecture. */
const lireNeuf: Lire = (t) => parseSpellEffects(t, "~");
const nettoyer = (texte: string, nom: string): string => selfToTilde(texte, nom).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "").trim();

export function relireManquantesO2(oracleText: string, cardName: string, lireReste: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const propre = nettoyer(oracleText, cardName);
  const entier = unMotif(propre.replace(/\s+/g, " "), lireNeuf);
  // Un « you may » en tête n'a de sens que pour le corps d'une capacité déclenchée (`corpsManquantesO2`).
  if (entier) return entier.facultatif ? null : entier;
  // Les autres lignes (coût, mot-clé, autre effet) sont lues à part et gardent leur place ; un motif peut tenir sur deux lignes.
  const lignes = propre.split("\n").filter((l) => l.trim() !== "");
  for (let i = 0; i < lignes.length; i++) {
    for (const n of [2, 1]) {
      if (i + n > lignes.length || lignes.length === n) continue;
      const res = unMotif(lignes.slice(i, i + n).join(" ").trim(), lireNeuf);
      if (!res || res.facultatif) continue;
      const parties = [lignes.slice(0, i), null, lignes.slice(i + n)].map((p) => (p === null ? res : p.length === 0 ? null : lireReste(p.join("\n")))).filter((p) => p !== null);
      if (parties.some((p) => p.unknown.length > 0) || parties.filter((p) => p.targets.length > 0).length > 1) return null;
      return { ...Object.assign({}, ...parties), effects: parties.flatMap((p) => p.effects), targets: parties.flatMap((p) => p.targets), unknown: [] };
    }
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : seulement les motifs de ce module, lus sur le corps entier. */
export function corpsManquantesO2(texte: string): { effects: SpellEffects; optional: boolean } | null {
  const res = unMotif(nettoyer(majuscule(texte), "~").replace(/\s+/g, " "), lireNeuf);
  if (!res || !complet(res)) return null;
  const { facultatif, ...effects } = res;
  return { effects, optional: !!facultatif };
}
