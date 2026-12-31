/**
 * Préconstruits, lot 1 : bibliothèque, jetons, Auras et Équipements.
 *
 * Relecture d'un texte que les autres lecteurs n'ont pas lu (`parseSpellEffects`) : le texte entier, jamais une phrase isolée, donc
 * une lecture existante ne change jamais. D'abord des réécritures vers des tournures connues (`REECRITURES`), sinon des motifs
 * sur tout le texte (`MOTIFS`). Exécution : `spell-exec/precons-bibliotheque.ts`.
 */
import { parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { parseToken } from "../effects-helpers.js";
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpBiblio } from "../effects-types-effets-33.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";
import { permanentLineStatus } from "../effects-support.js";

type Lire = (texte: string) => SpellEffects;

const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && lu.effects.length > 0;
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? parseInt(mot, 10);
const RANGS: Record<string, number> = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };
const biblio = (op: OpBiblio): Effect => ({ type: "preconsBiblio", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });

const REECRITURES: [RegExp, string | ((...g: string[]) => string)][] = [
  // « all cards revealed this way that weren't put onto the battlefield » : le reste.
  [/then put all cards revealed this way that weren't put onto the battlefield on the bottom/gi, "Put the rest on the bottom"],
  // « reveal those cards, and put one … and the rest into your hand » (Nissa's Pilgrimage).
  [/reveal those cards, and put one onto the battlefield tapped and the rest into your hand\. then shuffle\./gi, "reveal them, put one onto the battlefield tapped and the other into your hand, then shuffle."],
  // Maîtrise des sorts, « instead of two » : la phrase de base réécrite avec le nouveau nombre.
  [/^(Search your library for up to )(\w+)( basic .+? cards, .+? then shuffle\.)\nSpell mastery — If (there are two or more instant and\/or sorcery cards in your graveyard), search your library for up to (\w+) basic .+? cards instead of \w+\.$/i,
    (_t, debut: string, n: string, suite: string, cond: string, m: string) => `If ${cond}, ${debut.toLowerCase()}${m}${suite} Otherwise, ${debut.toLowerCase()}${n}${suite}`],
  // « Then repeat this process for instant cards with mana values 2 and 1 » (Firemind's Foresight).
  [/^(Search your library for an? (.+?) card with mana value )(\d+), reveal it, and put it into your hand\. Then repeat this process for \2 cards with mana values (\d+) and (\d+)\. Then shuffle\.$/i,
    (_t, debut: string, _genre: string, a: string, b: string, c: string) => `${[a, b, c].map((n) => `${debut}${n}, reveal it, put it into your hand.`).join(" ")} Then shuffle.`],
  // « Shuffle your library, then reveal cards from the top of it until … Exile that card and put the rest … » (Creative Technique) : mêmes cartes, même résultat.
  [/Shuffle your library, then reveal cards from the top of it until you reveal (an? .+? card)\. Exile that card and put the rest on the bottom of your library in a random order\. You may cast the exiled card/i,
    (_t, carte: string) => `Shuffle your library. Exile cards from the top of your library until you exile ${carte}. Put the rest on the bottom of your library in a random order. You may cast that card`],
  [/exile a card from the top of your library face down for each opponent you have/gi, "exile the top card of your library face down for each opponent you have"],
  [/exile the top two cards of your library face down\./gi, "exile the top card of your library face down. Exile the top card of your library face down."],
  [/look at the top card of each opponent's library and exile those cards face down/gi, "exile the top card of each opponent's library face down"],
  // Captain N'ghathrod : « put there from their library this turn » : les cartes venues de leur bibliothèque (meulées).
  [/choose target (.+?) card in an opponent's graveyard that was put there from their library this turn\. Put it onto the battlefield under your control\./i,
    (_t, types: string) => `Put target ${types} card in an opponent's graveyard that was milled this turn onto the battlefield under your control.`],
  // Nils : « for each player » : une cible chez toi, puis une par adversaire.
  [/For each player, put (a \+1\/\+1 counter) on up to one target creature that player controls\./i, (_t, m: string) => `Put ${m} on up to one target creature you control. For each opponent, put ${m} on up to one target creature that player controls.`],
  // « return all non-Aura enchantment cards …, then do the same for Aura cards » (Estrid).
  [/Return all non-Aura enchantment cards from your graveyard to the battlefield, then do the same for Aura cards\./i,
    "Return all non-Aura enchantment cards from your graveyard to the battlefield, then return all Aura cards from your graveyard to the battlefield."],
];

const capaciteLue = (texte: string, nom: string): boolean => /^umbra armor$/i.test(texte) || permanentLineStatus(texte, "Enchantment — Aura", nom).status === "auto";

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Unexpectedly Absent, Lost to Legend.
  [/^Put target (.+?) into its owner's library (?:just beneath the top X cards of that library|(second|third|fourth|fifth) from the top)\.$/i, (m) => {
    // « nonland historic permanent » (Lost to Legend) : « nonland » se retire, puis le reste se lit.
    const sansTerrain = /^nonland (historic .+)$/i.exec(m[1]!);
    const lue = parsePermanentFilter(sansTerrain ? sansTerrain[1]! : m[1]!);
    const filter = lue && sansTerrain ? { ...lue, notTypes: [...lue.notTypes, "land"] } : lue;
    if (!filter) return null;
    return lu([biblio({ op: "permanentDansBibliotheque", target: 0, place: m[2] ? RANGS[m[2].toLowerCase()]! : "sousX" })], [{ label: permanentLabel(filter), permanent: filter }]);
  }],
  // Long-Term Plans.
  [/^Search your library for a card, then shuffle and put that card (second|third|fourth|fifth) from the top\.$/i, (m) => lu([biblio({ op: "tuteurEnPlace", place: RANGS[m[1]!.toLowerCase()]! })])],
  // Dream Cache.
  [/^Draw (\w+) cards?, then put (\w+) cards from your hand both on top of your library or both on the bottom of your library\.$/i, (m, lire) => {
    const pioche = lire(`Draw ${m[1]!} cards.`);
    return complet(pioche) ? lu([...pioche.effects, biblio({ op: "mainDessusOuDessous", count: nombre(m[2]!) })]) : null;
  }],
  // Mass Polymorph.
  [/^Exile all creatures you control, then reveal cards from the top of your library until you reveal that many creature cards\. Put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library\.$/i, () => lu([biblio({ op: "polymorphieDeMasse" })])],
  // La suite retardée de Synthetic Destiny, une fois le nombre connu (`spell-exec/precons-bibliotheque.ts`).
  [/^Reveal cards from the top of your library until you reveal (\d+) creature cards, put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library\.$/i, (m) => lu([biblio({ op: "polymorphieDeMasse", n: parseInt(m[1]!, 10) })])],
  // Synthetic Destiny.
  [/^Exile all creatures you control\. At the beginning of the next end step, reveal cards from the top of your library until you reveal that many creature cards, put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library\.$/i, () => lu([biblio({ op: "polymorphieRetardee" })])],
  // Cache Grab.
  [/^([^]+?)\s*If you control an? (\w+) or returned an? \2 card to your hand this way, create a (\w+) token\.$/i, (m, lire) => {
    const avant = lire(m[1]!);
    return complet(avant) ? { ...avant, effects: [...avant.effects, biblio({ op: "jetonSiSousType", sousType: m[2]!, jeton: m[3]! })] } : null;
  }],
  // Aethermage's Touch : la créature arrive avec une capacité.
  [/^Reveal the top (\w+) cards of your library\. You may put a creature card from among them onto the battlefield\. It gains "([^"]+)" Then put the rest of the cards revealed this way on the bottom of your library in any order\.$/i, (m) =>
    lu([
      { type: "topLook", who: "you", count: nombre(m[1]!), how: "reveal" },
      { type: "topTake", filtre: [{ mots: ["creature"] }], max: 1, may: true, to: "battlefield" },
      { type: "gainPrecedents", avant: [1], textes: [m[2]!.replace(/\bit\b/g, "~")], duration: "forever" },
      { type: "topRest", to: "bottom" },
    ])],
  // Angelic Aberration.
  [/^Sacrifice any number of creatures each with base power or toughness (\d+) or less\. Create that many (.+?)\.$/i, (m) => {
    const token = parseToken(m[2]!.replace(/tokens\b/, "token"));
    return token ? lu([biblio({ op: "sacrificeContreJetons", max: parseInt(m[1]!, 10), token })]) : null;
  }],
  // Wreck Hunter.
  [/^Choose target player\. You create a tapped (Powerstone|Treasure|Clue|Food) token for each nonland card in that player's graveyard that was put there from the battlefield this turn\.$/i, (m) =>
    lu([biblio({ op: "jetonsParCartesMortes", target: 0, jeton: m[1]!, tapped: true })], [playerTarget("target player")])],
  // Moonlight Bargain.
  [/^Look at the top (\w+) cards of your library\. For each card, put that card into your graveyard unless you pay (\d+) life\. Then put the rest into your hand\.$/i, (m) => lu([biblio({ op: "regarderPayerParCarte", count: nombre(m[1]!), vie: parseInt(m[2]!, 10) })])],
  // Reality Scramble.
  [/^Put target permanent you own on the bottom of your library\. Reveal cards from the top of your library until you reveal a card that shares a card type with that permanent\. Put that card onto the battlefield and the rest on the bottom of your library in a random order\.$/i, () => {
    const filter = parsePermanentFilter("permanent you own");
    return filter ? lu([biblio({ op: "remplacerParRevelation", target: 0, meme: true, melangeAleatoire: true })], [{ label: permanentLabel(filter), permanent: filter }]) : null;
  }],
  // Proteus Staff.
  [/^Put target creature on the bottom of its owner's library\. That creature's controller reveals cards from the top of their library until they reveal a creature card\. The player puts that card onto the battlefield and the rest on the bottom of their library in any order\.$/i, () =>
    lu([biblio({ op: "remplacerParRevelation", target: 0 })], [{ label: "créature", permanent: parsePermanentFilter("creature")! }])],
  // Unfinished Business.
  [/^(Return target creature card from your graveyard to the battlefield), then return up to two target Aura and\/or Equipment cards from your graveyard to the battlefield attached to that creature\.$/i, (m, lire) => {
    const creature = lire(`${m[1]!}.`);
    const autres = lire("Return up to two target Aura and/or Equipment cards from your graveyard to the battlefield.");
    if (!complet(creature) || !complet(autres) || creature.targets.length !== 1) return null;
    return lu([...creature.effects, biblio({ op: "retourAttache", cartes: autres.targets.map((_t, i) => i + 1), hote: 0 })], [...creature.targets, ...autres.targets]);
  }],
  // Liberated Livestock.
  [/^(Create .+?\.) For each of those tokens, you may put an Aura card from your hand and\/or graveyard onto the battlefield attached to it\.$/i, (m, lire) => {
    const jetons = lire(m[1]!);
    if (!complet(jetons) || jetons.effects.some((e) => e.type !== "token")) return null;
    return { ...jetons, effects: [...jetons.effects, biblio({ op: "auraSurChaque", avant: jetons.effects.map((_e, i) => i + 1) })] };
  }],
  // Retether : seules les créatures peuvent être enchantées ainsi.
  [/^Return each Aura card from your graveyard to the battlefield\. Only creatures can be enchanted this way\.$/i, () => lu([biblio({ op: "retourAurasSurCreatures" })])],
  // Inventory Management.
  [/^For each Aura and Equipment you control, you may attach it to a creature you control\.$/i, () => lu([biblio({ op: "attacherChacun" })])],
  // Collision of Realms.
  [/^Each player shuffles all creatures they own into their library\. Each player who shuffled a nontoken creature into their library this way reveals cards from the top of their library until they reveal a creature card, then puts that card onto the battlefield and the rest on the bottom of their library in a random order\.$/i, () => lu([biblio({ op: "collisionDesMondes" })])],
  // Animal Friend.
  [/^Create a (.+?token)\. Put a ([+-]\d+\/[+-]\d+) counter on that token for each Aura and Equipment attached to (?:this creature|~) other than (.+?)\.$/i, (m) => {
    const token = parseToken(m[1]!);
    return token ? lu([biblio({ op: "jetonAvecMarqueursAttaches", token, kind: m[2]!, saufNom: m[3]! })]) : null;
  }],
  // Scholarship Sponsor.
  [/^Each player who controls fewer lands than the player who controls the most lands searches their library for a number of basic land cards less than or equal to the difference, puts those cards onto the battlefield tapped, then shuffles\.$/i, () => lu([biblio({ op: "rattrapageTerrains" })])],
  // Urianger Augurelt.
  [/^Look at the top card of your library\. You may exile it face down\.$/i, () => lu([biblio({ op: "peutExilerDessus" })])],
  // Expert-Level Safe.
  [/^You and target opponent each secretly choose 1, 2, or 3\. Then those choices are revealed\. If they match, sacrifice (?:this artifact|~) and put all cards exiled with it into their owners' hands\. Otherwise, exile the top card of your library face down\.$/i, () =>
    lu([biblio({ op: "coffreSecret", target: 0, max: 3 })], [playerTarget("target opponent")])],
  // Yavimaya Dryad.
  [/^(?:You may )?Search your library for an? (\w+) card, put it onto the battlefield tapped under target player's control, then shuffle\.$/i, (m) =>
    lu([{ type: "search", types: [m[1]!.toLowerCase()], to: "battlefield", reveal: false, tapped: true, may: true, pour: 0 }], [playerTarget("target player")])],
  // Estrid, Preston Garvey.
  [/^Untap each enchanted permanent you control\.$/i, () => lu([biblio({ op: "degagerEnchantes", filter: { types: [], notTypes: [], controller: "you", enchanted: true } })])],
  [/^Create an? (\w+)(?: (\w+))? Aura enchantment token named (.+?) attached to (another )?(up to one )?target (.+?)\. (?:The token has|It has) enchant (\w+) and (.+?)\.?$/i, (m) => {
    const [, c1, c2, nom, autre, jusqua, cible, enchante, suite] = m;
    const couleurs: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    const colors = [c1, c2].filter(Boolean).map((c) => couleurs[c!.toLowerCase()]);
    const filter = parsePermanentFilter(cible!);
    if (!filter || colors.some((c) => !c)) return null;
    // « "Enchanted land has '{T}: Add …'" » : les guillemets simples redeviennent doubles.
    const texte = /^umbra armor$/i.test(suite!) ? "Umbra armor" : suite!.replace(/^"|"$/g, "").replace(/'/g, '"');
    // La capacité donnée au jeton doit être jouée par le moteur (sinon la carte n'est pas gérée).
    if (!capaciteLue(texte, nom!)) return null;
    const spec: TargetSpec = { label: permanentLabel(filter), permanent: filter, ...(jusqua ? { upTo: true } : {}), ...(autre ? { another: true } : {}) };
    return lu([biblio({ op: "jetonAura", nom: nom!, couleurs: colors as string[], texte: [`Enchant ${enchante!.toLowerCase()}`, texte], cibles: [0] })], [spec]);
  }],
  // Smoke Spirits' Aid.
  [/^For each of up to X target creatures, create a (red|white|blue|black|green) Aura enchantment token named (.+?) attached to that creature\. Those tokens have enchant creature and "([^"]+)"$/i, (m) => {
    const couleurs: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    const filter = parsePermanentFilter("creature")!;
    if (!capaciteLue(m[3]!, m[2]!)) return null;
    return lu([biblio({ op: "jetonAura", nom: m[2]!, couleurs: [couleurs[m[1]!.toLowerCase()]!], texte: ["Enchant creature", m[3]!], cibles: [0], toutes: true })], [{ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true }]);
  }],
  // Rôle attaché à une créature attaquante (Giant Inheritance).
  [/^Create an? (Monster|Royal|Sorcerer|Wicked|Young Hero|Cursed|Virtuous) Role token attached to up to one target attacking creature\.$/i, (m) => {
    const filter = parsePermanentFilter("attacking creature");
    return filter ? lu([{ type: "roleToken", role: m[1]!, host: { target: 0 } }], [{ label: permanentLabel(filter), permanent: filter, upTo: true }]) : null;
  }],
];

export function relirePreconsBibliotheque(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const t = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "").replace(/^(?:Retrace|Split second)[ \t]*$\n?/gim, "").trim();
  const reecrit = REECRITURES.reduce((x, [re, par]) => x.replace(re, par as string), t);
  if (reecrit !== t) {
    const relu = lire(reecrit);
    if (complet(relu)) return relu;
  }
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(reecrit);
    if (!m) continue;
    const res = faire(m, lire);
    if (res) return res;
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : gardé seulement s'il est lu entier par les motifs de ce module. */
export function corpsPreconsBibliotheque(texte: string): SpellEffects | null {
  const lu = parseSpellEffects(texte.charAt(0).toUpperCase() + texte.slice(1), "~");
  return complet(lu) && lu.effects.some((e) => e.type === "preconsBiblio" || (e.type === "search" && e.pour !== undefined)) ? lu : null;
}
