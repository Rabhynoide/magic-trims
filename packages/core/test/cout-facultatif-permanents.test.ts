import { describe, expect, it } from "vitest";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

const COUT = "As an additional cost to cast this spell, you may";
const inspector = () => fakeCard("Vitu-Ghazi Inspector", { typeLine: "Creature — Elf Detective", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", colors: ["G"], oracleText: `${COUT} collect evidence 6. (Exile cards with total mana value 6 or greater from your graveyard.)\nReach\nWhen this creature enters, if evidence was collected, put a +1/+1 counter on target creature and you gain 2 life.` });
const sentinels = () => fakeCard("Scaleguard Sentinels", { typeLine: "Creature — Human Soldier", manaCost: "{G}{G}", manaValue: 2, power: "2", toughness: "3", colors: ["G"], oracleText: `${COUT} reveal a Dragon card from your hand.\nThis creature enters with a +1/+1 counter on it if you revealed a Dragon card or controlled a Dragon as you cast this spell.` });
const redemptor = () => fakeCard("Redemptor Dreadnought", { typeLine: "Artifact Creature — Astartes Dreadnought", manaCost: "{5}", manaValue: 5, power: "4", toughness: "4", oracleText: `Fallen Warrior — ${COUT} exile a creature card from your graveyard.\nTrample\nPlasma Incinerator — Whenever this creature attacks, if a card is exiled with it, it gets +X/+X until end of turn, where X is the power of the exiled card.` });
const quantum = () => fakeCard("Quantum Reduction", { typeLine: "Enchantment — Aura", manaCost: "{1}{U}", manaValue: 2, colors: ["U"], oracleText: "Teamwork 2 (As an additional cost to cast this spell, you may tap any number of creatures you control with total power 2 or more.)\nYou may cast this spell as though it had flash if it's cast using teamwork.\nEnchant creature\nEnchanted creature gets -5/-0 and loses all abilities." });
const march = () => fakeCard("March of Otherworldly Light", { typeLine: "Instant", manaCost: "{X}{W}", manaValue: 1, colors: ["W"], oracleText: `${COUT} exile any number of white cards from your hand. This spell costs {2} less to cast for each card exiled this way.\nExile target artifact, creature, or enchantment with mana value X or less.` });
const widow = () => fakeCard("Widow's Bite", { typeLine: "Instant", manaCost: "{1}{B}", manaValue: 2, colors: ["B"], oracleText: "Teamwork 3 (As an additional cost to cast this spell, you may tap any number of creatures you control with total power 3 or more.)\nChoose one. If this spell was cast using teamwork, choose both instead.\n• Target creature gains deathtouch until end of turn.\n• Target creature gets -2/-2 until end of turn." });
const auntie = () => fakeCard("Sourbread Auntie", { typeLine: "Creature — Goblin Warrior", manaCost: "{2}{R}{R}", manaValue: 4, power: "4", toughness: "3", colors: ["R"], oracleText: "When this creature enters, you may blight 2. If you do, create two 1/1 black and red Goblin creature tokens. (You may put two -1/-1 counters on a creature you control.)" });
const gang = () => fakeCard("Evidence Examiner", { typeLine: "Creature — Merfolk Detective", manaCost: "{G}{U}", manaValue: 2, power: "2", toughness: "2", colors: ["G", "U"], oracleText: "At the beginning of combat on your turn, you may collect evidence 4. (Exile cards with total mana value 4 or greater from your graveyard.)\nWhenever you collect evidence, investigate. (Create a Clue token.)" });
const morcant = () => fakeCard("High Perfect Morcant", { typeLine: "Legendary Creature — Elf Noble", manaCost: "{2}{B}{G}", manaValue: 4, power: "4", toughness: "4", oracleText: "Whenever High Perfect Morcant or another Elf you control enters, each opponent blights 1." });
const prerogative = () => fakeCard("Dragonlord's Prerogative", { typeLine: "Instant", manaCost: "{4}{U}{U}", manaValue: 6, colors: ["U"], oracleText: `${COUT} reveal a Dragon card from your hand.\nIf you revealed a Dragon card or controlled a Dragon as you cast this spell, this spell can't be countered.\nDraw four cards.` });
const contre = () => fakeCard("Contresort", { typeLine: "Instant", manaCost: "{U}{U}", manaValue: 2, colors: ["U"], oracleText: "Counter target spell." });

const auCimetiere = (g: GameState, id: string) => act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
/** Passe la priorité et répond aux questions de résolution avec `reponse` (option choisie parmi celles proposées). */
function jusquAuBout(g: GameState, reponse: (ids: string[]) => string): GameState {
  for (let i = 0; i < 60; i++) {
    if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: reponse(g.replacementChoice.options.map((o) => o.id)) });
    else if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}
const jetons = (g: GameState, nom: RegExp) => Object.values(g.cards).filter((c) => c.isToken && c.zone === "battlefield" && nom.test(g.cardData[c.cardId]!.name + g.cardData[c.cardId]!.typeLine)).length;

describe("Coût supplémentaire facultatif des permanents", () => {
  it("Vitu-Ghazi Inspector : la capacité ne se déclenche que si des preuves ont été rassemblées", () => {
    for (const payer of [false, true]) {
      let g = toMain(newTestGame(2));
      let carte: string, a: string, b: string;
      [g, carte] = inHand(g, "p1", inspector(), 0);
      [g, a] = inHand(g, "p1", creature("Géant", 4, 4, { manaValue: 4 }), 1);
      [g, b] = inHand(g, "p1", creature("Ours", 2, 2, { manaValue: 2 }), 2);
      g = auCimetiere(auCimetiere(g, a), b);
      g = mana(g, "p1", "GG");
      if (payer) refuse(g, "p1", { type: "castSpell", cardId: carte, payOptional: true, extraCosts: [{ cards: [a] }] });
      const vie = g.players.p1!.life;
      g = act(g, "p1", { type: "castSpell", cardId: carte, ...(payer ? { payOptional: true, extraCosts: [{ cards: [a, b] }] } : {}) });
      for (let i = 0; i < 10 && g.cards[carte]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
      expect(g.stack.length).toBe(payer ? 1 : 0);
      if (payer) {
        g = resolveAll(g);
        expect(g.cards[a]!.zone).toBe("exile");
      }
      expect(g.cards[carte]!.counters["+1/+1"] ?? 0).toBe(payer ? 1 : 0);
      expect(g.players.p1!.life).toBe(vie + (payer ? 2 : 0));
    }
  });

  it("Scaleguard Sentinels : marqueur si un Dragon est révélé, ou contrôlé sans rien payer", () => {
    for (const cas of ["rien", "révélé", "contrôlé"]) {
      let g = toMain(newTestGame(2));
      let carte: string, dragon: string;
      const drake = creature("Dragonnet", 1, 1, { typeLine: "Creature — Dragon" });
      if (cas === "contrôlé") [g, dragon] = put(g, "p1", drake, 1);
      else [g, dragon] = inHand(g, "p1", drake, 1);
      [g, carte] = inHand(g, "p1", sentinels(), 0);
      g = mana(g, "p1", "GG");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: carte, ...(cas === "révélé" ? { payOptional: true, extraCosts: [{ cards: [dragon] }] } : {}) }));
      expect(g.cards[carte]!.zone).toBe("battlefield");
      expect(g.cards[carte]!.counters["+1/+1"] ?? 0, cas).toBe(cas === "rien" ? 0 : 1);
    }
  });

  it("Redemptor Dreadnought : la carte exilée pour le coût reste liée au permanent (607.2a)", () => {
    let g = toMain(newTestGame(2));
    let carte: string, geant: string;
    [g, carte] = inHand(g, "p1", redemptor(), 0);
    [g, geant] = inHand(g, "p1", creature("Géant", 3, 3), 1);
    g = auCimetiere(g, geant);
    g = mana(g, "p1", "CCCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: carte, payOptional: true, extraCosts: [{ cards: [geant] }] }));
    expect(g.cards[geant]).toMatchObject({ zone: "exile", exiledWith: carte });
  });

  it("Quantum Reduction : flash seulement avec la collaboration", () => {
    let g = toMain(newTestGame(2));
    let aura: string, ami: string, cible: string;
    [g, ami] = put(g, "p2", creature("Ami", 2, 2));
    [g, cible] = put(g, "p1", creature("Volant", 6, 6, { oracleText: "Flying", keywords: ["Flying"] }));
    [g, aura] = inHand(g, "p2", quantum(), 0);
    g = mana(g, "p2", "UU");
    // Un sort de p1 sur la pile : p2 reçoit la priorité pendant le tour d'un autre.
    let sort: string;
    [g, sort] = inHand(g, "p1", creature("Appât", 1, 1, { manaCost: "{0}" }), 1);
    g = act(act(g, "p1", { type: "castSpell", cardId: sort }), "p1", { type: "passPriority" });
    refuse(g, "p2", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: cible }] });
    g = resolveAll(act(g, "p2", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: cible }], payOptional: true, extraCosts: [{ cards: [ami] }] }));
    expect(g.cards[aura]!.attachedTo).toBe(cible);
    expect(g.cards[ami]!.tapped).toBe(true);
  });
});

describe("Coûts « any number », modes et mots-clés", () => {
  it("March of Otherworldly Light : {2} de moins par carte blanche exilée de la main", () => {
    let g = toMain(newTestGame(2));
    let sort: string, blanche: string, rouge: string, cible: string;
    [g, cible] = put(g, "p2", creature("Ours", 3, 3, { manaValue: 3 }));
    [g, sort] = inHand(g, "p1", march(), 0);
    [g, blanche] = inHand(g, "p1", creature("Blanche", 1, 1, { colors: ["W"] }), 1);
    [g, rouge] = inHand(g, "p1", creature("Rouge", 1, 1, { colors: ["R"] }), 2);
    g = mana(g, "p1", "WW");
    const lancer = (cards: string[]) => ({ type: "castSpell" as const, cardId: sort, x: 3, targets: [{ kind: "card" as const, id: cible }], extraCosts: [{ cards }] });
    refuse(g, "p1", lancer([]));
    refuse(g, "p1", lancer([rouge]));
    g = resolveAll(act(g, "p1", lancer([blanche])));
    expect(g.cards[blanche]!.zone).toBe("exile");
    expect(g.cards[cible]!.zone).toBe("exile");
  });

  it("Widow's Bite : un mode, ou les deux (obligatoires) avec la collaboration", () => {
    let g = toMain(newTestGame(2));
    let sort: string, ami: string, cible: string;
    [g, ami] = put(g, "p1", creature("Ami", 3, 3));
    [g, cible] = put(g, "p2", creature("Ours", 2, 2));
    [g, sort] = inHand(g, "p1", widow(), 0);
    g = mana(g, "p1", "BB");
    const cibles = [{ kind: "card" as const, id: ami }, { kind: "card" as const, id: cible }];
    refuse(g, "p1", { type: "castSpell", cardId: sort, modes: [0, 1], targets: cibles });
    refuse(g, "p1", { type: "castSpell", cardId: sort, modes: [1], targets: [cibles[1]!], payOptional: true, extraCosts: [{ cards: [ami] }] });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, modes: [0, 1], targets: cibles, payOptional: true, extraCosts: [{ cards: [ami] }] }));
    expect(g.cards[cible]!.zone).toBe("graveyard");
    expect(g.cards[ami]!.tapped).toBe(true);
  });

  it("Sourbread Auntie : « you may blight 2 » payé ou refusé à la résolution", () => {
    for (const payer of [false, true]) {
      let g = toMain(newTestGame(2));
      let carte: string, ami: string;
      [g, ami] = put(g, "p1", creature("Ami", 5, 5));
      [g, carte] = inHand(g, "p1", auntie(), 0);
      g = mana(g, "p1", "RRRR");
      g = act(g, "p1", { type: "castSpell", cardId: carte });
      g = jusquAuBout(g, (ids) => (ids.includes("yes") ? (payer ? "yes" : "no") : ids.includes(ami) ? ami : ids[0]!));
      expect(g.cards[ami]!.counters["-1/-1"] ?? 0).toBe(payer ? 2 : 0);
      expect(jetons(g, /Goblin/)).toBe(payer ? 2 : 0);
    }
  });

  it("Evidence Examiner : preuves jusqu'à la valeur demandée, puis enquête ; impossible sans assez de cartes (701.59b)", () => {
    for (const valeur of [3, 4]) {
      let g = toMain(newTestGame(2));
      let carte: string;
      [g] = put(g, "p1", gang(), 0);
      [g, carte] = inHand(g, "p1", creature("Géant", 1, 1, { manaValue: valeur }), 1);
      g = auCimetiere(g, carte);
      g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
      g = jusquAuBout(g, (ids) => ids[0]!);
      expect(g.cards[carte]!.zone).toBe(valeur === 4 ? "exile" : "graveyard");
      expect(jetons(g, /Clue/)).toBe(valeur === 4 ? 1 : 0);
    }
  });

  it("High Perfect Morcant : chaque adversaire choisit sa créature (701.68a), rien pour qui n'en a pas", () => {
    let g = toMain(newTestGame(3));
    let carte: string, a: string, b: string;
    [g, a] = put(g, "p2", creature("A", 4, 4));
    [g, b] = put(g, "p2", creature("B", 5, 5), 1);
    [g, carte] = inHand(g, "p1", morcant(), 0);
    g = mana(g, "p1", "BGGG");
    g = act(g, "p1", { type: "castSpell", cardId: carte });
    g = jusquAuBout(g, (ids) => (ids.includes(b) ? b : ids[0]!));
    expect(g.cards[a]!.counters["-1/-1"] ?? 0).toBe(0);
    expect(g.cards[b]!.counters["-1/-1"]).toBe(1);
    expect(g.cards[carte]!.counters["-1/-1"] ?? 0).toBe(0);
  });

  it("Dragonlord's Prerogative : ne peut pas être contrecarré si un Dragon a été révélé", () => {
    for (const payer of [false, true]) {
      let g = toMain(newTestGame(2));
      let sort: string, dragon: string, non: string;
      [g, sort] = inHand(g, "p1", prerogative(), 0);
      [g, dragon] = inHand(g, "p1", creature("Dragonnet", 1, 1, { typeLine: "Creature — Dragon" }), 1);
      [g, non] = inHand(g, "p2", contre(), 0);
      g = mana(mana(g, "p1", "UUUUUU"), "p2", "UU");
      const main = g.players.p1!.zones.hand.length;
      g = act(g, "p1", { type: "castSpell", cardId: sort, ...(payer ? { payOptional: true, extraCosts: [{ cards: [dragon] }] } : {}) });
      g = act(g, "p1", { type: "passPriority" });
      g = resolveAll(act(g, "p2", { type: "castSpell", cardId: non, targets: [{ kind: "card", id: sort }] }));
      expect(g.players.p1!.zones.hand.length).toBe(main - 1 + (payer ? 4 : 0));
    }
  });
});
