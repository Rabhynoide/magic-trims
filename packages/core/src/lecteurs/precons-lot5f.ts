/**
 * Préconstruits, partie 5f, la dernière : les cartes qui manquaient à quatre decks.
 *
 * Comme `precons-lot5e.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot5f.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot5f } from "../effects-types-effets-42.js";
import { capacitesLisibles } from "../effects-helpers.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpLot5f): Effect => ({ type: "preconsLot5f", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? (parseInt(mot, 10) || 0);
const SOI = "(?:~|this (?:creature|artifact|enchantment|permanent))";
const adversaire: TargetSpec = { label: "adversaire", player: true, opponent: true };

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Kefka, Dancing Mad : les lancers se font pendant la résolution (608.2g), puis les pertes de PV.
  [/^(exile a card at random from each opponent's graveyard\.) You may cast any number of spells from among cards exiled this way without paying their mana costs\. Then each player who owns a spell you cast this way loses life equal to its mana value\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) && r.targets.length === 0 ? lu([...r.effects, { type: "castFree", from: "thisWay", any: true, filter: {} }, lot({ op: "proprietairesPerdent" })]) : null;
  }],
  // Locke, Treasure Hunter (« Mug »).
  [/^(each player mills a card\. If a land card was milled this way, create a Treasure token\.) Until end of turn, you may cast a spell from among those cards\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) && r.targets.length === 0 ? lu([...r.effects, lot({ op: "lancerUneMeulee" })]) : null;
  }],
  // Strago and Relm (« Sketch and Lore »).
  [/^Target opponent exiles cards from the top of their library until they exile an instant, sorcery, or creature card\. You may cast that card without paying its mana cost\. If you cast a creature spell this way, it gains haste and "([^"]+)"$/i, (m) =>
    capacitesLisibles([m[1]!]) ? lu([lot({ op: "exilerPuisLancer", target: 0, gains: { keywords: ["haste"], abilities: [m[1]!] } })], [adversaire]) : null],
  // Espers to Magicite.
  [/^(Exile each opponent's graveyard\.) When you do, choose up to one target creature card exiled this way\. Create a token that's a copy of that card, (except .+)\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    const jeton = lire(`Create a token that's a copy of that card, ${m[2]!}.`);
    const e = jeton.effects[0];
    return complet(r) && complet(jeton) && jeton.effects.length === 1 && e?.type === "copyEventCard" && e.except ? lu([...r.effects, lot({ op: "reflexeCopierUneExilee", except: e.except })]) : null;
  }],
  // Rejoin the Fight.
  [/^(Mill \w+ cards\.) Then starting with the next opponent in turn order, each opponent chooses a creature card in your graveyard that hasn't been chosen\. Return each card chosen this way to the battlefield under your control\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "chaqueAdversaireChoisitUneMorte" })]) : null;
  }],
  // Life of the Party.
  [/^each opponent creates a token that's a copy of it\. The tokens are goaded for the rest of the game\.$/i, () => lu([lot({ op: "copiesProvoqueesPourChacun" })])],
  // Master of Ceremonies.
  [/^each opponent chooses money, friends, or secrets\. For each player who chose money, you and that player each create a Treasure token\. For each player who chose friends, you and that player each (create an? [^.]+ creature token\.) For each player who chose secrets, you and that player each draw a card\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    const e = r.effects[0];
    return complet(r) && r.effects.length === 1 && e?.type === "token" && !e.tapped ? lu([lot({ op: "argentAmisSecrets", jeton: e.token })]) : null;
  }],
  // Zurzoth, Chaos Rider.
  [/^you and those players each draw a card, then discard a card at random\.$/i, () => lu([lot({ op: "piocherPuisDefausserAuHasard" })])],
  // Excess.
  [/^Create a Treasure token for each creature you controlled that dealt combat damage to a player this turn\.$/i, () => lu([lot({ op: "tresorParCreatureQuiABlesse" })])],
  // Archfiend of Spite.
  [/^that source's controller loses that much life unless they sacrifice that many permanents of their choice\.$/i, () => lu([lot({ op: "perdreOuSacrifier" })])],
  // Chainer, Nightmare Adept.
  [/^You may cast an? (creature|artifact|enchantment) spell from your graveyard this turn\.$/i, (m) => lu([lot({ op: "unSortDuCimetiere", types: [m[1]!.toLowerCase()] })])],
  // Boneyard Parley.
  [/^Exile up to (\w+) target creature cards from graveyards\. An opponent separates those cards into two piles\. Put all cards from the pile of your choice onto the battlefield under your control and the rest into their owners' graveyards\.$/i, (m) => {
    const max = nombre(m[1]!);
    return max ? lu([lot({ op: "pilesDesExilees" })], [{ label: "carte de créature d'un cimetière", graveyard: { types: ["creature"], whose: "any" }, anyNumber: true, max }]) : null;
  }],
  // From Under the Floorboards : la quantité dépend du coût payé (702.35a).
  [/^Create (\w+) ((?:tapped )?\d+\/\d+ [^.]+ creature) tokens and you gain (\d+) life\. If (?:this spell|~)'s madness cost was paid, instead create X of those tokens and you gain X life\.$/i, (m, lire) => {
    const r = lire(`Create two ${m[2]!} tokens and you gain 2 life.`);
    const [jetons, vie] = r.effects;
    if (!complet(r) || r.effects.length !== 2 || jetons?.type !== "token" || vie?.type !== "life" || !nombre(m[1]!)) return null;
    return lu([{ ...jetons, count: { q: { selonFolie: { sinon: nombre(m[1]!) } } } }, { ...vie, amount: { q: { selonFolie: { sinon: parseInt(m[3]!, 10) } } } }]);
  }],
  // Vesuvan Drifter.
  [new RegExp(`^you may reveal the top card of your library\\. If you reveal a creature card this way, ${SOI} becomes a copy of that card until end of turn, except it has (flying)\\.$`, "i"), (m) => lu([lot({ op: "revelerPourDevenirCopie", except: { keywords: [m[1]!.toLowerCase()] } })])],
  // Planeswalker's Mischief.
  [/^Target opponent reveals a card at random from their hand\. If it's an instant or sorcery card, exile it\. You may cast it without paying its mana cost for as long as it remains exiled\. At the beginning of the next end step, if you haven't cast it, return it to its owner's hand\.$/i, () => lu([lot({ op: "revelerAuHasardPuisExiler", target: 0 })], [adversaire])],
  // Psychic Battle.
  [/^each player reveals the top card of their library\. The player who reveals the card with the greatest mana value may change the target or targets\. If two or more cards are tied for greatest, the target or targets remain unchanged\. Changing targets this way doesn't trigger abilities of permanents named ~\.$/i, () => lu([lot({ op: "duelPourLesCibles" })])],
  // Space Beleren (702.158d).
  [/^Creatures in each sector can be blocked this turn only by creatures in the same sector\.$/i, () => lu([lot({ op: "blocageParSecteur" })])],
  [/^Put a \+1\/\+1 counter on each creature in the sector of your choice\.$/i, () => lu([lot({ op: "surLeSecteur", faire: "marqueur" })])],
  [/^Destroy all creatures in the sector of your choice\.$/i, () => lu([lot({ op: "surLeSecteur", faire: "detruire" })])],
];

/** Mots-clés lus à part : mis de côté pour les motifs, puis relus. */
const LIGNES_A_PART = /^(?:Madness|Aftermath)\b.*$/gim;

export function relirePreconsLot5f(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "");
  const aPart = entier.match(LIGNES_A_PART) ?? [];
  const t = entier.replace(LIGNES_A_PART, "").trim().replace(/\s+/g, " ");
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (!res) continue;
    if (aPart.length === 0) return res;
    const avec = lire(aPart.join("\n"));
    if (avec.unknown.length > 0) return null;
    return { ...avec, effects: res.effects, targets: res.targets, unknown: [] };
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : seulement les motifs de ce module, lus sur le corps entier. */
export function corpsPreconsLot5f(texte: string): SpellEffects | null {
  const res = relirePreconsLot5f(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
