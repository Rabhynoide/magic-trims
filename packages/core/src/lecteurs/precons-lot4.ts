/**
 * Préconstruits, lot 4 : cimetière et marqueurs.
 *
 * Comme `precons-lot2.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot4.ts`.
 */
import { playerTarget } from "../effects-filters.js";
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot4 } from "../effects-types-effets-36.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";
import { parseStaticCondition } from "../statics-conditions.js";

type Lire = (texte: string) => SpellEffects;

const entierLu = (r: SpellEffects): boolean => r.unknown.length === 0;
const complet = (r: SpellEffects): boolean => entierLu(r) && (r.effects.length > 0 || !!r.exileSelf);
const lot = (op: OpLot4): Effect => ({ type: "preconsLot4", op });
const lu = (effects: Effect[], targets: TargetSpec[] = [], plus: Partial<SpellEffects> = {}): SpellEffects => ({ effects, targets, unknown: [], ...plus });
const nombre = (mot: string): number | undefined => NUMBER_WORDS[mot.toLowerCase()] ?? (/^\d+$/.test(mot) ? parseInt(mot, 10) : undefined);
const creature = (plus: Partial<TargetSpec> = {}): TargetSpec => ({ label: "créature", permanent: { types: ["creature"], notTypes: [] }, ...plus });
const mienne = (plus: Partial<TargetSpec> = {}): TargetSpec => ({ label: "créature que tu contrôles", permanent: { types: ["creature"], notTypes: [], controller: "you" }, ...plus });

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // --- Sorts ---
  [/^Return X target outlaw creature cards from your graveyard to the battlefield\.$/i, (_m, lire) => {
    const r = lire("Return X target outlaw cards from your graveyard to the battlefield.");
    return complet(r) ? lu(r.effects, r.targets.map((t) => (t.graveyard ? { ...t, label: "carte de créature hors-la-loi de ton cimetière", graveyard: { ...t.graveyard, types: ["creature"] } } : t))) : null;
  }],
  [/^Return target creature card from your graveyard to your hand\.\s*Threshold — Return that card from your graveyard to the battlefield instead if there are seven or more cards in your graveyard\.$/i, (_m, lire) => {
    const main = lire("Return target creature card from your graveyard to your hand.");
    const jeu = lire("Return target creature card from your graveyard to the battlefield.");
    const cond = parseStaticCondition("there are seven or more cards in your graveyard");
    if (!complet(main) || !complet(jeu) || !cond) return null;
    const marque = (e: Effect, non: boolean): Effect => ({ ...(e as object), ifCond: cond, condNote: "seuil", ...(non ? { condNon: true } : {}) }) as unknown as Effect;
    return lu([...main.effects.map((e) => marque(e, true)), ...jeu.effects.map((e) => marque(e, false))], main.targets);
  }],
  [/^Return target exiled card with flashback you own to your hand\.$/i, () => lu([lot({ op: "mainDepuisExil", target: 0 })], [{ label: "carte exilée avec le flashback que tu possèdes", exiledFaceUp: true, exiledFlashbackOwned: true }])],
  [/^Choose up to two target creatures\. For each of them, put a number of \+1\/\+1 counters on it equal to the number of colors it is\.$/i, () => lu([lot({ op: "marqueursParCouleur" })], [creature({ anyNumber: true, distinct: true, max: 2 })])],
  [/^Return target multicolored card from your graveyard to your hand\. If that card was all colors, (.+)$/is, (m, lire) => {
    const r = lire("Return target multicolored card from your graveyard to your hand.");
    const suite = lire(m[1]!.replace(/^draw a card and create two Treasure tokens\.?$/i, "Draw a card. Create two Treasure tokens."));
    return complet(r) && complet(suite) && suite.targets.length === 0 ? lu([lot({ op: "rendreSiCinqCouleurs", target: 0, suite: suite.effects })], r.targets) : null;
  }],
  [/^For each opponent, exile up to one target permanent that player controls with an even mana value\.\s*Adamant — If at least three colorless mana was spent to cast ~, return a permanent card with an odd mana value from your graveyard to the battlefield\.$/i, (_m, lire) => {
    const r = lire("For each opponent, exile up to one target permanent that player controls with an even mana value.");
    return complet(r) ? lu([...r.effects, { ...(lot({ op: "revenirImpair" }) as object), ifManaSpent: { color: "C", min: 3 } } as unknown as Effect], r.targets) : null;
  }],
  [/^Put one, two, or three target creature cards from graveyards onto the battlefield under your control\. Each of them enters with an additional -1\/-1 counter on it\.$/i, (_m, lire) => {
    const r = lire("Put target creature card from a graveyard onto the battlefield under your control with a -1/-1 counter on it.");
    const e = r.effects[0];
    const spec = r.targets[0];
    if (!complet(r) || !spec || e?.type !== "fromGraveyard") return null;
    const trois = [0, 1, 2].map((i): Effect => ({ ...e, target: i }));
    return lu(trois, [spec, { ...spec, upTo: true, distinct: true }, { ...spec, upTo: true, distinct: true }]);
  }],
  [/^The owner of target spell, nonland permanent, or card in a graveyard puts it on their choice of the top or bottom of their library\.$/i, () =>
    lu([lot({ op: "detour", target: 0 })], [{ label: "sort, permanent non-terrain ou carte d'un cimetière", spell: { types: [], notTypes: [] }, permanent: { types: [], notTypes: ["land"] }, graveyard: { types: [], whose: "any" } }])],
  [/^You may sacrifice a ([A-Z][a-z]+) or ([A-Z][a-z]+)\. If you do, return all other \1 and \2 creature cards from your graveyard to the battlefield\.$/, (m) => lu([lot({ op: "promesseDeKahless", types: [m[1]!, m[2]!] })])],
  [/^create a Food token, then you may exile three cards from your graveyard\. If you do, repeat this process\.$/i, () => lu([lot({ op: "gourmand", cartes: 3 })])],
  [/^put a flying counter on any creature you control if a creature card in your graveyard has flying\. Repeat this process for first strike, double strike, deathtouch, hexproof, indestructible, lifelink, menace, reach, trample, and vigilance\. Then put a \+1\/\+1 counter on ~ for each counter put on a creature this way\.$/i, () =>
    lu([lot({ op: "kathril", mots: ["flying", "first strike", "double strike", "deathtouch", "hexproof", "indestructible", "lifelink", "menace", "reach", "trample", "vigilance"] })])],
  [/^choose a counter on a permanent you control\. Put a counter of that kind on target permanent you control if it doesn't have a counter of that kind on it\.$/i, () =>
    lu([lot({ op: "copierUnMarqueur", target: 0 })], [{ label: "permanent que tu contrôles", permanent: { types: [], notTypes: [], controller: "you" } }])],
  // La moitié « Addendum » est déjà lue (marqueur de bouclier).
  [/^(Addendum — If you cast ~ during your main phase, put a shield counter on a creature you control\.)\s*Choose a kind of counter on a creature you control\. Put a counter of that kind on each other creature you control\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) && r.targets.length === 0 ? lu([...r.effects, lot({ op: "partagerUnMarqueur" })]) : null;
  }],
  [/^Create two 1\/1 blue Fish creature tokens with "This token can't be blocked\." Then for each kind of counter among creatures you control, put a counter of that kind on either of those tokens\.$/i, (_m, lire) => {
    const r = lire("Create two 1/1 blue Fish creature tokens with \"This token can't be blocked.\"");
    return complet(r) ? lu([...r.effects, lot({ op: "marqueursSurJetons" })]) : null;
  }],
  // Ghost Ark.
  [/^each artifact creature card in your graveyard gains unearth ((?:\{[^}]+\})+) until end of turn\.$/i, (m) => lu([lot({ op: "donnerExhumation", cost: m[1]! })])],
  // Agent's Toolkit.
  [/^you may move a counter from ~ onto that creature\.$/i, () => lu([lot({ op: "deplacerUnMarqueurVersEvenement" })])],
  [/^put a hexproof counter on target creature\. Then move any number of counters from among creatures you control onto that creature\.$/i, (_m, lire) => {
    const r = lire("Put a hexproof counter on target creature.");
    return complet(r) && r.targets.length === 1 ? lu([...r.effects, lot({ op: "deplacerVersCible", target: 0 })], r.targets) : null;
  }],
  [/^Remove any number of counters from among permanents on the battlefield\. You draw cards and lose life equal to the number of counters removed this way\.$/i, () => lu([lot({ op: "retirerEtPiocher" })])],
  [/^Choose target creature, then choose another target creature for each time ~ was kicked\. Put X \+1\/\+1 counters on each of them\.$/i, () =>
    lu([lot({ op: "marqueursSurToutes", kind: "+1/+1" })], [creature({ distinct: true }), creature({ distinct: true, anyNumber: true, maxKicks: true, exactX: true })])],
  [/^Surveil (\d+), then choose an instant or sorcery card in your graveyard\. You may cast it this turn\. If that spell would be put into your graveyard, exile it instead\.$/i, (m, lire) => {
    const r = lire(`Surveil ${m[1]!}.`);
    return complet(r) ? lu([...r.effects, lot({ op: "permettreDuCimetiere" })]) : null;
  }],
  [/^Surveil (\d+), then return a creature card from your graveyard to the battlefield with a finality counter on it\. Exile ~ with (\w+) time counters on it\.$/i, (m, lire) => {
    const r = lire(`Surveil ${m[1]!}. Return a creature card from your graveyard to the battlefield with a finality counter on it. Exile ~ with ${m[2]!} time counters on it.`);
    return complet(r) ? r : null;
  }],
  [/^(Target creature gets -\d+\/-\d+ until end of turn\.) You may tap any number of untapped ([A-Z][a-z]+) creatures you control\. If you do, put a \+1\/\+1 counter on each of those \2s\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "engagerEtMarquer", sousType: m[2]! })], r.targets) : null;
  }],
  [/^([\s\S]+?) You may cast ~ from your graveyard\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? r : null;
  }],
  [/^Surveil (\d+), then return a creature card from your graveyard to the battlefield with a finality counter on it\. (Exile ~ with \w+ time counters on it\.)$/i, (m, lire) => {
    const s = lire(`Surveil ${m[1]!}.`);
    const e = lire(m[2]!);
    return complet(s) && complet(e) ? { ...e, effects: [...s.effects, lot({ op: "revenirAvecFinalite" })], targets: [], unknown: [] } : null;
  }],
  // --- Capacités activées et déclenchées ---
  [/^Put X charge counters on target artifact\.$/i, () => lu([{ type: "counterTarget", target: 0, kind: "charge", count: "X" } as unknown as Effect], [{ label: "artefact", permanent: { types: ["artifact"], notTypes: [] } }])],
  [/^Exile target card from an opponent's graveyard\. If no cards are in that graveyard, flip ~\.$/i, (_m, lire) => {
    const r = lire("Exile target card from an opponent's graveyard.");
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "exilerPuisBasculer", target: 0 })], r.targets) : null;
  }],
  [/^you may return target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of damage (?:~|this creature) dealt to that player\.$/i, (_m, lire) => {
    const r = lire("Return target creature card from your graveyard to the battlefield.");
    const g = r.targets[0]?.graveyard;
    return complet(r) && g ? lu(r.effects, [{ ...r.targets[0]!, upTo: true, label: "carte de créature (valeur de mana ≤ blessures) de ton cimetière", graveyard: { ...g, threshold: { stat: "manaValue", cmp: "le", amount: "event" } } }]) : null;
  }],
  [/^you may return another target permanent card with mana value less than or equal to the number of counters on that creature from your graveyard to your hand\.(?: Do this only once each turn\.)?$/i, () =>
    lu([{ type: "fromGraveyard", target: 0, to: "hand" } as Effect], [{ label: "autre carte de permanent de ton cimetière", upTo: true, graveyard: { types: ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"], whose: "you", permanent: "any", maxManaValueEventCounters: true } }])],
  [/^you may cast it from your graveyard this turn\.$/i, () => lu([lot({ op: "relancerCeTour" })])],
  [/^Exile another target creature you control\. You may return that card to the battlefield under its owner's control\. If you don't, at the beginning of the next end step, return that card to the battlefield under its owner's control with a vigilance counter and a lifelink counter on it\.$/i, () =>
    lu([lot({ op: "exilerPuisRendre", target: 0 })], [mienne({ another: true })])],
  [/^you may distribute a number of \+1\/\+1 counters equal to the number of \+1\/\+1 counters on ~ among any number of creatures you control\.$/i, () => lu([lot({ op: "repartirMarqueursMorts" })])],
  [/^exile another creature you control until ~ leaves the battlefield\. When you do, distribute X \+1\/\+1 counters among any number of target creatures, where X is the exiled creature's power\.$/i, () => lu([lot({ op: "exilerEtRepartir" })])],
  [/^you may exile target creature card from a graveyard\. If you do, create a 1\/1 white Spirit creature token with flying\. Put a \+1\/\+1 counter on it if the exiled card's mana value is (\d+) or greater\.$/i, (m, lire) => {
    const r = lire("Exile target creature card from a graveyard.");
    const jeton = lire("Create a 1/1 white Spirit creature token with flying.");
    return complet(r) && complet(jeton) && r.targets.length === 1 ? lu([lot({ op: "envoi", target: 0, seuil: parseInt(m[1]!, 10), jeton: jeton.effects })], r.targets.map((t) => ({ ...t, upTo: true }))) : null;
  }],
  [/^you may exile any number of cards from your graveyard with (\w+) or more card types among them\. If you do, put a permanent card from among them onto the battlefield with a finality counter on it\.$/i, (m) => {
    const n = nombre(m[1]!);
    return n ? lu([lot({ op: "delireExil", types: n })]) : null;
  }],
  [/^put your choice of a \+1\/\+1 counter or two charge counters on up to one other target artifact\.$/i, () =>
    lu([lot({ op: "marqueursAuChoix", target: 0, choix: [{ kind: "+1/+1", n: 1 }, { kind: "charge", n: 2 }] })], [{ label: "autre artefact", permanent: { types: ["artifact"], notTypes: [] }, another: true, upTo: true }])],
  [/^each player exiles a card from their graveyard\. When one or more nonland cards are exiled this way, put that many \+1\/\+1 counters on target attacking creature\.$/i, () => lu([lot({ op: "exilerChacunEtMarquer" })])],
  [/^exile up to one card of each card type from defending player's graveyard\. Put a \+1\/\+1 counter on ~ for each card exiled this way\.$/i, () => lu([lot({ op: "exilerUneParType" })])],
  [/^you may put a creature card you own with lesser mana value from your hand or from the command zone onto the battlefield\. If you do, return ~ to the battlefield attached to that creature at the beginning of the next end step\.$/i, () => lu([lot({ op: "procheParent" })])],
  [/^you may pay an amount of \{E\} equal to target nonland permanent's mana value\. When you do, destroy that permanent\.$/i, () =>
    lu([lot({ op: "payerPourDetruire", target: 0 })], [{ label: "permanent non-terrain", permanent: { types: [], notTypes: ["land"] } }])],
  [/^choose target opponent\. You get an amount of \{E\} equal to the number of nonbasic lands that player controls\.$/i, () => lu([lot({ op: "energieParTerrains", target: 0 })], [playerTarget("target opponent")])],
  [/^you may pay ((?:\{E\})+)\. When you do, destroy target nonbasic land defending player controls, and creatures that player controls without flying can't block this turn\.$/i, (m, lire) => {
    const r = lire(`You may pay ${m[1]!}. When you do, destroy target nonbasic land defending player controls.`);
    const sol = lire("Creatures defending player controls without flying can't block this turn.");
    const reflexe = r.effects.find((e) => e.type === "reflexive");
    if (!complet(r) || !complet(sol) || !reflexe || reflexe.type !== "reflexive") return null;
    return lu(r.effects.map((e) => (e === reflexe ? { ...reflexe, effects: { ...reflexe.effects, effects: [...reflexe.effects.effects, ...sol.effects] } } : e)), r.targets);
  }],
  [/^remove all counters from up to one target permanent or opponent\. The next spell you cast this turn costs \{1\} less to cast for each counter removed this way\.$/i, () =>
    lu([lot({ op: "retirerEtReduire", target: 0 })], [{ label: "permanent ou adversaire", permanent: { types: [], notTypes: [] }, player: true, opponent: true, upTo: true }])],
  [/^each player sacrifices X creatures\. ~ enters with two \+1\/\+1 counters on it for each creature sacrificed this way\.$/i, () => lu([lot({ op: "sacrificeGlouton" })])],
  [/^its owner draws that many cards and each other player loses that much life\.$/i, () => lu([lot({ op: "chevreLegere" })])],
  [/^Return target permanent card in an opponent's graveyard to the battlefield under their control\. When that permanent enters, return up to one target permanent card with equal or lesser mana value from your graveyard to the battlefield\.$/i, (_m, lire) => {
    const r = lire("Return target permanent card in an opponent's graveyard to the battlefield under their control.");
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "evasion", target: 0 })], r.targets) : null;
  }],
  [/^you may cast target instant or sorcery card with mana value less than or equal to (?:his|her|its|~'s) power from your graveyard\. If that spell would be put into your graveyard, exile it instead\. If you cast a spell this way, put a \+1\/\+1 counter on ~\.$/i, (_m, lire) => {
    const r = lire("You may cast target instant or sorcery card with mana value less than or equal to ~'s power from your graveyard. If that spell would be put into your graveyard, exile it instead.");
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "lancerEtMarquer", target: 0 })], r.targets) : null;
  }],
  [/^Target creature you control gains indestructible until end of turn\. Put ~'s counters on that creature and attach an Equipment that was attached to ~ to that creature\.$/i, (_m, lire) => {
    const r = lire("Target creature you control gains indestructible until end of turn.");
    return complet(r) && r.targets.length === 1 ? lu([...r.effects, lot({ op: "heritageDeZack", target: 0 })], r.targets) : null;
  }],
  [/^you may exile it and put (\w+) time counters on it\. If you do, exile up to one target creature and put \1 time counters on it\. Each card exiled this way that doesn't have suspend gains suspend\.$/i, (m) => {
    const n = nombre(m[1]!);
    return n ? lu([lot({ op: "suspendreAvecCible", target: 0, marqueurs: n })], [creature({ upTo: true })]) : null;
  }],
  [/^return any number of other creature cards with total power X or less from your graveyard to the battlefield, where X is ~'s power\. Exile ~\.$/i, () => lu([lot({ op: "secoursDeForce" })])],
  [/^exile target nonland card from your graveyard with (\w+) time counters on it\. If it doesn't have suspend, it gains suspend\.$/i, (m) => {
    const n = nombre(m[1]!);
    return n ? lu([lot({ op: "exilerEnSuspension", target: 0, marqueurs: n })], [{ label: "carte non-terrain de ton cimetière", graveyard: { types: [], notTypes: ["land"], whose: "you" } }]) : null;
  }],
];

/** Mots-clés au coût lu à part : mis de côté pour les motifs, puis relus. */
const LIGNES_MOTS_CLES = /^(?:Rebound|Retrace|Split second|Cascade|Jump-start|Flying|Trample|(?:Suspend|Foretell|Flashback|Madness|Overload|Multikicker|Kicker)\b.*?)[ \t]*$/gim;

export function relirePreconsLot4(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "");
  const motsCles = entier.match(LIGNES_MOTS_CLES) ?? [];
  const t = entier.replace(LIGNES_MOTS_CLES, "").trim().replace(/\n+/g, " ");
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (!res) continue;
    if (motsCles.length === 0) return res;
    const avec = lire(motsCles.join("\n"));
    if (avec.unknown.length > 0) return null;
    return { ...avec, effects: res.effects, targets: res.targets, unknown: [] };
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : seulement les motifs de ce module, lus sur le corps entier. */
export function corpsPreconsLot4(texte: string): SpellEffects | null {
  const res = relirePreconsLot4(texte.charAt(0).toUpperCase() + texte.slice(1), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
