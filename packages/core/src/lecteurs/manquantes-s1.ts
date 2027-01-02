/**
 * Cartes Commander manquantes, lot S1 : les plus jouées (rang EDHREC) que les autres lecteurs ne lisaient pas.
 *
 * Comme `precons-lot5f.ts` : relecture d'un texte resté non lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/manquantes-s1.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpS1 } from "../effects-types-effets-43.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpS1): Effect => ({ type: "manquantesS1", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? (parseInt(mot, 10) || 0);

/** Des phrases lues l'une après l'autre, sans cible (ou une seule phrase en avec des cibles). */
function suite(lire: Lire, ...phrases: string[]): SpellEffects | null {
  const parties = phrases.map((p) => lire(p));
  if (!parties.every(complet)) return null;
  const avecCibles = parties.filter((p) => p.targets.length > 0);
  if (avecCibles.length > 1 || (avecCibles.length === 1 && parties[0] !== avecCibles[0])) return null;
  return lu(parties.flatMap((p) => p.effects), avecCibles[0]?.targets ?? []);
}

const joueur: TargetSpec = { label: "joueur", player: true };
const creature = (texte: string, lire: Lire): TargetSpec | null => {
  const r = lire(`Exile ${texte}.`);
  return r.targets.length === 1 && r.unknown.length === 0 ? r.targets[0]! : null;
};

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Bonny Pall.
  [/^create Beau, a legendary blue Ox creature token with "Beau's power and toughness are each equal to the number of lands you control\."$/i, (_m, lire) =>
    lire("Create a legendary blue Ox creature token named Beau with \"This token's power and toughness are each equal to the number of lands you control.\"")],
  // The Sentry.
  [/^target opponent creates The Void, a legendary 5\/5 black Horror Villain creature token with flying, indestructible, and "The Void attacks each combat if able\."$/i, (_m, lire) =>
    lire("Target opponent creates a legendary 5/5 black Horror Villain creature token named The Void with flying, indestructible, and \"This token attacks each combat if able.\"")],
  // You Look Upon the Tarrasque (« Gather Your Courage »).
  [/^(?:Gather Your Courage [—-] )?Target creature gets \+5\/\+5 and gains indestructible until end of turn\. All creatures your opponents control able to block that creature this turn do so\.$/i, (_m, lire) => {
    const a = lire("Target creature gets +5/+5 and gains indestructible until end of turn.");
    const b = lire("All creatures able to block target creature this turn do so.");
    return complet(a) && complet(b) ? lu([...a.effects, ...b.effects], a.targets) : null;
  }],
  // Full Throttle.
  [/^At the beginning of each combat this turn, untap all creatures that attacked this turn\.$/i, () => lu([{ type: "delayedTrigger", text: "At the beginning of each combat, untap all creatures that attacked this turn.", once: false }])],
  // Tony Stark.
  [/^you may put an artifact card from your hand onto the battlefield\. If it's an Equipment, attach it to ~\.$/i, () => lu([lot({ op: "poserArtefactEtAttacher" })])],
  // Ajani Unrelenting.
  [/^~ deals (\d+) damage to each creature except for tokens you control\.$/i, (m) => lu([lot({ op: "blesserSaufMesJetons", n: parseInt(m[1]!, 10) })])],
  // What Must Be Done.
  [/^(?:Release Juno [—-] )?Return target historic permanent card from your graveyard to the battlefield\. It enters with two additional \+1\/\+1 counters on it if it's a creature\.$/i, () =>
    lu([lot({ op: "revenirAvecMarqueursSiCreature", cible: 0, n: 2 })], [{ label: "carte de permanent historique de ton cimetière", graveyard: { types: ["creature", "artifact", "enchantment", "land", "planeswalker", "battle"], whose: "you", historic: true } }])],
  // Light-Paws.
  [/^you may search your library for an Aura card with mana value less than or equal to that Aura and with a different name than each Aura you control, put that card onto the battlefield attached to ~, then shuffle\.$/i, () => lu([lot({ op: "chercherAuraPourSource" })])],
  // Press the Enemy.
  [/^(Return target spell or nonland permanent an opponent controls to its owner's hand\.) You may cast an instant or sorcery spell with equal or lesser mana value from your hand without paying its mana cost\.$/i, (m, lire) => {
    const r = parseSpellEffects(m[1]!, "~");
    return complet(r) ? lu([lot({ op: "renvoyerPuisLancer", cible: 0 })], r.targets) : null;
  }],
  // Getaway Glamer.
  [/^(?:\+ \{\d+\} [—-] )?Destroy target creature if no other creature has greater power\.$/i, (_m, lire) => {
    const t = creature("target creature", lire);
    return t ? lu([lot({ op: "detruireSiPlusForte", cible: 0 })], [t]) : null;
  }],
  // Tifa's Limit Break.
  [/^(?:Final Heaven [—-] (?:\{[^}]+\})+ [—-] )?Triple target creature's power and toughness until end of turn\.$/i, (_m, lire) => {
    const t = creature("target creature", lire);
    return t ? lu([lot({ op: "tripler", cible: 0 })], [t]) : null;
  }],
  // Get Out.
  [/^Return one or two target creatures and\/or enchantments you own to your hand\.$/i, (_m, lire) => {
    const r = lire("Return up to two target creatures you control to their owners' hands.");
    if (!complet(r)) return null;
    const cibles = r.targets.map((t, i) => ({ ...t, label: "créature ou enchantement que tu possèdes", upTo: i === 1, permanent: { types: ["creature", "enchantment"], notTypes: [], owner: "you" as const } }));
    return lu(r.effects, cibles);
  }],
  // Gix's Command : « up to one creature » n'est pas une cible, choisie à la résolution.
  [/^Put two \+1\/\+1 counters on up to one creature\. It gains lifelink until end of turn\.$/i, (_m, lire) => {
    const r = lire("Put two +1/+1 counters on target creature. It gains lifelink until end of turn.");
    if (!complet(r)) return null;
    const choix: Effect = { type: "choisirEnCible", target: 40, zone: "battlefield", filtre: { types: ["creature"], notTypes: [] } };
    return lu([choix, ...r.effects.map((e) => ({ ...e, target: 40 }) as Effect)]);
  }],
  // Abiding Grace.
  [/^Return target creature card with mana value (\d+) from your graveyard to the battlefield\.$/i, (m, lire) => {
    const r = lire("Return target creature card from your graveyard to the battlefield.");
    const t = r.targets[0];
    if (!complet(r) || !t?.graveyard) return null;
    const v = parseInt(m[1]!, 10);
    return lu(r.effects, [{ ...t, label: `carte de créature de valeur de mana ${v} de ton cimetière`, graveyard: { ...t.graveyard, minManaValue: v, maxManaValue: v } }]);
  }],
  // Daretti, Rocketeer Engineer.
  [/^choose target artifact card in your graveyard\. You may sacrifice an artifact\. If you do, return the chosen card to the battlefield\.$/i, (_m, lire) => {
    const r = lire("Return target artifact card from your graveyard to the battlefield.");
    const p = lire("You may sacrifice an artifact. If you do, draw a card.");
    const payer = p.effects[0];
    return complet(r) && payer?.type === "mayPayCost" ? lu([payer, ...r.effects.map((e) => ({ ...e, ifPaid: true }) as Effect)], r.targets) : null;
  }],
  // Bandit's Talent.
  [/^draw an additional card for each opponent who has one or fewer cards in hand\.$/i, () => lu([lot({ op: "piocherParAdversaireSansMain" })])],
  // Caustic Bronco.
  [/^reveal the top card of your library and put it into your hand\. You lose life equal to that card's mana value if ~ isn't saddled\. Otherwise, each opponent loses that much life\.$/i, () => lu([lot({ op: "reveler1EtPerdre" })])],
  // Kastral.
  [/^(?:You may )?put an? (\w+) creature card from your hand or graveyard onto the battlefield with a finality counter on it\.$/i, (m) => lu([lot({ op: "poserDeMainOuCimetiere", sousType: m[1]! })])],
  // Ashcoat of the Shadow Swarm.
  [/^you may mill (\w+) cards\. If you do, return up to (\w+) (\w+) creature cards from your graveyard to your hand\.$/i, (m) => {
    const n = nombre(m[1]!);
    const max = nombre(m[2]!);
    return n && max ? lu([lot({ op: "meulerPuisReprendre", n, max, sousType: m[3]! })]) : null;
  }],
  // Kinscaer Sentry.
  [/^you may put a creature card with mana value X or less from your hand onto the battlefield tapped and attacking, where X is the number of attacking creatures you control\.$/i, () => lu([lot({ op: "poserAttaquantSelonAttaquants" })])],
  // Bringer of the Last Gift.
  [/^each player sacrifices all other creatures they control\. Then each player returns all creature cards from their graveyard that weren't put there this way to the battlefield\.$/i, () => lu([lot({ op: "sacrifierToutPuisRamener" })])],
  // Venom, Lethal Protector.
  [/^you may sacrifice another creature\. If you do, draw X cards, then you may put a permanent card with mana value X or less from your hand onto the battlefield, where X is the sacrificed creature's mana value\.$/i, () => lu([lot({ op: "sacrifierPiocherPoser" })])],
  // Progenitor Exarch.
  [/^incubate (\d+) X times\.$/i, (m) => lu([lot({ op: "incuberFois", n: parseInt(m[1]!, 10) })])],
  // Blood for Bones.
  [/^Return a creature card from your graveyard to the battlefield, then return another creature card from your graveyard to your hand\.$/i, () => lu([lot({ op: "ramenerPuisReprendre" })])],
  // Aurora Awakener.
  [/^(?:Vivid [—-] )?reveal cards from the top of your library until you reveal X permanent cards, where X is the number of colors among permanents you control\. Put any number of those permanent cards onto the battlefield, then put the rest of the revealed cards on the bottom of your library in a random order\.$/i, () => lu([lot({ op: "revelerPermanentsVivid" })])],
  // Lobelia Sackville-Baggins.
  [/^exile target creature card from an opponent's graveyard that was put there from the battlefield this turn, then create X Treasure tokens, where X is the exiled card's power\.$/i, () =>
    lu([lot({ op: "exilerPourTresors", cible: 0 })], [{ label: "carte de créature d'un adversaire morte ce tour", graveyard: { types: ["creature"], whose: "opponent", fromBattlefieldThisTurn: true } }])],
  // Cloudstone Curio.
  [/^you may return another permanent you control that shares a permanent type with it to its owner's hand\.$/i, () => lu([lot({ op: "renvoyerMemeType" })])],
  // Widespread Brutality.
  [/^(Amass Zombies 2), then the Army you amassed deals damage equal to its power to each non-Army creature\.$/i, (m, lire) => {
    const r = lire(`${m[1]!}.`);
    return complet(r) ? lu([...r.effects, lot({ op: "armeeFrappe" })]) : null;
  }],
  // Moonmist.
  [/^Transform all Humans\. (Prevent all combat damage that would be dealt this turn by creatures other than Werewolves and Wolves\.)$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([lot({ op: "transformerHumains" }), ...r.effects], r.targets) : null;
  }],
  // Fall of Cair Andros : X = les blessures en excès (la quantité de l'événement).
  [/^amass (\w+?)s? X, where X is that excess damage\.$/i, (m) => lu([{ type: "amass", subtype: m[1]!, count: { q: { eventAmount: true } } }])],
  // Guilty Conscience.
  [/^~ deals that much damage to that creature\.$/i, () => lu([{ type: "damage", target: "eventCard", amount: { q: { eventAmount: true } } }])],
  [/^(?:\+ \{\d+\} [—-] )?Return up to (\w+) creature cards with total mana value (\d+) or less from your graveyard to the battlefield\.$/i, (m) => {
    const max = nombre(m[1]!);
    return max ? lu([lot({ op: "ramenerParTotal", max, total: parseInt(m[2]!, 10) })]) : null;
  }],
  // Self-Destruct.
  [/^Target creature you control deals X damage to any other target and X damage to itself, where X is its power\.$/i, (_m, lire) => {
    const r = lire("Target creature you control deals damage equal to its power to any other target.");
    return complet(r) && r.effects[0]?.type === "bite" ? lu([lot({ op: "autoDestruction", a: 0, b: 1 })], r.targets) : null;
  }],
  // Bartz and Boko.
  [/^each other (\w+) you control deals damage equal to its power to target creature (an opponent controls|you don't control)\.$/i, (m, lire) => {
    const cible = creature(`target creature ${m[2]!}`, lire);
    return cible ? lu([lot({ op: "chacunMord", filtre: { types: ["creature"], notTypes: [], controller: "you", subtype: m[1]! }, cible: 0 })], [cible]) : null;
  }],
  // Signature Slam.
  [/^Put a \+1\/\+1 counter on target creature you control, then each modified creature you control deals damage equal to its power to target creature you don't control\.$/i, (_m, lire) => {
    const a = lire("Put a +1/+1 counter on target creature you control.");
    const b = creature("target creature you don't control", lire);
    return complet(a) && b ? lu([...a.effects, lot({ op: "chacunMord", filtre: { types: ["creature"], notTypes: [], controller: "you", modified: true }, cible: 1 })], [a.targets[0]!, b]) : null;
  }],
  // Rolling Earthquake : « without horsemanship ».
  [/^~ deals X damage to each creature without (horsemanship|flying) and each player\.$/i, (m, lire) => {
    const r = lire("~ deals X damage to each creature without flying and each player.");
    if (!complet(r)) return null;
    const mot = majuscule(m[1]!.toLowerCase());
    return lu(r.effects.map((e) => ("filter" in e && e.filter && "withoutKeyword" in e.filter ? ({ ...e, filter: { ...e.filter, withoutKeyword: mot } } as Effect) : e)), r.targets);
  }],
  [/^Target player draws 2ˣ cards\.$/i, () => lu([lot({ op: "piocherPuissanceDeux", cible: 0 })], [joueur])],
  // Through the Forest Gate.
  [/^Look at the top (\w+) cards of your library, put any number of land cards from among them onto the battlefield tapped, then shuffle\. You gain (\d+) life\.$/i, (m, lire) =>
    suite(lire, `Look at the top ${m[1]!} cards of your library. Put any number of land cards from among them onto the battlefield tapped, then shuffle.`, `You gain ${m[2]!} life.`)],
  // Lich-Knights' Conquest.
  [/^(Sacrifice any number of artifacts, enchantments, and\/or tokens\.) Return that many creature cards from your graveyard to the battlefield\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "ramenerAutantQueSacrifies" })], r.targets) : null;
  }],
  // Parker Luck.
  [/^two target players each reveal the top card of their library\. They each lose life equal to the mana value of the card revealed by the other player\. Then they each put the card they revealed into their hand\.$/i, () =>
    lu([lot({ op: "reveler2EtPerdre", a: 0, b: 1 })], [{ ...joueur, distinct: true }, { ...joueur, distinct: true, otherThanPrevious: true }])],
  // Chain Assassination.
  [/^(Destroy target creature\.) If another creature died this turn, draw a card\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "piocherSiAutreMorte", cible: 0 })], r.targets) : null;
  }],
  // Battlefield Improvisation.
  [/^(Target creature gets \+\d+\/\+\d+ until end of turn\.) If that creature is attacking, you may attach any number of Equipment you control to it\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "attacherEquipements", cible: 0 })], r.targets) : null;
  }],
  // Ringsight.
  [/^(The Ring tempts you\.) Search your library for a card that shares a color with a legendary creature you control, reveal it, put it into your hand, then shuffle\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "chercherCouleurLegendaire" })]) : null;
  }],
  // Day of Black Sun : « those creatures » sont celles de la première phrase.
  [/^Each creature with mana value X or less loses all abilities until end of turn\. Destroy those creatures\.$/i, (_m, lire) =>
    suite(lire, "Each creature with mana value X or less loses all abilities until end of turn.", "Destroy all creatures with mana value X or less.")],
  // Vicious Rivalry.
  [/^Destroy all artifacts and creatures with mana value X or less\.$/i, (_m, lire) => {
    const r = lire("Destroy all creatures with mana value X or less.");
    const e = r.effects[0];
    return complet(r) && e?.type === "destroyAll" ? lu([{ ...e, filter: { ...e.filter, types: ["artifact", "creature"] } }]) : null;
  }],
];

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

export function relireManquantesS1(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const propre = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "").trim();
  const entier = unMotif(propre.replace(/\s+/g, " "), lire);
  if (entier) return entier;
  // Une ligne à part (coût supplémentaire, autre effet) : elle reste à sa place, lue seule.
  const lignes = propre.split("\n").filter((l) => l.trim() !== "");
  if (lignes.length < 2) return null;
  for (let i = 0; i < lignes.length; i++) {
    const res = unMotif(lignes[i]!.trim(), lire);
    if (!res) continue;
    const parties = [lignes.slice(0, i), null, lignes.slice(i + 1)].map((p) => (p === null ? res : p.length === 0 ? null : lire(p.join("\n")))).filter((p) => p !== null);
    if (parties.some((p) => p.unknown.length > 0) || parties.filter((p) => p.targets.length > 0).length > 1) return null;
    return { ...res, effects: parties.flatMap((p) => p.effects), targets: parties.flatMap((p) => p.targets), unknown: [] };
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : seulement les motifs de ce module, lus sur le corps entier. */
export function corpsManquantesS1(texte: string): SpellEffects | null {
  const res = relireManquantesS1(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
