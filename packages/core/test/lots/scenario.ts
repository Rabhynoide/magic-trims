/**
 * Scénario de fumée des tests de lot générés (`scripts/outils/tests-lot/generer.mts`, `lots-generes.test.ts`).
 *
 * Une partie à trois joueurs, la carte du lot dans la main d'Alice à sa première phase principale, avec de quoi viser
 * (deux créatures, un artefact et un enchantement chez chaque joueur ; deux créatures, un éphémère, un rituel et un terrain dans chaque cimetière) et du mana
 * de chaque couleur. Alice lance la carte (ou la joue comme terrain) avec le premier coup légal du moteur, les bots
 * répondent aux choix et la pile se résout ; puis elle active la première capacité légale de la carte, et les bots
 * jouent encore un tour de table (bot de test des benchmarks, qui lance et active au hasard).
 *
 * Ce que le test vérifie : aucune exception, aucune incohérence de l'état (`checkInvariants`), aucun effet de la carte
 * laissé « à la main », et les faits relevés (`lancee`, `activee`) identiques à ceux du fichier du lot : une carte qui
 * ne peut plus être lancée ou activée dans ce scénario est une régression. Le scénario est déterministe (graine fixe).
 */
import type { GameAction } from "../../src/actions.js";
import { chooseBotAction } from "../../src/bot.js";
import { parseSpellEffects } from "../../src/effects.js";
import { parsePermanentAbilities } from "../../src/triggers.js";
import { chooseTestAction } from "../../src/ia/bot-test.js";
import { legalActions } from "../../src/ia/coups.js";
import { cardSharing, editCard } from "../../src/etat-copie.js";
import { checkInvariants, deckBaseline } from "../../src/invariants.js";
import { evaluateOutcome } from "../../src/modes.js";
import { applyAction as applyGameAction } from "../../src/reducer.js";
import type { CardData, GameState, PlayerId } from "../../src/types.js";
import { fakeCard, newTestGame } from "../helpers.js";
import { applyAction, type GameAction as PrepAction } from "../preparation.js";

/** Faits relevés par le scénario, gardés dans le fichier du lot. */
export interface FaitsFumee {
  /** La carte a pu être lancée (ou jouée comme terrain) depuis la main. */
  lancee: boolean;
  /** Une capacité activée de la carte a pu être activée sur le champ de bataille. */
  activee: boolean;
}

export interface CarteDuLot {
  carte: CardData;
  /** Lecture du moteur, en JSON (une entrée par face). */
  lecture: unknown;
  fumee: FaitsFumee;
}

export interface FichierLot {
  /** Identifiant du lot (nom du fichier). */
  lot: string;
  /** Description libre (famille, issue, PR). */
  titre: string;
  /** `ENGINE_VERSION` à la génération (ou à la dernière mise à jour). */
  moteur: number;
  cartes: CarteDuLot[];
}

/** Lecture du moteur d'une carte, comme la photo du moteur (`scripts/photo-moteur/snap.mts`), passée par JSON. */
export function lectureDe(card: CardData): unknown {
  const faces = (card.faces ?? []).length > 1 ? card.faces!.map((f) => ({ name: f.name, typeLine: f.typeLine || card.typeLine, oracleText: f.oracleText })) : [card];
  const lue = faces.map((f) => (/\b(Instant|Sorcery)\b/.test(f.typeLine) ? parseSpellEffects(f.oracleText, f.name, { alternative: true }) : parsePermanentAbilities(f.oracleText, f.name, f.typeLine)));
  return JSON.parse(JSON.stringify(lue));
}

export interface ResultatFumee {
  faits: FaitsFumee;
  /** Incohérences de l'état et effets de la carte laissés à la main : doit rester vide. */
  erreurs: string[];
  /** Nombre d'actions jouées (pour le journal du générateur). */
  actions: number;
}

const COULEURS = ["W", "U", "B", "R", "G", "C"] as const;
/** Bornes de sécurité : actions pour résoudre une pile, actions du tour de table qui suit. */
const MAX_RESOLUTION = 300;
const MAX_TOUR_DE_TABLE = 600;

const CIBLES: CardData[] = [
  fakeCard("Ours de fumée", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", colors: ["G"] }),
  fakeCard("Géant de fumée", { typeLine: "Creature — Giant Warrior", manaCost: "{4}{R}", manaValue: 5, power: "5", toughness: "5", colors: ["R"] }),
  fakeCard("Relique de fumée", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2 }),
  fakeCard("Aura de fumée", { typeLine: "Enchantment", manaCost: "{1}{W}", manaValue: 2, colors: ["W"] }),
];
const CIMETIERE: CardData[] = [
  fakeCard("Spectre de fumée", { typeLine: "Creature — Spirit", manaCost: "{2}{B}", manaValue: 3, power: "3", toughness: "1", colors: ["B"] }),
  fakeCard("Éclair de fumée", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Éclair de fumée deals 1 damage to any target.", colors: ["R"] }),
  fakeCard("Loup de fumée", { typeLine: "Creature — Wolf", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", colors: ["G"] }),
  fakeCard("Vision de fumée", { typeLine: "Sorcery", manaCost: "{U}", manaValue: 1, oracleText: "Draw a card.", colors: ["U"] }),
  fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" }),
];

function prep(g: GameState, actorId: PlayerId, action: PrepAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(`Montage du scénario : ${r.error}`);
  return r.state;
}

/** Remplace la carte `n` de la main du joueur par `card` et rend son identifiant d'instance. */
function enMain(g: GameState, playerId: PlayerId, card: CardData, n: number): string {
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return id;
}

/** Le montage, le même pour toutes les cartes : fait une fois, puis copié (la carte du lot, en main, y est une carte quelconque). */
let monte: { g: GameState; id: string } | undefined;

function montage(card: CardData): { g: GameState; id: string } {
  monte ??= montageCommun();
  const g = structuredClone(monte.g);
  const cardId = g.cards[monte.id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return { g, id: monte.id };
}

function montageCommun(): { g: GameState; id: string } {
  let g = structuredClone(newTestGame(3));
  // Tous les joueurs sont pilotés par des bots.
  for (const p of Object.values(g.players)) p.autoMana = true;
  g = prep(g, "p1", { type: "nextStep", to: "main1" });
  // Les cartes du montage remplacent les premières cartes de chaque main (piochées en plus) ; la carte du lot prend la suivante chez Alice.
  for (const p of g.turnOrder) g = prep(g, p, { type: "draw", count: CIBLES.length + CIMETIERE.length + 1 });
  for (const p of g.turnOrder) {
    for (const [i, c] of CIBLES.entries()) enMain(g, p, c, i);
    for (const [i, c] of CIMETIERE.entries()) enMain(g, p, c, CIBLES.length + i);
  }
  const id = g.players.p1!.zones.hand[CIBLES.length + CIMETIERE.length]!;
  for (const p of g.turnOrder) {
    const main = g.players[p]!.zones.hand.slice(0, CIBLES.length + CIMETIERE.length);
    for (const [i, cid] of main.entries()) {
      g = prep(g, p, { type: "moveCard", cardId: cid, to: i < CIBLES.length ? "battlefield" : "graveyard", force: true });
      if (i < CIBLES.length && g.cards[cid]!.summoningSick) delete editCard(g, cid).summoningSick;
    }
  }
  for (const m of COULEURS) g = prep(g, "p1", { type: "adjustMana", mana: m, delta: 8 });
  return { g, id };
}

/** Lignes du journal qui laissent un effet de la carte à la main. */
function aLaMain(g: GameState, nom: string): string[] {
  return g.log.filter((e) => /à la main/i.test(e.message) && e.message.includes(nom)).map((e) => e.message.trim().slice(0, 200));
}

/** Fait jouer les bots jusqu'à ce que `fini` soit vrai (ou que plus personne ne puisse agir). Lève sur une exception du moteur. */
function jouer(g: GameState, choisir: (g: GameState, id: PlayerId) => GameAction | null, fini: (g: GameState) => boolean, max: number, suivi: { actions: number; erreurs: string[] }, baseline: ReturnType<typeof deckBaseline>): GameState {
  let refusAt = new Map<PlayerId, number>();
  for (let n = 0; n < max && !fini(g) && !evaluateOutcome(g).winners; n++) {
    let joue = false;
    for (const id of g.turnOrder) {
      if (refusAt.get(id) === g.version) continue;
      const action = choisir(g, id);
      if (!action) continue;
      const r = applyGameAction(g, { actorId: id, action });
      if (!r.ok) {
        refusAt.set(id, g.version);
        continue;
      }
      g = r.state;
      suivi.actions++;
      refusAt = new Map();
      joue = true;
      const v = checkInvariants(g, baseline);
      if (v.length) suivi.erreurs.push(...v.map((x) => `après ${action.type} par ${id} : ${x}`));
      break;
    }
    if (!joue || suivi.erreurs.length) break;
  }
  return g;
}

const calme = (g: GameState) =>
  g.stack.length === 0 && !g.pendingCast && !g.replacementChoice && !g.pendingMana && !g.nameTypeChoice && !g.commanderChoices?.length && !g.legendChoices?.length && !g.triggerOrder?.length;

/** Joue le scénario de fumée pour une carte. */
export function scenarioFumee(card: CardData): ResultatFumee {
  // Le scénario ne modifie jamais un état rendu (sauf par `editCard`) : inutile d'en dégeler toutes les cartes à chaque action.
  const { thaw } = cardSharing;
  cardSharing.thaw = false;
  try {
    return jouerScenario(card);
  } finally {
    cardSharing.thaw = thaw;
  }
}

function jouerScenario(card: CardData): ResultatFumee {
  const { g: depart, id } = montage(card);
  let g = depart;
  const baseline = deckBaseline(g);
  const suivi = { actions: 0, erreurs: [] as string[] };
  const faits: FaitsFumee = { lancee: false, activee: false };

  // 1. Lancer la carte (ou la jouer comme terrain) : premier coup légal du moteur qui la concerne.
  const lancer = legalActions(g, "p1").actions.find((a) => (a.type === "castSpell" || a.type === "playLand") && a.cardId === id);
  if (lancer) {
    const r = applyGameAction(g, { actorId: "p1", action: lancer });
    if (r.ok) {
      g = r.state;
      faits.lancee = true;
      suivi.actions++;
      g = jouer(g, chooseBotAction, calme, MAX_RESOLUTION, suivi, baseline);
    }
  }
  // Une carte de permanent qui n'a pas pu être lancée est posée sur le champ de bataille, pour ses capacités.
  if (!faits.lancee && !/\b(Instant|Sorcery)\b/.test(card.typeLine)) {
    g = prep(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g = jouer(g, chooseBotAction, calme, MAX_RESOLUTION, suivi, baseline);
  }

  // 2. Activer une capacité de la carte si elle est sur le champ de bataille.
  if (!suivi.erreurs.length && g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === "p1" && calme(g)) {
    // Dégagée et sans mal d'invocation : un permanent qui arrive engagé (Memorial to Unity) peut aussi s'activer.
    if (g.cards[id]!.summoningSick) delete editCard(g, id).summoningSick;
    if (g.cards[id]!.tapped) g = prep(g, "p1", { type: "setTapped", cardIds: [id], tapped: false });
    const activer = legalActions(g, "p1").actions.find((a) => a.type === "activateAbility" && a.cardId === id);
    if (activer) {
      const r = applyGameAction(g, { actorId: "p1", action: activer });
      if (r.ok) {
        g = r.state;
        faits.activee = true;
        suivi.actions++;
        g = jouer(g, chooseBotAction, calme, MAX_RESOLUTION, suivi, baseline);
      }
    }
  }

  // 3. Un tour de table joué par les bots de test (déclencheurs d'étape, d'attaque, de lancer…).
  if (!suivi.erreurs.length) {
    const fin = g.turn.number + g.turnOrder.length;
    g = jouer(g, chooseTestAction, (s) => s.turn.number >= fin, MAX_TOUR_DE_TABLE, suivi, baseline);
  }
  suivi.erreurs.push(...aLaMain(g, card.name));
  return { faits, erreurs: suivi.erreurs, actions: suivi.actions };
}
