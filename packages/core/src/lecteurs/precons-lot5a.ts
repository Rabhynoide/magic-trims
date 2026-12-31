/**
 * Préconstruits, partie 5a : les cartes qui manquaient seules (ou par deux) à un deck.
 *
 * Comme `precons-lot4.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot5a.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot5a } from "../effects-types-effets-37.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpLot5a): Effect => ({ type: "preconsLot5a", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
/** Un objet qui donne la capacité, écrit par `donneur.ts` (« ‹id|nom› », ou « ‹› » avant que les couches ne l'inscrivent). */
const DONNEUR = "‹(?:([^|›]*)\\|[^›]*)?›";

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // March of Progress ; sa surcharge (702.96a) remplace « target » par « each ».
  [/^Choose (target|each) (.+?)\. For each creature chosen this way, create a token that's a copy of it\.$/i, (m, lire) => {
    const r = lire(/target/i.test(m[1]!) ? `Create a token that's a copy of target ${m[2]!}.` : `For each ${m[2]!}, create a token that's a copy of it.`);
    return complet(r) ? r : null;
  }],
  // Rose Room Treasurer : « Otherwise » vaut à partir de la troisième résolution du tour.
  [/^(.+?) if this is the first or second time this ability has resolved this turn\. Otherwise, (you may pay \{X\}\. When you do, .+)$/i, (m, lire) => {
    const avant = lire(`${m[1]!}.`);
    const apres = lire(m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1));
    if (!complet(avant) || !complet(apres) || avant.targets.length > 0 || apres.targets.length > 0) return null;
    const rangs = (e: Effect, non: boolean): Effect => ({ ...(e as object), ifRangResolution: { rangs: [1, 2], ...(non ? { non: true } : {}) } }) as unknown as Effect;
    return lu([...avant.effects.map((e) => rangs(e, false)), ...apres.effects.map((e) => rangs(e, true))]);
  }],
  // Curse of Inertia : l'attaquant choisit la cible (113.8 : la capacité reste à son contrôleur).
  [/^that attacking player may tap or untap (target .+?) of their choice\.$/i, (m, lire) => {
    const r = lire(`Tap or untap ${m[1]!}.`);
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "engagerOuDegagerParEvenement", target: 0 })], [{ ...r.targets[0]!, chosenByEvent: true, choisieParAttaquant: true }]) : null;
  }],
  [/^Reveal the top (\w+) cards of your library\. Starting with the next opponent in turn order, each opponent chooses a different nonland card from among them\. Put the chosen cards into your hand and the rest on the bottom of your library in a random order\.$/i, (m) => {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    return n ? lu([lot({ op: "revelerEtFaireChoisir", cartes: n })]) : null;
  }],
  [/^Each opponent chooses fame or fortune\. For each player who chose fame, gain control of a creature that player controls until end of turn\. Untap those creatures and they gain haste until end of turn\. For each player who chose fortune, you draw a card and create a Treasure token\.$/i, (_m, lire) => {
    const r = lire("Draw a card. Create a Treasure token.");
    return complet(r) ? lu([lot({ op: "gloireOuFortune", fortune: r.effects })]) : null;
  }],
  [/^Choose left or right\. Starting with you and proceeding in the chosen direction, each player chooses a creature controlled by the next player in that direction\. Each player gains control of the creature they chose\.$/i, () => lu([lot({ op: "succession" })])],
  [/^(.+?), then clash with an opponent\. If you win, repeat this process\.$/i, (m, lire) => {
    const r = lire(`${m[1]!}.`);
    return complet(r) && r.targets.length === 0 ? lu([lot({ op: "recommencerSiGagne", effets: r.effects })]) : null;
  }],
  [/^(Exile the top X cards of your library\. You may cast an instant or sorcery spell .+? from among them without paying its mana cost\.) Then put the exiled instant and sorcery cards that weren't cast this way into your hand and the rest on the bottom of your library in a random order\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) && r.effects.some((e) => e.type === "castFree") ? { ...r, effects: r.effects.map((e) => (e.type === "castFree" ? { ...e, rest: "bottom", sortsEnMain: true } : e)) } : null;
  }],
  [/^exile cards from the top of your library until you exile X permanent cards, where X is the number of times (?:~|this creature) has mutated\. Put those permanent cards onto the battlefield\.$/i, () => lu([lot({ op: "exilerJusquaPermanents" })])],
  [/^For each creature attacking you or a planeswalker you control, create a token that's a copy of that creature and that's blocking that creature\. Exile those tokens at end of combat\.$/i, () => lu([lot({ op: "copiesQuiBloquent" })])],
  [/^any number of target (.+? you control) become (\d+)\/(\d+) artifact creatures\. Sacrifice them at the beginning of the next end step\.$/i, (m, lire) => {
    const r = lire(`Untap any number of target ${m[1]!}.`);
    return r.unknown.length === 0 && r.targets.length === 1 ? lu([lot({ op: "devenirCreaturesArtefacts", force: parseInt(m[2]!, 10), endurance: parseInt(m[3]!, 10) })], r.targets) : null;
  }],
  // Flickerform, puis sa capacité retardée (603.7), lue quand elle se déclenche.
  [/^Exile enchanted creature and all Auras attached to it\. At the beginning of the next end step, return that card to the battlefield under its owner's control\. If you do, return the other cards exiled this way to the battlefield under their owners' control attached to that creature\.$/i, () => lu([lot({ op: "exilerAvecSesAuras" })])],
  [/^return that card to the battlefield under its owner's control\. If you do, return the other cards exiled this way to the battlefield under their owners' control attached to that creature\.$/i, () => lu([lot({ op: "revenirAvecSesAuras" })])],
  // Sequence Engine : « it » est le jeton créé juste avant.
  [/^(Exile target creature card with mana value X from a graveyard\.) (Create an? .+? creature token)\. Put X \+1\/\+1 counters on it\.$/i, (m, lire) => {
    const exil = lire(m[1]!);
    const jeton = lire(`${m[2]!}.`);
    if (!complet(exil) || !complet(jeton) || jeton.effects.length !== 1 || jeton.targets.length > 0) return null;
    return lu([...exil.effects, ...jeton.effects, { type: "gainPrecedents", avant: [1], marqueurs: { kind: "+1/+1", n: "X" } } as Effect], exil.targets);
  }],
  // Le Contrat de Scriv : « your » est le contrôleur du jeton, « its controller » celui de la créature enchantée.
  [/^(?:it|that creature) gets \+(\d+)\/\+0 until end of turn if it's attacking one of your opponents\. Otherwise, its controller loses (\d+) life\.$/i, (m) => lu([lot({ op: "contrat", force: parseInt(m[1]!, 10), perte: parseInt(m[2]!, 10) })])],
  [/^you may pay (\{[^}]+\}) and sacrifice an Aura attached to ~\. When you sacrifice an Aura this way, for each other attacking creature you control, create a token that's a copy of that Aura attached to that creature\.$/i, (m, lire) => {
    const r = lire(`You may pay ${m[1]!} and sacrifice an Aura attached to ~. When you do, draw a card.`);
    const cout = r.effects.find((e) => e.type === "mayPayCost");
    return complet(r) && cout?.type === "mayPayCost" ? lu([lot({ op: "payerPuisCopierAura", cost: cout.cost })]) : null;
  }],
  [/^(create an? .+? creature token(?: with [a-z ]+)?\.) When you do, return up to one (target Aura or Equipment card from your graveyard) to the battlefield attached to that token\.$/i, (m, lire) => {
    const jeton = lire(m[1]!);
    const retour = lire(`Return up to one ${m[2]!} to the battlefield.`);
    const e = jeton.effects[0];
    return complet(jeton) && jeton.effects.length === 1 && e?.type === "token" && e.count === 1 && complet(retour) && retour.targets.length === 1
      ? lu([lot({ op: "jetonPuisRetourAttache", token: e.token, cible: retour.targets[0]! })])
      : null;
  }],
  // Shifting Shadow : la capacité est celle de la créature ; l'Aura nommée est celle qui la donne (201.5a).
  [new RegExp(`^destroy (?:this creature|~)\\. Reveal cards from the top of your library until you reveal a creature card\\. Put that card onto the battlefield and attach ${DONNEUR} to it, then put all other cards revealed this way on the bottom of your library in a random order\\.$`, "i"), (m) =>
    lu([lot({ op: "ombreChangeante", donneur: m[1] ?? "" })])],
  // Animal Friend : « other than Animal Friend » est l'Aura qui donne la capacité, pas toute Aura de ce nom (201.5a).
  [new RegExp(`^(create an? .+? creature token\\.) Put a (\\+1/\\+1) counter on that token for each Aura and Equipment attached to (?:this creature|~) other than ${DONNEUR}\\.$`, "i"), (m, lire) => {
    const jeton = lire(m[1]!);
    const e = jeton.effects[0];
    return complet(jeton) && jeton.effects.length === 1 && e?.type === "token" ? lu([lot({ op: "jetonSelonAttaches", token: e.token, kind: m[2]!, donneur: m[3] ?? "" })]) : null;
  }],
  [/^you may cast (?:it|~) from your graveyard as an Adventure until the end of your next turn\.$/i, () => lu([lot({ op: "aventureDepuisCimetiere" })])],
  [/^look at the top card of your library\. You may reveal it if it's a land card\. (Create an? .+? creature token) if you revealed it this way\. Then draw a card\.$/i, (m, lire) => {
    const jeton = lire(`${m[1]!}.`);
    const pioche = lire("Draw a card.");
    return complet(jeton) && complet(pioche) && jeton.targets.length === 0 ? lu([lot({ op: "regarderRevelerTerrain", siRevelee: jeton.effects }), ...pioche.effects]) : null;
  }],
  [/^each token that would be created under an opponent's control this turn is created under your control instead\.$/i, () => lu([lot({ op: "detournerLesJetons" })])],
];

/** Mots-clés au coût lu à part : mis de côté pour les motifs, puis relus. */
const LIGNES_MOTS_CLES = /^(?:Overload|Flashback|Cycling|Rebound|Cast (?:this spell|~) only)\b.*$/gim;

export function relirePreconsLot5a(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "");
  // Une restriction de lancer (« Cast this spell only … ») se relit telle qu'imprimée.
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
export function corpsPreconsLot5a(texte: string): SpellEffects | null {
  const res = relirePreconsLot5a(texte.charAt(0).toUpperCase() + texte.slice(1), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
