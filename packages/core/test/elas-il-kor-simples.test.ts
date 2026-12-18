import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import { creatureStats } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./elas-il-kor-simples-oracle.json" with { type: "json" };

// Deck « Elas il-Kor, Sadistic Pilgrim », cartes simples : Damn, Fell the Mighty, Dark Confidant, Decree of Pain, Deathbringer Liege, Starseer Mentor,
// Moira, Lurrus, Priest of Forgotten Gods, Defiler of Faith. Texte Oracle exact (`elas-il-kor-simples-oracle.json`).

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  const mc = c.manaCost ?? "";
  const manaValue = (mc.match(/\{[^}]+\}/g) ?? []).reduce((n, s) => n + (/^\{\d+\}$/.test(s) ? parseInt(s.slice(1, -1), 10) : 1), 0);
  const colors = [...new Set(mc.match(/[WUBRG]/g) ?? [])];
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: mc, manaValue, colors, ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}

const alive = (g: GameState, id: string) => g.cards[id]!.zone === "battlefield";
const life = (g: GameState, id: string) => g.players[id]!.life;
const creatureStatsOf = (g: GameState, id: string) => {
  const st = creatureStats(g, g.cards[id]!);
  return `${st.power}/${st.toughness}`;
};

describe("Elas il-Kor (cartes simples) : lecture", () => {
  it("les dix cartes passent en « full »", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });
});

describe("Détruire (variantes)", () => {
  it("Damn : la créature détruite ne peut pas être régénérée", () => {
    let g = toMain(newTestGame(2));
    let bear: string, damn: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    g.cards[bear]!.regenerationShield = true;
    [g, damn] = inHand(g, "p1", real("Damn"));
    g = resolveAll(act(mana(g, "p1", "BB"), "p1", { type: "castSpell", cardId: damn, targets: [{ kind: "card", id: bear }] }));
    expect(alive(g, bear)).toBe(false);
  });

  it("Damn : sans « can't be regenerated » la régénération sauve… ici elle ne sauve rien", () => {
    // Contrôle : une destruction ordinaire est bien remplacée par le bouclier de régénération.
    let g = toMain(newTestGame(2));
    let bear: string, kill: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    g.cards[bear]!.regenerationShield = true;
    [g, kill] = inHand(g, "p1", fakeCard("Doom Blade", { typeLine: "Instant", manaCost: "{1}{B}", manaValue: 2, colors: ["B"], oracleText: "Destroy target nonblack creature." }));
    g = resolveAll(act(mana(g, "p1", "CB"), "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: bear }] }));
    expect(alive(g, bear)).toBe(true);
  });

  it("Damn surchargé : toutes les créatures sont détruites, sans régénération", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, damn: string;
    [g, a] = put(g, "p2", creature("A", 2, 2));
    [g, b] = put(g, "p1", creature("B", 1, 1));
    g.cards[a]!.regenerationShield = true;
    [g, damn] = inHand(g, "p1", real("Damn"));
    g = act(mana(g, "p1", "CCWW"), "p1", { type: "castSpell", cardId: damn, alternative: true });
    g = resolveAll(g);
    expect(alive(g, a)).toBe(false);
    expect(alive(g, b)).toBe(false);
  });

  it("Fell the Mighty : détruit les créatures de force supérieure à celle de la cible", () => {
    let g = toMain(newTestGame(2));
    let small: string, mid: string, big: string, huge: string, fell: string;
    [g, small] = put(g, "p2", creature("Petit", 1, 1));
    [g, mid] = put(g, "p2", creature("Moyen", 2, 5));
    [g, big] = put(g, "p1", creature("Grand", 3, 3));
    [g, huge] = put(g, "p2", creature("Énorme", 6, 6));
    [g, fell] = inHand(g, "p1", real("Fell the Mighty"));
    g = resolveAll(act(mana(g, "p1", "CCCCW"), "p1", { type: "castSpell", cardId: fell, targets: [{ kind: "card", id: mid }] }));
    expect(alive(g, small)).toBe(true);
    expect(alive(g, mid)).toBe(true);
    expect(alive(g, big)).toBe(false);
    expect(alive(g, huge)).toBe(false);
  });
});


type Pick = (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined;
/** Résout la pile : ordre des déclencheurs, cibles choisies par `pick`, priorité passée ; s'arrête sur une question. */
function settle(g: GameState, pick?: Pick, max = 80): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

describe("Dark Confidant", () => {
  it("à l'entretien : révèle la carte du dessus, la met en main, perd autant de PV que sa valeur de mana", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Dark Confidant"));
    g = endTurn(g, "p1");
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...fakeCard("Gros sort", { typeLine: "Sorcery", manaCost: "{4}{R}", manaValue: 5, colors: ["R"] }), id: g.cards[top]!.cardId };
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    const before = life(g, "p1");
    g = settle(g);
    expect(g.cards[top]!.zone).toBe("hand");
    expect(life(g, "p1")).toBe(before - 5);
  });

  it("une carte sans coût de mana (terrain) ne coûte aucun PV", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Dark Confidant"));
    g = endTurn(g, "p1");
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...fakeCard("Plaine", { typeLine: "Basic Land — Plains", manaCost: "", manaValue: 0 }), id: g.cards[top]!.cardId };
    g = endTurn(g, "p2");
    const before = life(g, "p1");
    g = settle(g);
    expect(g.cards[top]!.zone).toBe("hand");
    expect(life(g, "p1")).toBe(before);
  });
});

describe("Deathbringer Liege", () => {
  const cast = (target: "tapped" | "untapped") => {
    let g = toMain(newTestGame(2));
    let tappedC: string, freshC: string, spell: string;
    [g] = put(g, "p1", real("Deathbringer Liege"));
    [g, tappedC] = put(g, "p2", creature("Engagée", 2, 2));
    [g, freshC] = put(g, "p2", creature("Dégagée", 2, 2));
    g.cards[tappedC]!.tapped = true;
    [g, spell] = inHand(g, "p1", fakeCard("Rituel noir", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "You gain 1 life." }));
    const victim = target === "tapped" ? tappedC : freshC;
    g = act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: spell });
    g = settle(g, () => [{ kind: "card", id: victim }]);
    const pending = g.stack.find((id) => g.cards[id]?.ability?.awaitingDecision);
    if (pending) g = act(g, "p1", { type: "decideOptional", cardId: pending, accept: true });
    g = settle(g);
    return { g, victim };
  };

  it("détruit la créature ciblée si elle est engagée", () => {
    const { g, victim } = cast("tapped");
    expect(alive(g, victim)).toBe(false);
  });

  it("ne détruit pas une créature dégagée (condition vérifiée à la résolution)", () => {
    const { g, victim } = cast("untapped");
    expect(alive(g, victim)).toBe(true);
  });
});

describe("Decree of Pain", () => {
  it("détruit toutes les créatures sans régénération et pioche une carte par créature détruite", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, decree: string;
    [g, a] = put(g, "p2", creature("A", 2, 2));
    [g, b] = put(g, "p1", creature("B", 1, 1));
    g.cards[a]!.regenerationShield = true;
    [g, decree] = inHand(g, "p1", real("Decree of Pain"));
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(mana(g, "p1", "CCCCCCBB"), "p1", { type: "castSpell", cardId: decree }));
    expect(alive(g, a)).toBe(false);
    expect(alive(g, b)).toBe(false);
    // −1 (le sort lancé) + 2 cartes piochées.
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
  });

  it("recyclage : donne -2/-2 à toutes les créatures jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let small: string, big: string, decree: string;
    [g, small] = put(g, "p2", creature("Petit", 2, 2));
    [g, big] = put(g, "p1", creature("Grand", 4, 4));
    [g, decree] = inHand(g, "p1", real("Decree of Pain"));
    g = act(mana(g, "p1", "CCCBB"), "p1", { type: "activateAbility", cardId: decree, index: 0 } as never);
    g = settle(g);
    expect(alive(g, small)).toBe(false);
    expect(alive(g, big)).toBe(true);
    expect(creatureStatsOf(g, big)).toBe("2/2");
  });
});

describe("Starseer Mentor", () => {
  const LIFE_SPELL = () => fakeCard("Soin", { typeLine: "Sorcery", manaCost: "{W}", manaValue: 1, colors: ["W"], oracleText: "You gain 2 life." });

  it("sans gain ni perte de PV ce tour, la capacité ne se déclenche pas", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Starseer Mentor"));
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g, () => [{ kind: "player", id: "p2" }]);
    expect(g.stack).toHaveLength(0);
    expect(life(g, "p2")).toBe(40);
  });

  it("après un gain de PV : l'adversaire ciblé perd 3 PV s'il ne sacrifie ni ne défausse (choix de lui seul)", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g] = put(g, "p1", real("Starseer Mentor"));
    [g, spell] = inHand(g, "p1", LIFE_SPELL(), 1);
    g = resolveAll(act(mana(g, "p1", "W"), "p1", { type: "castSpell", cardId: spell }));
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g, () => [{ kind: "player", id: "p2" }]);
    const waiting = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseCards", cardId: waiting, cardIds: [waiting] });
    g = settle(g);
    expect(life(g, "p2")).toBe(37);
    expect(life(g, "p3")).toBe(40);
  });

  it("après une perte de PV : l'adversaire ciblé peut défausser une carte à la place", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Starseer Mentor"));
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -3 });
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g, () => [{ kind: "player", id: "p3" }]);
    const waiting = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    expect(g.cards[waiting]!.cardChoice!.playerId).toBe("p3");
    const discard = g.players.p3!.zones.hand[0]!;
    g = act(g, "p3", { type: "chooseCards", cardId: waiting, cardIds: [discard] });
    g = settle(g);
    expect(g.cards[discard]!.zone).toBe("graveyard");
    expect(life(g, "p3")).toBe(40);
    expect(life(g, "p2")).toBe(40);
  });
});

describe("Moira, Urborg Haunt", () => {
  it("ramène une créature morte ce tour, pas celle qui est arrivée au cimetière d'ailleurs", () => {
    let g = toMain(newTestGame(2));
    let moira: string, died: string, discarded: string;
    [g, moira] = put(g, "p1", real("Moira, Urborg Haunt"));
    [g, died] = put(g, "p1", creature("Morte", 2, 2));
    [g, discarded] = inHand(g, "p1", creature("Défaussée", 2, 2));
    g = act(g, "p1", { type: "moveCard", cardId: died, to: "graveyard" });
    g = act(g, "p1", { type: "moveCard", cardId: discarded, to: "graveyard" });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: moira, defender: "p2" }] });
    g = advanceUntil(g, (s) => s.stack.length > 0);
    // La carte défaussée n'est pas une cible légale (elle n'est pas arrivée depuis le champ de bataille) : la seule cible possible est choisie.
    expect(g.log.some((l) => /cible : Morte/.test(l.message))).toBe(true);
    g = settle(g);
    expect(g.cards[died]!.zone).toBe("battlefield");
    expect(g.cards[discarded]!.zone).toBe("graveyard");
  });
});

describe("Lurrus of the Dream-Den", () => {
  it("une fois par tour, un sort de permanent de valeur de mana 2 ou moins depuis le cimetière", () => {
    let g = toMain(newTestGame(2));
    let two: string, two2: string, three: string, land: string;
    [g] = put(g, "p1", real("Lurrus of the Dream-Den"));
    [g, two] = inHand(g, "p1", creature("Deux", 2, 2, { manaCost: "{1}{G}", manaValue: 2 }));
    [g, two2] = inHand(g, "p1", creature("Deux bis", 2, 2, { manaCost: "{1}{G}", manaValue: 2 }), 1);
    [g, three] = inHand(g, "p1", creature("Trois", 3, 3, { manaCost: "{2}{G}", manaValue: 3 }), 2);
    [g, land] = inHand(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }), 3);
    for (const id of [two, two2, three, land]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
    // Trop cher : refusé.
    expect(refuse(mana(g, "p1", "CCC"), "p1", { type: "castSpell", cardId: three })).toMatch(/main ou/);
    g = resolveAll(act(mana(g, "p1", "CG"), "p1", { type: "castSpell", cardId: two }));
    expect(g.cards[two]!.zone).toBe("battlefield");
    // Une seule fois par tour.
    expect(refuse(mana(g, "p1", "CG"), "p1", { type: "castSpell", cardId: two2 })).toMatch(/main ou/);
    expect(g.cards[two2]!.zone).toBe("graveyard");
  });
});

describe("Priest of Forgotten Gods", () => {
  const setup = () => {
    let g = toMain(newTestGame(3));
    let priest: string, a: string, b: string, v2: string, v3: string;
    [g, priest] = put(g, "p1", real("Priest of Forgotten Gods"));
    [g, a] = put(g, "p1", creature("Offrande A", 1, 1), 1);
    [g, b] = put(g, "p1", creature("Offrande B", 1, 1), 2);
    [g, v2] = put(g, "p2", creature("Victime 2", 2, 2));
    [g, v3] = put(g, "p3", creature("Victime 3", 3, 3));
    return { g, priest, a, b, v2, v3 };
  };

  it("sacrifie deux autres créatures : les joueurs visés perdent 2 PV et sacrifient une créature ; vous ajoutez {B}{B} et piochez", () => {
    let { g, priest, a, b, v2, v3 } = setup();
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: priest, index: 0, sacrifice: a, sacrifices: [b], targets: [{ kind: "player", id: "p2" }, { kind: "player", id: "p3" }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(life(g, "p2")).toBe(38);
    expect(life(g, "p3")).toBe(38);
    expect(alive(g, v2)).toBe(false);
    expect(alive(g, v3)).toBe(false);
    expect(life(g, "p1")).toBe(40);
    expect(g.players.p1!.manaPool.B).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("zéro cible : le contrôleur ajoute quand même {B}{B} et pioche", () => {
    let { g, priest, a, b, v2 } = setup();
    g = act(g, "p1", { type: "activateAbility", cardId: priest, index: 0, sacrifice: a, sacrifices: [b], targets: [] });
    g = resolveAll(g);
    expect(alive(g, v2)).toBe(true);
    expect(g.players.p1!.manaPool.B).toBe(2);
  });

  it("peut se viser soi-même : perd 2 PV et sacrifie une créature", () => {
    let { g, priest, a, b } = setup();
    g = act(g, "p1", { type: "activateAbility", cardId: priest, index: 0, sacrifice: a, sacrifices: [b], targets: [{ kind: "player", id: "p1" }] });
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(38);
  });
});

describe("Defiler of Faith", () => {
  const WHITE = () => creature("Soldat blanc", 2, 2, { manaCost: "{1}{W}", manaValue: 2, colors: ["W"], typeLine: "Creature — Soldier" });

  it("paie 2 PV facultativement : le permanent blanc coûte {W} de moins (le générique reste à payer)", () => {
    let g = toMain(newTestGame(2));
    let sold: string;
    [g] = put(g, "p1", real("Defiler of Faith"));
    [g, sold] = inHand(g, "p1", WHITE());
    g = act(mana(g, "p1", "C"), "p1", { type: "castSpell", cardId: sold });
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(["yes", "no"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(38);
    expect(g.cards[sold]!.zone).toBe("battlefield");
  });

  it("refus : le sort coûte son prix entier, aucun PV payé", () => {
    let g = toMain(newTestGame(2));
    let sold: string;
    [g] = put(g, "p1", real("Defiler of Faith"));
    [g, sold] = inHand(g, "p1", WHITE());
    g = act(mana(g, "p1", "CW"), "p1", { type: "castSpell", cardId: sold });
    g = act(g, "p1", { type: "chooseReplacement", optionId: "no" });
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(40);
    expect(g.cards[sold]!.zone).toBe("battlefield");
  });

  it("réduit aussi un symbole Phyrexian {W/P} (118.7)", () => {
    let g = toMain(newTestGame(2));
    let sold: string;
    [g] = put(g, "p1", real("Defiler of Faith"));
    [g, sold] = inHand(g, "p1", creature("Soldat phyrexian", 2, 2, { manaCost: "{1}{W/P}", manaValue: 2, colors: ["W"], typeLine: "Creature — Phyrexian" }));
    g = act(mana(g, "p1", "C"), "p1", { type: "castSpell", cardId: sold });
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(38);
    expect(g.cards[sold]!.zone).toBe("battlefield");
  });

  it("ne réduit que le mana blanc : un sort à {2} blanc générique ne coûte rien de moins", () => {
    let g = toMain(newTestGame(2));
    let art: string;
    [g] = put(g, "p1", real("Defiler of Faith"));
    [g, art] = inHand(g, "p1", creature("Golem blanc", 2, 2, { manaCost: "{2}", manaValue: 2, colors: ["W"], typeLine: "Creature — Golem" }));
    g = act(mana(g, "p1", "CC"), "p1", { type: "castSpell", cardId: art });
    // Aucun {W} dans le coût : rien à réduire, aucune question.
    expect(g.replacementChoice).toBeUndefined();
    expect(life(g, "p1")).toBe(40);
  });

  it("ni un éphémère blanc ni un permanent non blanc ne proposent le coût", () => {
    let g = toMain(newTestGame(2));
    let spell: string, green: string;
    [g] = put(g, "p1", real("Defiler of Faith"));
    [g, spell] = inHand(g, "p1", fakeCard("Éclat", { typeLine: "Instant", manaCost: "{W}", manaValue: 1, colors: ["W"], oracleText: "You gain 1 life." }));
    [g, green] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{G}", manaValue: 1, colors: ["G"] }), 1);
    g = act(mana(g, "p1", "WG"), "p1", { type: "castSpell", cardId: spell });
    expect(g.replacementChoice).toBeUndefined();
    g = act(resolveAll(g), "p1", { type: "castSpell", cardId: green });
    expect(g.replacementChoice).toBeUndefined();
  });

  it("le bot (réponse recommandée) ne paie pas de PV", () => {
    let g = toMain(newTestGame(2));
    let sold: string;
    [g] = put(g, "p1", real("Defiler of Faith"));
    [g, sold] = inHand(g, "p1", WHITE());
    g = act(mana(g, "p1", "CW"), "p1", { type: "castSpell", cardId: sold });
    expect(g.replacementChoice?.recommended).toBe("no");
  });
});

describe("Recyclage : « When you cycle this card » n'est pas un effet du sort", () => {
  const SLICE = () => fakeCard("Tranche-monde", { typeLine: "Sorcery", manaCost: "{4}{R}{R}", manaValue: 6, colors: ["R"], oracleText: "Tranche-monde deals 4 damage to each creature.\nCycling {2} ({2}, Discard this card: Draw a card.)\nWhen you cycle this card, each creature gets -1/-1 until end of turn." });

  it("lancé normalement, le sort n'inflige que ses 4 blessures (le -1/-1 du recyclage n'est pas appliqué en plus)", () => {
    let g = toMain(newTestGame(2));
    let big: string, slice: string;
    [g, big] = put(g, "p2", creature("Géant", 5, 5));
    [g, slice] = inHand(g, "p1", SLICE());
    g = resolveAll(act(mana(g, "p1", "CCCCRR"), "p1", { type: "castSpell", cardId: slice }));
    expect(alive(g, big)).toBe(true);
    expect(g.cards[big]!.damage).toBe(4);
    expect(creatureStatsOf(g, big)).toBe("5/5");
  });

  it("recyclé, seul le déclencheur s'applique (-1/-1 à chaque créature)", () => {
    let g = toMain(newTestGame(2));
    let big: string, slice: string;
    [g, big] = put(g, "p2", creature("Géant", 5, 5));
    [g, slice] = inHand(g, "p1", SLICE());
    g = act(mana(g, "p1", "CC"), "p1", { type: "activateAbility", cardId: slice, index: 0 } as never);
    g = settle(g);
    expect(creatureStatsOf(g, big)).toBe("4/4");
    expect(g.cards[big]!.damage ?? 0).toBe(0);
  });
});
