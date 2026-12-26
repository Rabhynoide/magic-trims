import { describe, expect, it } from "vitest";
import { checkInvariants, deckBaseline } from "../src/invariants.js";
import { playBotGame } from "../src/simulation.js";
import { fakeDeck, newTestGame } from "./helpers.js";

describe("invariants de l'état (benchmark de bots)", () => {
  it("une partie neuve est cohérente", () => {
    const g = newTestGame(3, 5);
    expect(checkInvariants(g, deckBaseline(g))).toEqual([]);
  });

  it("repère une carte dans deux zones, un fantôme, une carte hors zone et un marqueur négatif", () => {
    const g = structuredClone(newTestGame(2, 5));
    const p = g.players.p1!;
    const inHand = p.zones.hand[0]!;
    p.zones.graveyard.push(inHand);
    p.zones.graveyard.push("fantome");
    const lost = p.zones.library.pop()!;
    g.cards[p.zones.hand[1]!]!.counters = { "+1/+1": -2 };
    const messages = checkInvariants(g).join("\n");
    expect(messages).toContain("Carte dans plusieurs zones");
    expect(messages).toContain("Carte fantôme");
    expect(messages).toContain("Carte hors de toute zone");
    expect(messages).toContain("Marqueur invalide");
    expect(lost).toBeTruthy();
  });

  it("une Salle jouée (identifiant salle:<id>:<portes>) reste comptée pour sa carte du deck (#668)", () => {
    const g = structuredClone(newTestGame(2, 5));
    const base = deckBaseline(g);
    const card = g.cards[g.players.p1!.zones.hand[0]!]!;
    card.cardId = `salle:${card.cardId}:10`;
    expect(checkInvariants(g, base)).toEqual([]);
  });

  it("repère une carte du deck qui disparaît", () => {
    const g = structuredClone(newTestGame(2, 5));
    const base = deckBaseline(g);
    const id = g.players.p1!.zones.library.pop()!;
    delete g.cards[id];
    expect(checkInvariants(g, base).join("\n")).toContain("Cartes perdues ou créées");
  });

  it("une copie (Clone) n'est pas une carte perdue", () => {
    const g = structuredClone(newTestGame(2, 5));
    const base = deckBaseline(g);
    const id = g.players.p1!.zones.hand[0]!;
    const other = g.players.p2!.zones.hand[0]!;
    // La carte arrive en copie d'une autre : son cardId change, sa vraie carte reste dans copyBaseId.
    g.cards[id]!.copyBaseId = g.cards[id]!.cardId;
    g.cards[id]!.cardId = g.cards[other]!.cardId;
    expect(checkInvariants(g, base)).toEqual([]);
  });

  it("un attachement mis hors phase reste attaché sans violation", () => {
    const g = structuredClone(newTestGame(2, 5));
    const [host, aura] = [g.players.p1!.zones.hand[0]!, g.players.p1!.zones.hand[1]!];
    g.cards[aura]!.attachedTo = host;
    g.cards[aura]!.zone = "phasedOut";
    g.players.p1!.zones.hand = g.players.p1!.zones.hand.filter((id) => id !== aura);
    g.players.p1!.zones.phasedOut.push(aura);
    expect(checkInvariants(g).filter((m) => m.startsWith("Attachement"))).toEqual([]);
  });

  it("playBotGame vérifie les invariants et relève les statistiques", () => {
    const decks = [{ name: "A", deck: fakeDeck("A") }, { name: "B", deck: fakeDeck("B") }];
    const { result } = playBotGame({ decks, seed: 3, maxActions: 150, checkInvariants: true, collectStats: true });
    expect(result.end).not.toBe("incoherence");
    expect(result.stats).toBeDefined();
    expect(result.stats!.seen.length).toBeGreaterThan(0);
    expect(playBotGame({ decks, seed: 3, maxActions: 20 }).result.stats).toBeUndefined();
  });
});
