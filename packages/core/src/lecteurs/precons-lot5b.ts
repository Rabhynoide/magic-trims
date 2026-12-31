/**
 * Préconstruits, partie 5b : les cartes qui manquaient seules (ou par deux) à un deck.
 *
 * Comme `precons-lot5a.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot5b.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot5b } from "../effects-types-effets-38.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpLot5b): Effect => ({ type: "preconsLot5b", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? parseInt(mot, 10);
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Aethersnatch.
  [/^Gain control of target spell\. You may choose new targets for it\.$/i, () => lu([{ type: "controlerSort", target: 0 }], [{ label: "sort", spell: { types: [], notTypes: [] } }])],
  // Emissary of Grudges : la condition est vérifiée à la résolution (la cible est n'importe quel sort ou capacité).
  [/^Choose new targets for target spell or ability if it's controlled by the chosen player and if it targets you or a permanent you control\.$/i, () =>
    lu([lot({ op: "changerCiblesSiSecret", target: 0 })], [{ label: "sort ou capacité", spell: { types: [], notTypes: [] }, stackAbility: { activated: true, triggered: true } }])],
  [/^Target opponent draws (\w+) cards, then you draw up to (\w+) cards\. That opponent may repeat this process as many times as they choose\.$/i, (m) =>
    lu([lot({ op: "secretsEchanges", target: 0, lui: nombre(m[1]!), toi: nombre(m[2]!) })], [{ label: "adversaire", player: true, opponent: true }])],
  [/^Choose a nonland permanent you don't control, then each other player chooses a nonland permanent they don't control that hasn't been chosen this way\. Destroy all other nonland permanents\.$/i, () => lu([lot({ op: "sauverPuisDetruire" })])],
  [/^exile cards from the top of your library until you exile a nonland permanent card\. Put that card onto the battlefield or into your hand\.$/i, () => lu([lot({ op: "exilerJusquaNonTerrain" })])],
  // Scion of the Ur-Dragon : la copie, avant le mélange.
  [/^(Search your library for an? .+? card and put it into your graveyard\.) If you do, ~ becomes a copy of that card until end of turn\. Then shuffle\.$/i, (m, lire) => {
    const r = lire(`${m[1]!} Then shuffle.`);
    return complet(r) && r.effects.at(-1)?.type === "topShuffle" ? { ...r, effects: [...r.effects.slice(0, -1), lot({ op: "devenirLaTrouvee" }), r.effects.at(-1)!] } : null;
  }],
  // Turf War.
  [/^for each player, put an? ([a-z]+) counter on target land that player controls\.$/i, (m) =>
    lu([lot({ op: "marquerCibles", kind: m[1]!.toLowerCase() })], [{ label: "terrain", permanent: { types: ["land"], notTypes: [] }, upTo: true, perPlayer: true, eachRequired: true }])],
  [/^that creature's controller gains control of one of those lands of their choice and untaps it\.$/i, () => lu([lot({ op: "prendreTerrainMarque", kind: "contested" })])],
  // Mogg Assassin : l'adversaire qui contrôle la première cible choisit la seconde (601.2c).
  [/^You choose target creature an opponent controls, and that opponent chooses target creature\. Flip a coin\. If you win the flip, destroy the creature you chose\. If you lose the flip, destroy the creature your opponent chose\.$/i, () =>
    lu([lot({ op: "detruireAuTirage", gagne: 0, perdu: 1 })], [
      { label: "créature d'un adversaire", permanent: { types: ["creature"], notTypes: [], controller: "opponent" } },
      { label: "créature", permanent: { types: ["creature"], notTypes: [] }, parAdversaire: true, parControleurDe: 0 },
    ])],
  [/^choose a creature you control and an opponent\. Flip a coin\. If you lose the flip, that opponent gains control of that creature\.$/i, () => lu([lot({ op: "risquerUneCreature" })])],
  // Gyrus : le jeton copie est déjà lu avec une borne de valeur de mana ; « with lesser power » compare à la force de la source.
  [/^((?:you may )?exile target creature card) with lesser power (from your graveyard\. .+)$/i, (m, lire) => {
    const r = lire(`${m[1]!} ${m[2]!}`);
    return complet(r) && r.targets.length === 1 && r.targets[0]!.graveyard ? { ...r, targets: [{ ...r.targets[0]!, label: `${r.targets[0]!.label}, de force inférieure`, graveyard: { ...r.targets[0]!.graveyard, forceSousLaSource: true } }] } : null;
  }],
  // Scattering Stroke : « that spell » est le sort contré, lu avec « Counter target spell » (Mana Drain).
  [/^(Counter target spell\.) (Clash with an opponent)\. If you win, at the beginning of your next main phase, you may (add an amount of \{([WUBRGC])\} equal to that spell's mana value)\.$/i, (m, lire) => {
    const contre = lire(m[1]!);
    const combat = lire(`${m[2]!}.`);
    return complet(contre) && complet(combat) && contre.targets.length === 1
      ? { ...contre, effects: [...contre.effects, ...combat.effects, { type: "delayedManaNextMain", mana: m[4]!.toUpperCase(), amount: { q: { manaValueOf: 0 } }, facultatif: true, ifClash: "win" } as Effect] }
      : null;
  }],
  // Plargg and Nassari.
  [/^each player exiles cards from the top of their library until they exile a nonland card\. An opponent chooses a nonland card exiled this way\. You may cast up to (\w+) spells from among the other cards exiled this way without paying their mana costs\.$/i, (m) =>
    lu([lot({ op: "exilerPuisLancer", max: nombre(m[1]!) })])],
  [/^Exile the top (\w+) cards of your library in a face-down pile, then exile the top \1 cards of your library in a face-up pile\. An opponent chooses one of those piles\. Put that pile into your graveyard\. Look at the cards in the other pile\. You may cast a spell from among them without paying its mana cost\. Put the rest into your hand\.$/i, (m) =>
    lu([lot({ op: "deuxPiles", cartes: nombre(m[1]!) })])],
  [/^Choose a nonbasic land type\. Each land you control of that type becomes a copy of target creature you control until end of turn and gains haste until end of turn\.$/i, () =>
    lu([lot({ op: "terrainsCopies", target: 0 })], [{ label: "créature que tu contrôles", permanent: { types: ["creature"], notTypes: [], controller: "you" } }])],
  // Lucius the Eternal, puis sa capacité retardée (603.7), lue quand elle se déclenche.
  [/^exile it and choose target creature an opponent controls\. When that creature leaves the battlefield, return ~ from exile to the battlefield under its owner's control\.$/i, () =>
    lu([lot({ op: "exilJusquAuDepart", target: 0 })], [{ label: "créature d'un adversaire", permanent: { types: ["creature"], notTypes: [], controller: "opponent" } }])],
  [/^return ~ from exile to the battlefield under its owner's control\.$/i, () => lu([lot({ op: "revenirDExil" })])],
  // Canoptek Wraith.
  [/^you may pay ((?:\{[^}]+\})+) and sacrifice (?:it|~)\. If you do, choose a land you control\. Then search your library for up to (\w+) basic land cards which have the same name as the chosen land, put them onto the battlefield tapped, then shuffle\.$/i, (m) =>
    lu([lot({ op: "payerPuisFouiller", cost: { text: `${m[1]!} et son sacrifice`, mana: m[1]!, sacrifierObjet: "source" }, max: nombre(m[2]!) })])],
  // The Ruinous Powers : la suite se déclenche au lancement (603.12).
  [/^(choose an opponent at random\. .+? you may play that card .+?\.) When you cast a spell this way, its owner loses life equal to its mana value\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) && r.effects.some((e) => e.type === "permissionExil") ? { ...r, effects: r.effects.map((e) => (e.type === "permissionExil" ? { ...e, proprietairePerd: true } : e)) } : null;
  }],
  // Anrakyr the Traveller.
  [/^you may cast an? ([a-z]+) spell from your hand or graveyard by paying life equal to its mana value rather than paying its mana cost\.$/i, (m, lire) => {
    const r = lire(`You may cast an ${m[1]!} spell from your graveyard without paying its mana cost.`);
    const e = r.effects[0];
    return complet(r) && r.effects.length === 1 && e?.type === "castFree" ? lu([{ ...e, from: "handOrGraveyard", vie: true }]) : null;
  }],
  // Gigantoplasm (capacité donnée par la copie) : X est celui de l'activation, sans durée (611.2a).
  [/^~ has base power and toughness X\/X\.$/i, () => lu([{ type: "setBasePT", selfPowerOnly: true, power: "X", toughness: "X", duration: "forever" }])],
  // Avacyn's Judgment : le nombre de blessures, et les cibles possibles, dépendent du coût payé (601.2d).
  [/^(~ deals )(\w+)( damage divided as you choose among any number of targets\.) If (?:this spell|~)'s madness cost was paid, it deals X damage divided as you choose among those permanents and\/or players instead\.$/i, (m, lire) => {
    const r = lire(`${m[1]!}X${m[3]!}`);
    const e = r.effects[0];
    const t = r.targets[0];
    if (!complet(r) || r.effects.length !== 1 || r.targets.length !== 1 || e?.type !== "damageDivided" || !t) return null;
    const n = { q: { selonFolie: { sinon: nombre(m[2]!) } } } as const;
    const { maxX: _x, ...reste } = t;
    return { ...r, effects: [{ ...e, amount: n }], targets: [{ ...reste, maxOf: n }] };
  }],
];

/** Mots-clés au coût lu à part : mis de côté pour les motifs, puis relus. */
const LIGNES_MOTS_CLES = /^(?:Overload|Flashback|Madness|Cycling|Rebound|Cast (?:this spell|~) only)\b.*$/gim;

export function relirePreconsLot5b(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "");
  const motsCles = (entier.match(LIGNES_MOTS_CLES) ?? []).map((l) => l.replace(/^Cast ~/, "Cast this spell"));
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
export function corpsPreconsLot5b(texte: string): SpellEffects | null {
  const res = relirePreconsLot5b(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
