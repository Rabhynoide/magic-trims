import { describe, expect, it } from "vitest";
import { playBotGame, replayGame, type SimDeck } from "../src/simulation.js";
import type { ResolvedDeck } from "../src/deck/resolve.js";
import type { GameAction } from "../src/actions.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, refusalWithoutCopy, tryAction } from "../src/reducer.js";
import { cloneState, freezeState } from "../src/etat-copie.js";
import { abilitiesWithLayers } from "../src/triggers.js";
import { playableIds } from "../src/playable.js";
import { viewFor, stateFromView, type CardView, type GameView, type VisibleCardView } from "../src/view.js";
import { fakeCard } from "./helpers.js";
import kotori from "./kotori-oracle.json" with { type: "json" };
import elven from "./elven-oracle.json" with { type: "json" };
import ashling from "./ashling-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

const LANDS: [string, string][] = [["Plains", "W"], ["Island", "U"], ["Swamp", "B"], ["Mountain", "R"], ["Forest", "G"]];

/** Un deck de 100 cartes : les cartes réelles du fichier (jusqu'à 60 sorts), complétées par des terrains de base. */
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

/** Les coups qu'un joueur pourrait tenter : lancer ou jouer chaque carte de sa main et son commandant, activer chaque capacité. */
function candidates(g: GameState, playerId: string): GameAction[] {
  const me = g.players[playerId]!;
  const out: GameAction[] = [];
  for (const id of [...me.zones.hand, ...me.zones.command]) {
    const data = g.cardData[g.cards[id]!.cardId]!;
    out.push(/\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine) ? { type: "playLand", cardId: id } : { type: "castSpell", cardId: id });
  }
  for (const id of me.zones.battlefield) {
    const card = g.cards[id]!;
    abilitiesWithLayers(g.cardData[card.cardId]!, card.faceIndex, undefined).activated.forEach((_, index) => out.push({ type: "activateAbility", cardId: id, index }));
  }
  return out;
}

/** L'ancien calcul des cartes jouables (avant l'essai sans copie) : chaque coup joué sur une copie complète de la partie. */
const CHOICE_PENDING = /^(Choisis |Cible invalide|Valeur de X|Il faut (sacrifier|engager)|Modes?\b|Escalade)/;
function playableByCopy(view: GameView): string[] {
  const ids = new Set<string>();
  const me = view.players[view.viewerId];
  if (!me || me.hasConceded || view.outcome.winners || !view.settings.enforceRules) return [];
  const state = stateFromView(view);
  const acceptable = (action: GameAction) => {
    const r = applyAction(state, { actorId: view.viewerId, action });
    return r.ok || CHOICE_PENDING.test(r.error);
  };
  const mine = (c: CardView): c is VisibleCardView => !c.hidden && Boolean(c.instanceId);
  for (const card of [...me.zones.hand, ...(me.zones.command ?? []), ...me.zones.battlefield].filter(mine)) {
    const id = card.instanceId!;
    const data = view.cardData[card.cardId];
    if (card.zone === "battlefield") {
      if (card.controllerId !== view.viewerId || card.faceDown || !data) continue;
      abilitiesWithLayers(data, card.faceIndex ?? 0, card.layered).activated.forEach((ability, index) => {
        if (ids.has(id)) return;
        if (ability.effects.effects.length > 0 && ability.effects.effects.every((e) => e.type.startsWith("mana"))) return;
        if (acceptable({ type: "activateAbility", cardId: id, index })) ids.add(id);
      });
    } else {
      const isLand = data && /\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine);
      if (acceptable(isLand ? { type: "playLand", cardId: id } : { type: "castSpell", cardId: id })) ids.add(id);
    }
  }
  return [...ids].sort();
}

describe("essai d'une action sans copier la partie", () => {
  it("un refus vu sans copie est toujours celui de l'essai complet, et le bot joue la même partie", { timeout: 240_000 }, () => {
    const decks = [DECKS[0]!, DECKS[1]!, DECKS[2]!];
    const game = playBotGame({ decks, seed: 5, maxActions: 400 });
    let g = replayGame(decks, 5, []);
    let refusals = 0;
    for (const step of game.replay) {
      const frozen = cloneState(g);
      expect(freezeState(frozen)).toBe(true);
      for (const id of g.turnOrder) {
        for (const action of candidates(g, id)) {
          const envelope = { actorId: id, action };
          const quick = refusalWithoutCopy(frozen, envelope);
          const full = applyAction(g, envelope);
          if (quick === null) continue;
          refusals++;
          // Même refus ; seul le détail du mana manquant peut différer (le refus anticipé ne cherche pas quelle couleur manque).
          expect(full.ok).toBe(false);
          if (!full.ok && quick !== full.error) {
            expect(quick).toMatch(/^Pas assez de mana pour /);
            expect(full.error).toMatch(/^Pas assez de mana pour /);
          }
          // L'essai complet passe par le même chemin : il refuse aussi.
          expect(tryAction(frozen, envelope).ok).toBe(false);
        }
      }
      const r = applyAction(g, step);
      expect(r.ok).toBe(true);
      if (r.ok) g = r.state;
    }
    expect(refusals).toBeGreaterThan(100);
    // La partie est la même que celle jouée par le bot (qui essaie ses coups sur l'état gelé).
    expect(g.version).toBe(game.state.version);
    expect(JSON.stringify(g.players)).toBe(JSON.stringify(game.state.players));
  });

  it("les cartes jouables sont celles que donnait un essai complet sur une copie", { timeout: 240_000 }, () => {
    const decks = [DECKS[1]!, DECKS[2]!];
    const game = playBotGame({ decks, seed: 9, maxActions: 250 });
    let g = replayGame(decks, 9, []);
    let lit = 0;
    for (const step of game.replay) {
      for (const id of g.turnOrder) {
        const now = [...playableIds(viewFor(g, id))].sort();
        expect(now).toEqual(playableByCopy(viewFor(g, id)));
        lit += now.length;
      }
      const r = applyAction(g, step);
      if (r.ok) g = r.state;
    }
    expect(lit).toBeGreaterThan(20);
  });

  it("l'état gelé ne peut plus être modifié en place, et une action s'y joue normalement", () => {
    const decks = [DECKS[0]!, DECKS[1]!];
    const first = playBotGame({ decks, seed: 3, maxActions: 1 }).replay[0]!;
    const g = replayGame(decks, 3, []);
    expect(freezeState(g)).toBe(true);
    expect(() => {
      g.players[g.turnOrder[0]!]!.life = 1;
    }).toThrow(TypeError);
    const r = applyAction(g, first);
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.isFrozen(r.state)).toBe(false);
  });
});
