import { describe, expect, it } from "vitest";
import { replayGame, type SimDeck } from "../src/simulation.js";
import { applyAction, canSee } from "../src/reducer.js";
import { chooseBotAction } from "../src/bot.js";
import { evaluateOutcome } from "../src/modes.js";
import { chooseLevelAction } from "../src/ia/niveaux.js";
import { botStateFor, HIDDEN_CARD_ID, restoreBotAction } from "../src/ia/etat-du-bot.js";
import type { ResolvedDeck } from "../src/deck/resolve.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard } from "./helpers.js";
import kotori from "./kotori-oracle.json" with { type: "json" };
import elven from "./elven-oracle.json" with { type: "json" };
import ashling from "./ashling-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };
const LANDS: [string, string][] = [["Plains", "W"], ["Island", "U"], ["Swamp", "B"], ["Mountain", "R"], ["Forest", "G"]];

/** Même deck de 100 cartes que `simulation.test.ts` : les cartes réelles du fichier, complétées par des terrains de base. */
function deckOf(name: string, cards: OracleCard[]): SimDeck {
  const [first, ...rest] = cards;
  const card = (c: OracleCard): CardData =>
    fakeCard(c.name, {
      typeLine: c.typeLine,
      oracleText: c.oracleText ?? "",
      manaCost: c.manaCost ?? "",
      ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
      ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    });
  const spells = rest.filter((c) => !/Land/.test(c.typeLine)).slice(0, 60);
  const lands = 99 - spells.length;
  return {
    name,
    deck: {
      commanders: [card(first!)],
      cards: [
        ...spells.map((c) => ({ card: card(c), quantity: 1 })),
        ...LANDS.map(([n, c], i) => ({
          card: fakeCard(`${n} ${name}`, { typeLine: `Basic Land — ${n}`, oracleText: `({T}: Add {${c}}.)`, manaCost: "", manaValue: 0 }),
          quantity: Math.floor(lands / 5) + (i < lands % 5 ? 1 : 0),
        })),
      ] satisfies ResolvedDeck["cards"],
    },
  };
}

const DECKS = [deckOf("Kotori", kotori as OracleCard[]), deckOf("Elven", elven as OracleCard[]), deckOf("Ashling", ashling as OracleCard[])];
const IDS = ["p1", "p2", "p3"];

/**
 * Une partie où chaque bot ne choisit que sur son état « vu par le bot », comme le pilote d'une table en ligne ;
 * le coup est appliqué à la vraie partie. `check` est appelé à chaque décision.
 */
function playThroughBotStates(seed: number, maxActions: number, choose: (s: GameState, id: string) => ReturnType<typeof chooseBotAction>, check?: (real: GameState, id: string, s: GameState) => void) {
  let g = replayGame(DECKS, seed, []);
  let played = 0;
  let refused = 0;
  let n = 0;
  while (played < maxActions && !evaluateOutcome(g).winners) {
    let moved = false;
    for (const id of IDS) {
      const { state, aliases } = botStateFor(g, id, ++n * 7919);
      check?.(g, id, state);
      const choice = choose(state, id);
      if (!choice) continue;
      const r = applyAction(g, { actorId: id, action: restoreBotAction(choice, aliases) });
      if (!r.ok) {
        // Refus « X doit d'abord choisir… » : le bot sur l'état complet est refusé de la même façon (il attend un autre joueur).
        const fullChoice = chooseBotAction(g, id);
        if (fullChoice && applyAction(g, { actorId: id, action: fullChoice }).ok) refused++;
        continue;
      }
      g = r.state;
      played++;
      moved = true;
      break;
    }
    if (!moved) break;
  }
  return { g, played, refused };
}

describe("état de la partie vu par un bot (bots pilotés par l'appli d'un joueur)", () => {
  it("ne contient ni les cartes cachées des autres, ni l'ordre des bibliothèques, ni la graine", { timeout: 120_000 }, () => {
    let checks = 0;
    playThroughBotStates(5, 150, chooseBotAction, (real, id, s) => {
      checks++;
      expect(s.rngState).not.toBe(real.rngState);
      const json = JSON.stringify(s);
      for (const card of Object.values(real.cards)) {
        const seen = canSee(real, card, id);
        if (card.zone === "library" && !seen) {
          // Bibliothèques (la sienne comprise) : ni l'identifiant de l'instance, ni la carte.
          expect(json.includes(`"${card.instanceId}"`)).toBe(false);
        }
        if (!seen && card.zone === "hand") {
          expect(s.cards[card.instanceId]?.cardId).toBe(HIDDEN_CARD_ID);
        }
        if (seen && card.zone === "hand") expect(s.cards[card.instanceId]?.cardId).toBe(card.cardId);
      }
      // Données de cartes : seulement celles d'une carte qu'il voit (ou mentionnée hors des cartes cachées).
      const visibleData = new Set(Object.values(real.cards).filter((c) => canSee(real, c, id)).map((c) => c.cardId));
      for (const dataId of Object.keys(s.cardData)) {
        if (dataId === HIDDEN_CARD_ID) continue;
        const hiddenOnly = Object.values(real.cards).some((c) => c.cardId === dataId) && !visibleData.has(dataId);
        expect(hiddenOnly, `données de ${s.cardData[dataId]!.name}`).toBe(false);
      }
      // Même nombre de cartes dans chaque zone.
      for (const p of IDS) {
        for (const z of ["hand", "library", "graveyard", "battlefield"] as const) {
          expect(s.players[p]!.zones[z].length).toBe(real.players[p]!.zones[z].length);
        }
      }
    });
    expect(checks).toBeGreaterThan(100);
  });

  it("deux envois de suite ne donnent pas les mêmes identifiants aux cartes des bibliothèques", () => {
    const g = replayGame(DECKS, 3, []);
    const a = botStateFor(g, "p1", 1).state.players.p2!.zones.library;
    const b = botStateFor(g, "p1", 2).state.players.p2!.zones.library;
    expect(a.length).toBe(b.length);
    expect(a.filter((id, i) => b[i] === id)).toEqual([]);
  });

  it("le bot simple joue des parties entières sur ce seul état, sans coup refusé là où l'état complet passe", { timeout: 240_000 }, () => {
    for (const seed of [1, 2]) {
      const { g, played, refused } = playThroughBotStates(seed, 800, chooseBotAction);
      expect(played).toBeGreaterThan(200);
      expect(refused).toBe(0);
      expect(g.turn.number).toBeGreaterThan(5);
    }
  });

  it("le bot « moyen » choisit aussi sur cet état (cartes cachées tirées comme des cartes sans texte)", { timeout: 240_000 }, () => {
    const { played, refused } = playThroughBotStates(4, 200, (s, id) => (id === "p1" ? chooseLevelAction(s, id, "moyen") : chooseBotAction(s, id)));
    expect(played).toBeGreaterThan(100);
    expect(refused).toBe(0);
  });

  it("restoreBotAction rend les vrais identifiants", () => {
    expect(restoreBotAction({ type: "bottomMulligan", cardIds: ["cx", "cy"] }, { cx: "c1" })).toEqual({ type: "bottomMulligan", cardIds: ["c1", "cy"] });
  });
});
