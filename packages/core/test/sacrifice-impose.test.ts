import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, place, resolveAll, toMain } from "./mister-fantastic-helpers.js";

// Texte Oracle exact (Scryfall) des cartes lues par ce lot : sacrifice imposé, « unless you … », déclencheurs d'état, « sacrifice it at the beginning of the next end step ».
const CARDS: [string, string, string][] = [
  ["Tar Pit Warrior", "Creature — Cyclops Warrior", "When this creature becomes the target of a spell or ability, sacrifice it."],
  ["Merchant Ship", "Creature — Human", "This creature can't attack unless defending player controls an Island.\nWhenever this creature attacks and isn't blocked, you gain 2 life.\nWhen you control no Islands, sacrifice this creature."],
  ["Darigaaz's Caldera", "Land — Lair", "When this land enters, sacrifice it unless you return a non-Lair land you control to its owner's hand.\n{T}: Add {B}, {R}, or {G}."],
  ["Rogue Elephant", "Creature — Elephant", "When this creature enters, sacrifice it unless you sacrifice a Forest."],
  ["Barrow Ghoul", "Creature — Zombie", "At the beginning of your upkeep, sacrifice this creature unless you exile the top creature card of your graveyard."],
  ["Rotting Giant", "Creature — Zombie Giant", "Whenever this creature attacks or blocks, sacrifice it unless you exile a card from your graveyard."],
  ["Junk Golem", "Artifact Creature — Golem", "This creature enters with three +1/+1 counters on it.\nAt the beginning of your upkeep, sacrifice this creature unless you remove a +1/+1 counter from it.\n{1}, Discard a card: Put a +1/+1 counter on this creature."],
  ["Waterspout Djinn", "Creature — Djinn", "Flying\nAt the beginning of your upkeep, sacrifice this creature unless you return an untapped Island you control to its owner's hand."],
  ["Faerie Impostor", "Creature — Faerie Rogue", "Flying\nWhen this creature enters, sacrifice it unless you return another creature you control to its owner's hand."],
  ["Mardu Blazebringer", "Creature — Ogre Warrior", "When this creature attacks or blocks, sacrifice it at end of combat."],
  ["Stenchskipper", "Creature — Elemental", "Flying\nAt the beginning of the end step, if you control no Goblins, sacrifice this creature."],
  ["Spelltithe Enforcer", "Creature — Elephant Wizard", "Whenever an opponent casts a spell, that player sacrifices a permanent of their choice unless they pay {1}."],
  ["Aether Barrier", "Enchantment", "Whenever a player casts a creature spell, that player sacrifices a permanent of their choice unless they pay {1}."],
  ["Burning Sands", "Enchantment", "Whenever a creature dies, that creature's controller sacrifices a land of their choice."],
  ["Slave of Bolas", "Sorcery", "Gain control of target creature. Untap that creature. It gains haste until end of turn. Sacrifice it at the beginning of the next end step."],
  ["Krovikan Elementalist", "Creature — Human Wizard", "{2}{R}: Target creature gets +1/+0 until end of turn.\n{U}{U}: Target creature you control gains flying until end of turn. Sacrifice it at the beginning of the next end step."],
  ["Deathknell Kami", "Creature — Spirit", "Flying\n{2}: This creature gets +1/+1 until end of turn. Sacrifice it at the beginning of the next end step.\nSoulshift 1 (When this creature dies, you may return target Spirit card with mana value 1 or less from your graveyard to your hand.)"],
  ["Genesis Chamber", "Artifact", "Whenever a nontoken creature enters, if this artifact is untapped, that creature's controller creates a 1/1 colorless Myr artifact creature token."],
  ["Cataclysm", "Sorcery", "Each player chooses from among the permanents they control an artifact, a creature, an enchantment, and a land, then sacrifices the rest."],
  ["Cataclysmic Gearhulk", "Artifact Creature — Construct", "Vigilance\nWhen this creature enters, each player chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest."],
  ["Planetary Annihilation", "Sorcery", "Each player chooses six lands they control, then sacrifices the rest. Planetary Annihilation deals 6 damage to each creature."],
  ["Razia's Purification", "Sorcery", "Each player chooses three permanents they control, then sacrifices the rest."],
  ["Archfiend of Depravity", "Creature — Demon", "Flying\nAt the beginning of each opponent's end step, that player chooses up to two creatures they control, then sacrifices the rest."],
];

const mk = (name: string, typeLine: string, oracleText: string) => fakeCard(name, { typeLine, oracleText, manaCost: "", ...(/Creature/.test(typeLine) ? { power: "2", toughness: "2" } : {}) });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "" });
const forest = (name = "Forêt") => fakeCard(name, { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 });
const waiting = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);

describe("Sacrifice imposé : lecture", () => {
  for (const [name, typeLine, oracleText] of CARDS) {
    it(`${name} est lue en entier`, () => {
      expect(cardSupport(mk(name, typeLine, oracleText)).unknown).toEqual([]);
    });
  }
});

describe("Sacrifice imposé : exécution", () => {
  it("Cataclysm : chacun garde un artefact, une créature, un enchantement et un terrain, le reste est sacrifié", () => {
    let g = toMain(newTestGame(2));
    const ids: Record<string, string> = {};
    const put = (player: string, key: string, card: ReturnType<typeof bear>) => ([g, ids[key]] = place(g, card, "battlefield", player, 0));
    put("p1", "a1", fakeCard("Artefact A", { typeLine: "Artifact", manaCost: "" }));
    put("p1", "c1", bear("Créature A"));
    put("p1", "c2", bear("Créature B"));
    put("p1", "l1", forest("Forêt 1"));
    put("p1", "l2", forest("Forêt 2"));
    put("p2", "e1", fakeCard("Enchantement B", { typeLine: "Enchantment", manaCost: "" }));
    put("p2", "c3", bear("Créature C"));
    put("p2", "c4", bear("Créature D"));
    put("p2", "l3", forest("Forêt 3"));
    let spell: string;
    [g, spell] = place(g, mk("Cataclysm", "Sorcery", CARDS.find((c) => c[0] === "Cataclysm")![2]), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, free: true } as never);
    g = resolveAll(g);
    // Chaque joueur choisit pour lui-même : p1 garde ses premiers choix, p2 les siens.
    for (let i = 0; i < 8; i++) {
      const w = waiting(g);
      if (!w) break;
      const who = w.cardChoice!.playerId!;
      const options = w.cardChoice!.options;
      const want = who === "p1" ? [options.find((o) => o === ids.c1) ?? options.find((o) => o === ids.l1) ?? options[0]!] : [options.find((o) => o === ids.c4) ?? options[0]!];
      g = act(g, who, { type: "chooseCards", cardId: w.instanceId, cardIds: want });
      g = resolveAll(g);
    }
    expect(g.cards[ids.c1!]!.zone).toBe("battlefield");
    expect(g.cards[ids.c2!]!.zone).not.toBe("battlefield");
    expect(g.cards[ids.a1!]!.zone).toBe("battlefield");
    expect(g.cards[ids.l1!]!.zone).toBe("battlefield");
    expect(g.cards[ids.l2!]!.zone).not.toBe("battlefield");
    expect(g.cards[ids.c4!]!.zone).toBe("battlefield");
    expect(g.cards[ids.c3!]!.zone).not.toBe("battlefield");
    expect(g.cards[ids.e1!]!.zone).toBe("battlefield");
    expect(g.cards[ids.l3!]!.zone).toBe("battlefield");
  });

  it("Merchant Ship : déclencheur d'état, sacrifiée quand on ne contrôle plus d'Île", () => {
    let g = toMain(newTestGame(2));
    let ship: string, island: string;
    [g, island] = place(g, fakeCard("Île", { typeLine: "Basic Land — Island", manaCost: "", manaValue: 0 }), "battlefield", "p1", 0);
    [g, ship] = place(g, mk("Merchant Ship", "Creature — Human", CARDS.find((c) => c[0] === "Merchant Ship")![2]), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.cards[ship]!.zone).toBe("battlefield");
    g = act(g, "p1", { type: "moveCard", cardId: island, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[ship]!.zone).toBe("graveyard");
  });

  it("Burning Sands : le contrôleur de la créature morte sacrifie un terrain", () => {
    let g = toMain(newTestGame(2));
    let victim: string, land1: string;
    [g] = place(g, mk("Burning Sands", "Enchantment", CARDS.find((c) => c[0] === "Burning Sands")![2]), "battlefield", "p1", 0);
    [g, victim] = place(g, bear("Victime"), "battlefield", "p2", 0);
    [g, land1] = place(g, forest("Forêt 1"), "battlefield", "p2", 0);
    g = act(g, "p2", { type: "moveCard", cardId: victim, to: "graveyard", force: true });
    g = resolveAll(g);
    // Un seul terrain : sacrifié d'office.
    expect(g.cards[land1]!.zone).toBe("graveyard");
  });

  it("Slave of Bolas : la créature volée est sacrifiée au début de la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, spell: string;
    [g, theirs] = place(g, bear("Son ours"), "battlefield", "p2", 0);
    [g, spell] = place(g, mk("Slave of Bolas", "Sorcery", CARDS.find((c) => c[0] === "Slave of Bolas")![2]), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: theirs }], free: true } as never);
    g = resolveAll(g);
    expect(g.cards[theirs]!.controllerId).toBe("p1");
    g = endTurn(g, "p1");
    g = resolveAll(g);
    expect(g.cards[theirs]!.zone).toBe("graveyard");
  });

  it("Darigaaz's Caldera : on remet un autre terrain en main pour la garder, sinon elle est sacrifiée", () => {
    for (const pay of [true, false]) {
      let g = toMain(newTestGame(2));
      let other: string, caldera: string;
      [g, other] = place(g, forest("Forêt"), "battlefield", "p1", 0);
      [g, caldera] = place(g, mk("Darigaaz's Caldera", "Land — Lair", CARDS.find((c) => c[0] === "Darigaaz's Caldera")![2]), "hand", "p1", 0);
      g = act(g, "p1", { type: "playLand", cardId: caldera } as never);
      g = resolveAll(g);
      const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
      expect(trig).toBeTruthy();
      g = act(g, "p1", pay ? { type: "decideOptional", cardId: trig.instanceId, accept: true, choice: other } : { type: "decideOptional", cardId: trig.instanceId, accept: false });
      g = resolveAll(g);
      expect(g.cards[caldera]!.zone).toBe(pay ? "battlefield" : "graveyard");
      expect(g.cards[other]!.zone).toBe(pay ? "hand" : "battlefield");
    }
  });

  it("Junk Golem : retirer un marqueur +1/+1 évite le sacrifice", () => {
    let g = toMain(newTestGame(2));
    let golem: string;
    [g, golem] = place(g, mk("Junk Golem", "Artifact Creature — Golem", CARDS.find((c) => c[0] === "Junk Golem")![2]), "battlefield", "p1", 0);
    g.cards[golem]!.counters["+1/+1"] = 3;
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(trig).toBeTruthy();
    g = act(g, "p1", { type: "decideOptional", cardId: trig!.instanceId, accept: true });
    g = resolveAll(g);
    expect(g.cards[golem]!.zone).toBe("battlefield");
    expect(g.cards[golem]!.counters["+1/+1"]).toBe(2);
  });

  it("Genesis Chamber : le contrôleur de la créature arrivée crée le jeton", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, mk("Genesis Chamber", "Artifact", CARDS.find((c) => c[0] === "Genesis Chamber")![2]), "battlefield", "p1", 0);
    const before = g.players.p2!.zones.battlefield.length;
    [g] = place(g, bear("Ours adverse"), "battlefield", "p2", 0);
    g = resolveAll(g);
    // L'ours + le jeton Myr, chez p2.
    expect(g.players.p2!.zones.battlefield.length).toBe(before + 2);
    expect(g.players.p1!.zones.battlefield.length).toBe(1);
  });
});
