import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { sacrificeCost } from "../src/reducer-permanents.js";
import { V } from "../src/reducer-variables.js";
import { act, creature, inHand, mana, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";

/** « Spells and abilities your opponents control can't cause you to sacrifice permanents » (Tajuru Preserver) : issue #1150, partie du 2026-12-28. */
const CARTES = {
  "Tajuru Preserver": { typeLine: "Creature — Elf Shaman", oracleText: "Spells and abilities your opponents control can't cause you to sacrifice permanents.", power: "2", toughness: "1" },
  "Accursed Marauder": { typeLine: "Creature — Zombie Warrior", oracleText: "When this creature enters, each player sacrifices a nontoken creature of their choice.", power: "2", toughness: "1" },
  "Braids, Arisen Nightmare": { typeLine: "Legendary Creature — Nightmare", oracleText: "At the beginning of your end step, you may sacrifice an artifact, creature, enchantment, land, or planeswalker. If you do, each opponent may sacrifice a permanent of their choice that shares a card type with it. For each opponent who doesn't, that player loses 2 life and you draw a card.", power: "3", toughness: "3" },
  "Torment of Hailfire": { typeLine: "Sorcery", oracleText: "Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card." },
  "Desecration Demon": { typeLine: "Creature — Demon", oracleText: "Flying\nAt the beginning of each combat, any opponent may sacrifice a creature of their choice. If a player does, tap this creature and put a +1/+1 counter on it.", power: "6", toughness: "6" },
  "Vein Ripper": { typeLine: "Creature — Vampire Assassin", oracleText: "Flying\nWard—Sacrifice a creature.\nWhenever a creature dies, target opponent loses 2 life and you gain 2 life.", power: "6", toughness: "5" },
  "Archfiend of Depravity": { typeLine: "Creature — Demon", oracleText: "Flying\nAt the beginning of each opponent's end step, that player chooses up to two creatures they control, then sacrifices the rest.", power: "5", toughness: "4" },
  "Star Athlete": { typeLine: "Creature — Human Warrior", oracleText: "Menace\nWhenever this creature attacks, choose up to one target nonland permanent. Its controller may sacrifice it. If they don't, this creature deals 5 damage to that player.\nBlitz {3}{R} (If you cast this spell for its blitz cost, it gains haste and \"When this creature dies, draw a card.\" Sacrifice it at the beginning of the next end step.)", power: "3", toughness: "2" },
  "Mogis, God of Slaughter": { typeLine: "Legendary Enchantment Creature — God", oracleText: "Indestructible\nAs long as your devotion to black and red is less than seven, Mogis isn't a creature.\nAt the beginning of each opponent's upkeep, Mogis deals 2 damage to that player unless they sacrifice a creature of their choice.", power: "7", toughness: "5" },
  "Rishadan Brigand": { typeLine: "Creature — Human Pirate", oracleText: "Flying\nWhen this creature enters, each opponent sacrifices a permanent of their choice unless they pay {3}.\nThis creature can block only creatures with flying.", power: "3", toughness: "2" },
};
const carte = (nom: keyof typeof CARTES, extra: Partial<CardData> = {}) => fakeCard(nom, { ...CARTES[nom], ...extra });
const journal = (g: GameState) => g.log.map((l) => l.message).join("\n");
const surLeChamp = (g: GameState, id: string) => g.cards[id]!.zone === "battlefield";
/** p2 est protégé par Tajuru Preserver et contrôle une autre créature : il aurait un choix à faire. */
function protege(): { g: GameState; preserver: string; autre: string } {
  let g = toMain(newTestGame(2));
  let preserver: string, autre: string;
  [g, preserver] = put(g, "p2", carte("Tajuru Preserver"));
  [g, autre] = put(g, "p2", creature("Sage", 2, 3));
  return { g, preserver, autre };
}

describe("Sacrifice imposé par un adversaire à un joueur protégé (Tajuru Preserver, #1150)", () => {
  it("Accursed Marauder : rien à choisir ni à sacrifier, et le journal le dit ; l'adversaire sacrifie la sienne", () => {
    let { g, preserver, autre } = protege();
    let maraudeur: string;
    [g, maraudeur] = put(g, "p1", carte("Accursed Marauder"));
    g = resolveAll(g);
    expect(pending(g)).toBeUndefined();
    expect(surLeChamp(g, preserver) && surLeChamp(g, autre)).toBe(true);
    expect(g.cards[maraudeur]!.zone).toBe("graveyard");
    expect(journal(g)).toMatch(/ne sacrifie rien/);
    expect(journal(g)).not.toMatch(/sacrifie (?:Sage|Tajuru Preserver)/);
  });

  it("Sa propre capacité lui fait bien sacrifier", () => {
    let { g, preserver, autre } = protege();
    [g] = put(g, "p2", carte("Accursed Marauder"));
    g = resolveAll(g);
    g = act(g, "p2", { type: "chooseCards", cardId: pending(g)!, cardIds: [autre] });
    g = resolveAll(g);
    expect(surLeChamp(g, autre)).toBe(false);
    expect(surLeChamp(g, preserver)).toBe(true);
  });

  it("Braids : l'option de sacrifier n'est pas offerte, il perd 2 PV et l'adversaire pioche", () => {
    let { g, preserver, autre } = protege();
    let offrande: string;
    [g] = put(g, "p1", carte("Braids, Arisen Nightmare"));
    [g, offrande] = put(g, "p1", creature("Offrande", 1, 1));
    const main = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "end" });
    for (let i = 0; i < 20 && g.stack.length > 0; i++) {
      const decision = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
      if (decision) g = act(g, "p1", { type: "decideOptional", cardId: decision.instanceId, accept: true, choice: offrande });
      const choix = pending(g);
      if (choix) {
        expect(g.cards[choix]!.cardChoice!.playerId ?? "p1").toBe("p1");
        g = act(g, "p1", { type: "chooseCards", cardId: choix, cardIds: [offrande] });
      }
      g = resolveAll(g);
    }
    expect(surLeChamp(g, offrande)).toBe(false);
    expect(surLeChamp(g, preserver) && surLeChamp(g, autre)).toBe(true);
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });

  it("Torment of Hailfire : il peut défausser ou perdre 3 PV, pas sacrifier", () => {
    let { g, preserver, autre } = protege();
    let sort: string;
    [g, sort] = inHand(g, "p1", carte("Torment of Hailfire", { manaCost: "{X}{B}{B}" }));
    g = mana(g, "p1", "BBB");
    g = act(g, "p1", { type: "castSpell", cardId: sort, x: 1 });
    g = resolveAll(g);
    const options = g.cards[pending(g)!]!.cardChoice!.options;
    expect(options).not.toContain(preserver);
    expect(options).not.toContain(autre);
    expect(options).toEqual([sort, ...g.players.p2!.zones.hand]);
  });

  it("Desecration Demon : pas de question au joueur protégé", () => {
    let { g } = protege();
    let demon: string;
    [g, demon] = put(g, "p1", carte("Desecration Demon"));
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = resolveAll(g);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.stack).toHaveLength(0);
    expect(g.cards[demon]!.tapped).toBe(false);
  });

  it("Star Athlete : les blessures ont lieu sans proposer le sacrifice", () => {
    let { g, autre } = protege();
    let athlete: string;
    [g, athlete] = put(g, "p1", carte("Star Athlete"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: athlete, defender: "p2" }] });
    const capacite = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: capacite, targets: [{ kind: "card", id: autre }] });
    g = resolveAll(g);
    expect(g.replacementChoice).toBeUndefined();
    expect(surLeChamp(g, autre)).toBe(true);
    expect(g.players.p2!.life).toBe(35);
  });

  it("Mogis : « unless they sacrifice a creature » ne peut pas être payé, il subit 2 blessures", () => {
    let { g, preserver, autre } = protege();
    [g] = put(g, "p1", carte("Mogis, God of Slaughter"));
    g = advanceUntil(g, (s) => s.turn.activePlayerId === "p2" && s.stack.length > 0);
    g = resolveAll(g);
    const decision = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (decision) {
      expect(refuse(g, "p2", { type: "decideOptional", cardId: decision.instanceId, accept: true, choice: autre })).toMatch(/ne peuvent pas te faire sacrifier/);
      g = resolveAll(act(g, "p2", { type: "decideOptional", cardId: decision.instanceId, accept: false }));
    }
    expect(g.replacementChoice).toBeUndefined();
    expect(surLeChamp(g, preserver) && surLeChamp(g, autre)).toBe(true);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Vein Ripper : la parade « Ward—Sacrifice a creature » ne peut pas être payée", () => {
    let { g, autre } = protege();
    let ripper: string, trait: string;
    [g, ripper] = put(g, "p1", carte("Vein Ripper"));
    [g, trait] = inHand(g, "p2", fakeCard("Trait", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "" }));
    let amorce: string;
    [g, amorce] = inHand(g, "p1", fakeCard("Amorce", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "" }), 1);
    g = act(g, "p1", { type: "castSpell", cardId: amorce });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: trait, targets: [{ kind: "card", id: ripper }] });
    g = resolveAll(g);
    const parade = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
    expect(refuse(g, "p2", { type: "decideOptional", cardId: parade.instanceId, accept: true, choice: autre })).toMatch(/ne peuvent pas te faire sacrifier/);
    g = resolveAll(act(g, "p2", { type: "decideOptional", cardId: parade.instanceId, accept: false }));
    expect(surLeChamp(g, autre) && surLeChamp(g, ripper)).toBe(true);
  });

  it("Archfiend of Depravity : il garde toutes ses créatures", () => {
    let { g } = protege();
    [g] = put(g, "p2", creature("Troisième", 1, 1));
    [g] = put(g, "p1", carte("Archfiend of Depravity"));
    g = advanceUntil(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "end");
    g = resolveAll(g);
    expect(pending(g)).toBeUndefined();
    expect(g.stack).toHaveLength(0);
    expect(g.players.p2!.zones.battlefield).toHaveLength(3);
    expect(journal(g)).not.toMatch(/sacrifie (?:Sage|Troisième)/);
  });

  it("Un coût qu'il paie pendant la résolution d'un adversaire reste payable (Trésor sacrifié pour du mana)", () => {
    const { g: depart, autre } = protege();
    const g = structuredClone(depart);
    V.countersActor = "p1";
    try {
      sacrificeCost(g, g.cards[autre]!);
    } finally {
      V.countersActor = undefined;
    }
    expect(surLeChamp(g, autre)).toBe(false);
  });
});
