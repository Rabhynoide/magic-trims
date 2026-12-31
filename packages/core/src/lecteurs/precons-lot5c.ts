/**
 * Préconstruits, partie 5c : les cartes qui manquaient à huit decks.
 *
 * Comme `precons-lot5b.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot5c.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot5c } from "../effects-types-effets-39.js";
import { selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpLot5c): Effect => ({ type: "preconsLot5c", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const ADVERSAIRE: TargetSpec = { label: "adversaire", player: true, opponent: true };

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Fireball : les cibles se partagent les blessures à la résolution, sans choix du joueur (608.2i) ; Dwarven Catapult : sans cibler les créatures.
  [/^~ deals X damage divided evenly, rounded down, among any number of targets\.$/i, (_, lire) => {
    const r = lire("~ deals X damage to each of any number of targets.");
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "blessuresEgales" })], r.targets) : null;
  }],
  [/^~ deals X damage divided evenly, rounded down, among all creatures target opponent controls\.$/i, () => lu([lot({ op: "blessuresEgales", chez: 0 })], [ADVERSAIRE])],
  // Nascent Metamorph : la copie, avant de remettre les cartes révélées sous la bibliothèque.
  [/^(target opponent reveals cards from the top of their library until they reveal a creature card\.) (?:~|this creature) becomes a copy of that card until end of turn\. (Then that player puts all cards revealed this way on the bottom of their library in a random order\.)$/i, (m, lire) => {
    const r = lire(`${majuscule(m[1]!)} ${m[2]!}`);
    return complet(r) && r.effects.at(-1)?.type === "topRest" ? { ...r, effects: [...r.effects.slice(0, -1), lot({ op: "copierLaRevelee" }), r.effects.at(-1)!] } : null;
  }],
  [/^For each opponent, choose up to one target creature that player controls, then return that creature to its owner's hand unless its controller has you draw a card\.$/i, (_, lire) => {
    const r = lire("For each opponent, return up to one target creature that player controls to its owner's hand.");
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "piocherOuRenvoyer" })], r.targets) : null;
  }],
  [/^they put the same number and kind of counters on (?:~|this creature)\.$/i, () => lu([lot({ op: "memesMarqueurs" })])],
  // Guardian Archon : le joueur révélé en payant le coût.
  [/^You and target permanent you control each gain protection from the chosen player until end of turn\.$/i, () =>
    lu([lot({ op: "protegerDuRevele", target: 0 })], [{ label: "permanent que tu contrôles", permanent: { types: [], notTypes: [], controller: "you" } }])],
  // Gideon, Champion of Justice : X est fixé à la résolution (608.2h) ; il garde ses autres types (205.1b).
  [/^(Until end of turn, ~ becomes an?) ([^.]*?creature) with power and toughness each equal to the number of ([a-z]+) counters on (?:him|her|it|them)( and gains [a-z ,]+)?\. (?:He|She|It|They)(?:'s|'re) still a planeswalker\.( Prevent all damage .+)?$/i, (m, lire) => {
    const r = lire(`${m[1]!} 0/0 ${m[2]!}${m[4] ?? ""}.${m[5] ?? ""}`);
    const e = r.effects[0];
    return complet(r) && e?.type === "animate" ? { ...r, effects: [{ ...e, ptX: true, ptFrom: { q: { counters: m[3]!.toLowerCase() } } }, ...r.effects.slice(1)] } : null;
  }],
  [/^Exile all other permanents\.$/i, () => lu([{ type: "exileAll", filter: { types: [], notTypes: [] }, exceptSelf: true }])],
  // Drown in the Loch : la limite dépend du contrôleur de ce qui est visé.
  [/^(Counter target [a-z ]*?spell|Destroy target [a-z ]*?(?:creature|permanent|artifact|enchantment|planeswalker)) with mana value less than or equal to the number of cards in its controller's graveyard\.$/i, (m, lire) => {
    const r = lire(`${m[1]!}.`);
    return complet(r) && r.targets.length === 1 ? { ...r, targets: [{ ...r.targets[0]!, label: `${r.targets[0]!.label} (valeur de mana au plus égale au cimetière de son contrôleur)`, mvAuPlusCimetiere: true }] } : null;
  }],
  [/^(gain control of target .+? for as long as you control ~\.) Then you may attach an Equipment you control to ~\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) ? { ...r, effects: [...r.effects, lot({ op: "equiperLaSource" })] } : null;
  }],
  [/^Draw X cards, where X is the greatest power among creatures you controlled as you cast (?:~|this spell)\. If (?:~|this spell) was cast from exile, you gain twice X life\.$/i, () => lu([lot({ op: "piocherSelonLancement" })])],
  [/^reveal cards from the top of your library until you reveal X creature cards, where X is the number of opponents you have\. Put those creature cards onto the battlefield, then shuffle\. They're goaded for the rest of the game\. For each of those permanents, choose a different opponent\. Each opponent gains control of the permanent for which they were chosen\.$/i, () =>
    lu([lot({ op: "donnerDesCreatures" })])],
  [/^(each player mills .+?\.) For each player, you may cast a card that player milled this way without paying its mana cost\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) ? { ...r, effects: [...r.effects, lot({ op: "lancerUneMeuleeParJoueur" })] } : null;
  }],
  // Teferi's Reproach.
  [/^Choose target opponent\. Until that player's next turn, they gain protection from everything and their life total can't change\. All nonland permanents they control phase out\. Exile ~\.$/i, (_, lire) => {
    const exil = lire("Exile ~.");
    return exil.exileSelf ? { ...exil, ...lu([
      { type: "playerUntilNextTurn", lifeCantChange: true, protection: true, cible: 0 },
      { type: "phaseOutAll", filter: { types: [], notTypes: ["land"] }, ofTarget: 0 },
    ], [ADVERSAIRE]) } : null;
  }],
  [/^(?:Tempting offer — )?Choose target instant or sorcery spell\. Each opponent may copy that spell and may choose new targets for the copy they control\. You copy that spell once plus an additional time for each opponent who copied the spell this way\. You may choose new targets for the copies you control\.$/i, () =>
    lu([lot({ op: "copieTentante", target: 0 })], [{ label: "sort d'éphémère ou de rituel", spell: { types: ["instant", "sorcery"], notTypes: [] } }])],
  [/^The owner of (target .+?) shuffles it into their library, then exiles the top card of their library\. If it's a land card, they put it onto the battlefield\. Otherwise, they may cast it without paying its mana cost\.$/i, (m, lire) => {
    const r = lire(`Destroy ${m[1]!}.`);
    return complet(r) && r.targets.length === 1 && r.effects.length === 1 ? lu([lot({ op: "melangerPuisJouerLeDessus", target: 0 })], r.targets) : null;
  }],
  [/^Each opponent separates the creatures they control into two piles\. For each opponent, you choose one of their piles\. Each opponent sacrifices the creatures in their chosen pile\.$/i, () => lu([lot({ op: "pilesASacrifier" })])],
  [/^exile it if it's an instant or sorcery card\. You may cast that card until the end of your next turn\.$/i, () => lu([lot({ op: "exilerSiEphemere" })])],
  [/^each player reveals the top card of their library\. (?:~|this creature) enters with X \+1\/\+1 counters on it, where X is the total mana value of all cards revealed this way\.$/i, () => lu([lot({ op: "marqueursSelonLesDessus" })])],
];

/** Mots-clés au coût lu à part : mis de côté pour les motifs, puis relus. */
const LIGNES_MOTS_CLES = /^(?:Casualty|Foretell|Flashback|Overload|Cycling|Rebound|Strive|(?:This spell|~) costs)\b.*$/gim;

export function relirePreconsLot5c(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "");
  const motsCles = entier.match(LIGNES_MOTS_CLES) ?? [];
  const t = entier.replace(LIGNES_MOTS_CLES, "").trim().replace(/\s+/g, " ");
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
export function corpsPreconsLot5c(texte: string): SpellEffects | null {
  const res = relirePreconsLot5c(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
