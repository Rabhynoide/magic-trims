/**
 * Préconstruits, lot 2 : lancer et jouer autrement, quantités, destruction et blessures.
 *
 * Comme `precons-bibliotheque.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change
 * jamais. Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot2.ts`.
 */
import { parsePermanentFilter, playerTarget, permanentLabel } from "../effects-filters.js";
import { damageTarget } from "../effects-helpers.js";
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot2 } from "../effects-types-effets-34.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && lu.effects.length > 0;
const lot = (op: OpLot2): Effect => ({ type: "preconsLot2", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const creatureSpec = (texte: string): TargetSpec | null => {
  const filter = parsePermanentFilter(texte);
  return filter ? { label: permanentLabel(filter), permanent: filter } : null;
};

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  [/^Counter target spell you don't control\.$/i, () => lu([{ type: "counter", target: 0 }], [{ label: "sort que tu ne contrôles pas", spell: { types: [], notTypes: [], opponentControls: true } }])],
  [/^Counter each spell you don't control\.$/i, () => lu([lot({ op: "contrerSortsAdverses" })])],
  [/^goad up to X target creatures your opponents control\.$/i, () => lu([{ type: "goad", targets: [0], fromIndex: true }], [{ label: "créature d'un adversaire", permanent: { types: ["creature"], notTypes: [], controller: "opponent" }, anyNumber: true, distinct: true, maxX: true }])],
  [/^(?:Blade Beam — )?Destroy any number of target tapped creatures with different controllers\.$/i, (_m, lire) => {
    const r = lire("Destroy any number of target tapped creatures.");
    return complet(r) ? lu(r.effects, r.targets.map((t) => ({ ...t, differentControllers: true }))) : null;
  }],
  [/^Put a card exiled with (?:~|this artifact) into its owner's graveyard\. If it's a land card, create a Treasure token\. If it's a nonland card, create a 2\/2 black Rogue creature token\.$/i, () => lu([lot({ op: "rendreCarteExilee" })])],
  [/^Tap two other target creatures\.$/i, (_m, lire) => {
    const r = lire("Tap two target creatures.");
    return complet(r) ? lu(r.effects, r.targets.map((t) => ({ ...t, another: true }))) : null;
  }],
  [/^(.+? Clash with an opponent\.) If you win, creatures that player controls don't untap during the player's next untap step\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "figerCreaturesAffrontement" })], r.targets) : null;
  }],
  [/^each opponent sacrifices a permanent of their choice that shares a card type with it\.$/i, () => lu([lot({ op: "sacrificeTypeCommun" })])],
  [/^the next artifact creature spell and the next Spacecraft spell you cast this turn have undaunted\.$/i, () => lu([{ type: "nextSpellGrant", grant: "Undaunted", types: ["artifact creature"] }, { type: "nextSpellGrant", grant: "Undaunted", types: ["spacecraft"] }])],
  [/^each opponent dealt combat damage this game by a creature named .+? loses life equal to the amount of life you gained this turn\.$/i, () => lu([lot({ op: "perteDesTouchesParNom" })])],
  // Start the TARDIS : « You may planeswalk. » sans pioche de plans (701.31) : rien à faire.
  [/^(Surveil \d+, then draw a card\.) You may planeswalk\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "transplanerSansPlans" })], r.targets) : null;
  }],
  // Survival Cache : « Then if X, draw a card. » : la condition se lit comme une phrase à part.
  [/^(.+?\.) Then if (.+?), (draw a card)\.$/i, (m, lire) => {
    const r = lire(`${m[1]!} If ${m[2]!}, ${m[3]!}.`);
    return complet(r) ? r : null;
  }],
  [/^Choose up to one creature\. Destroy the rest\.$/i, () => lu([lot({ op: "detruireSaufUne" })])],
  [/^Each player chooses a number of lands they control equal to the number of lands controlled by the player who controls the fewest, then sacrifices the rest\. Players discard cards and sacrifice creatures the same way\.$/i, () => lu([lot({ op: "equilibre" })])],
  [/^Destroy target creature\. Its controller loses life equal to its power plus its toughness\.$/i, (_m, lire) => {
    const d = lire("Destroy target creature.");
    return complet(d) ? lu([...d.effects, lot({ op: "perteForceEtEndurance", target: 0 })], d.targets) : null;
  }],
  [/^((?:Create .+? tokens\. )?)Then each creature that isn't an? (.+?) gets -1\/-1 until end of turn for each creature you control that's an? (.+?)\.$/i, (m, lire) => {
    const types = m[3]!.split(/,? (?:or |and )?/).filter(Boolean);
    if (m[2] !== m[3]) return null;
    const avant = m[1]!.trim() ? lire(m[1]!.trim()) : lu([]);
    return avant.unknown.length === 0 ? lu([...avant.effects, lot({ op: "affaiblirHorsTypes", types })], avant.targets) : null;
  }],
  [/^Each player with fewer cards in hand than the player with the most cards in hand draws cards equal to the difference\.$/i, () => lu([lot({ op: "piocherDifference" })])],
  [/^Exile all other spells and counter all abilities\.$/i, () => lu([lot({ op: "exilerSortsContrerCapacites" })])],
  [/^For each player, ~ deals damage to that player and each creature that player controls equal to the number of creatures they control\.$/i, () => lu([lot({ op: "blessuresParSesCreatures" })])],
  [/^Each player exiles all artifact cards from their graveyard, then sacrifices all artifacts they control, then puts all cards they exiled this way onto the battlefield\.$/i, () => lu([lot({ op: "echangeArtefacts" })])],
  [/^Choose a permanent type\. Return all cards of the chosen type from your graveyard to your hand\.$/i, () => lu([lot({ op: "reprendreUnType" })])],
  [/^For each different power among creatures on the battlefield, choose a creature with that power\. Destroy each creature not chosen this way\.$/i, () => lu([lot({ op: "jugementParForce" })])],
  [/^Choose target creature you control\. Destroy all creatures with power less than that creature's power\.$/i, () => {
    const spec = creatureSpec("creature you control");
    return spec ? lu([lot({ op: "detruireMoinsFortes", target: 0 })], [spec]) : null;
  }],
  [/^~ deals X plus (\d+) damage to each creature that didn't enter this turn\.$/i, (m) => lu([lot({ op: "blessuresAuxAnciennes", plus: parseInt(m[1]!, 10) })])],
  [/^Each player may discard their hand and draw cards equal to the greatest mana value of a commander they own on the battlefield or in the command zone\.$/i, () => lu([lot({ op: "rouletteDuCommandant" })])],
  [/^Choose three target creature cards in your graveyard\. Return two of them at random to the battlefield and put the other on the bottom of your library\.$/i, (_m, lire) => {
    const cibles = lire("Return three target creature cards from your graveyard to the battlefield.");
    return complet(cibles) && cibles.targets.length === 3 ? lu([lot({ op: "valseSinistre" })], cibles.targets) : null;
  }],
  [/^Choose target opponent\. You create X 3\/3 green Beast creature tokens, where X is the number of artifacts that player controls\.$/i, () => lu([lot({ op: "troupeauCurieux", target: 0 })], [playerTarget("target opponent")])],
  [/^For each opponent, choose a nonland permanent that player controls\. Destroy one of them chosen at random\.$/i, () => lu([lot({ op: "canonDeBataille" })])],
  [/^(?:it|~) deals (\d+) damage to target opponent chosen at random\.$/i, (m) => lu([lot({ op: "blessuresAdversaireAuHasard", amount: parseInt(m[1]!, 10) })])],
  [/^You and defending player each draw a card, then discard a card\. Put (\w+) \+1\/\+1 counters on ~ if you discarded the card with the greatest mana value among those cards or tied for greatest\.$/i, (m) => {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    return n ? lu([lot({ op: "duelDeDefausse", counters: n })]) : null;
  }],
  [/^(?:you may have )?(?:it|~) deals? damage equal to its power to you and any target\.$/i, () => lu([lot({ op: "frapperSoiEtCible", target: 0 })], [damageTarget("any target")!])],
  [/^Each opponent may sacrifice a nontoken creature of their choice\. Each opponent who doesn't loses (\d+) life for each instant and sorcery card in your graveyard\.$/i, (m) => lu([lot({ op: "sacrifierOuPerdre", parCarte: parseInt(m[1]!, 10) })])],
  [/^Each opponent who lost life this turn sacrifices a creature with the greatest power among creatures they control\.$/i, () => lu([lot({ op: "sacrificePlusForteDesBlesses" })])],
  [/^Target opponent sacrifices a creature or planeswalker they control with the greatest mana value among creatures and planeswalkers they control\.$/i, () => lu([lot({ op: "sacrificePlusGrandeValeur", target: 0 })], [playerTarget("target opponent")])],
  [/^remove enchanted creature from combat\. Then draw a card for each tapped creature its controller controls\.$/i, () => lu([lot({ op: "piocherParEngagees" })])],
  [/^You may reveal X black cards in your hand\. If you do, target creature gets -X\/-X until end of turn\.$/i, () => {
    const spec = creatureSpec("creature");
    return spec ? lu([lot({ op: "revelerCartesNoires", target: 0 })], [spec]) : null;
  }],
  [/^choose any number of creatures with different powers\. Each of them gets \+X\/\+X and gains vigilance until end of turn, where X is ~'s power\.$/i, () => lu([lot({ op: "zeloteForces" })])],
  [/^draw a card, then exile a card from your hand face down\. It becomes foretold\. Its foretell cost is its mana cost reduced by \{(\d+)\}\.$/i, (m, lire) => {
    const pioche = lire("Draw a card.");
    return complet(pioche) ? lu([...pioche.effects, lot({ op: "presagerDeLaMain", reduction: parseInt(m[1]!, 10) })]) : null;
  }],
  [/^Sacrifice a creature\. If you do, draw a card, then you may put a creature card and\/or a land card from your hand onto the battlefield\.$/i, () => lu([lot({ op: "decisionDeYuna" })])],
  [/^draw three cards\. You may put up to (\w+) land cards from your hand onto the battlefield tapped\.$/i, (m, lire) => {
    const pioche = lire("Draw three cards.");
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    return complet(pioche) && n ? lu([...pioche.effects, lot({ op: "terrainsDeLaMain", count: n })]) : null;
  }],
];

/** Lignes de mot-clé lues à part (leur coût vient du texte de la carte) : mises de côté pour les motifs, puis relues. */
const LIGNES_MOTS_CLES = /^(?:Rebound|Retrace|Split second|Cascade|Jump-start|(?:Suspend|Foretell|Flashback|Madness|Overload)\b.*?)[ \t]*$/gim;

export function relirePreconsLot2(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "");
  const motsCles = entier.match(LIGNES_MOTS_CLES) ?? [];
  const t = entier.replace(LIGNES_MOTS_CLES, "").trim();
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (!res) continue;
    if (motsCles.length === 0) return res;
    const avec = lire(motsCles.filter((l) => !/^Cascade/i.test(l)).join("\n"));
    if (motsCles.every((l) => /^Cascade/i.test(l))) return res;
    if (avec.unknown.length > 0) return null;
    return { ...avec, effects: res.effects, targets: res.targets, unknown: [] };
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : gardé seulement s'il est lu entier par les motifs de ce module. */
export function corpsPreconsLot2(texte: string): SpellEffects | null {
  const res = parseSpellEffects(texte.charAt(0).toUpperCase() + texte.slice(1), "~");
  return complet(res) && res.effects.some((e) => e.type === "preconsLot2" || (e.type === "nextSpellGrant" && e.grant === "Undaunted")) ? res : null;
}
