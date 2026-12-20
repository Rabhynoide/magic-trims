import { describe, expect, it } from "vitest";
import { applyAction } from "./preparation.js";
import type { GameAction } from "./preparation.js";
import { createGame } from "../src/setup.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, fakeDeck, newTestGame, keepAllHands } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

/** Met une créature sur le champ de bataille du joueur, déjà prête à attaquer. */
function creature(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const bear = (name = "Bear", extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });

function toAttackers(g: GameState, playerId = "p1"): GameState {
  return act(g, playerId, { type: "nextStep", to: "declareAttackers" });
}

describe("Combat", () => {
  it("une créature non bloquée blesse le joueur attaqué", () => {
    let g = newTestGame(3);
    let a: string;
    [g, a] = creature(g, "p1", bear());
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    expect(g.cards[a]!.tapped).toBe(true);
    // Bruno n'a pas de créature : rien à déclarer, on va directement aux blessures.
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.players.p2!.life).toBe(38);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.combat).toBeNull();
  });

  it("une créature sur chaque adversaire : seul le joueur attaqué bloque", () => {
    let g = newTestGame(4);
    let a2: string, a3: string, a4: string, b2: string, b3: string;
    [g, a2] = creature(g, "p1", bear("Vers Bruno"));
    [g, a3] = creature(g, "p1", bear("Vers p3"));
    [g, a4] = creature(g, "p1", bear("Vers p4"));
    [g, b2] = creature(g, "p2", bear("Garde de Bruno"));
    [g, b3] = creature(g, "p3", bear("Garde de p3"));
    g = toAttackers(g);
    g = act(g, "p1", {
      type: "declareAttackers",
      attackers: [
        { cardId: a2, defender: "p2" },
        { cardId: a3, defender: "p3" },
        { cardId: a4, defender: "p4" },
      ],
    });
    expect(g.combat!.attackers).toEqual({ [a2]: "p2", [a3]: "p3", [a4]: "p4" });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("declareBlockers");
    // Bruno ne peut pas bloquer la créature qui attaque p3.
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b2, attackerId: a3 }] })).toMatch(/n'attaque pas ton camp/);
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b2, attackerId: a2 }] });
    g = act(g, "p3", { type: "declareBlockers", blocks: [{ cardId: b3, attackerId: a3 }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.players.p2!.life).toBe(40);
    expect(g.players.p3!.life).toBe(40);
    expect(g.players.p4!.life).toBe(38);
  });

  it("attend les bloqueurs, et une créature bloquée meurt", () => {
    let g = newTestGame(3);
    let a: string, b: string;
    [g, a] = creature(g, "p1", bear("Attaquant"));
    [g, b] = creature(g, "p2", bear("Défenseur", { power: "3", toughness: "3" }));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    // Arrêt à l'étape des bloqueurs.
    expect(g.turn.step).toBe("declareBlockers");
    expect(g.log.at(-1)!.message).toMatch(/En attente des bloqueurs de Bruno/);
    expect(refuse(g, "p1", { type: "nextStep" })).toMatch(/En attente des bloqueurs/);
    expect(refuse(g, "p3", { type: "declareBlockers", blocks: [] })).toMatch(/pas de bloqueurs/);
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.players.p1!.zones.graveyard).toContain(a);
    expect(g.cards[b]!.damage).toBe(2);
    expect(g.players.p2!.life).toBe(40);
    // Les blessures disparaissent au nettoyage.
    g = act(g, "p1", { type: "passTurn" });
    expect(g.cards[b]!.damage).toBeUndefined();
  });

  it("refuse les attaquants malades, engagés, ou contre son camp", () => {
    let g = newTestGame(3);
    let a: string;
    [g, a] = creature(g, "p1", bear());
    g = toAttackers(g);
    g.cards[a]!.summoningSick = true;
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] })).toMatch(/mal d'invocation/);
    g.cards[a]!.summoningSick = false;
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] })).toMatch(/propre camp/);
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [] })).toMatch(/pas ton tour/);
  });

  it("la célérité permet d'attaquer tout de suite ; la vigilance n'engage pas", () => {
    let g = newTestGame(3);
    let a: string;
    [g, a] = creature(g, "p1", bear("Rapide", { keywords: ["Haste", "Vigilance"] }));
    g.cards[a]!.summoningSick = true;
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    expect(g.cards[a]!.tapped).toBe(false);
  });

  it("vol et portée", () => {
    let g = newTestGame(3);
    let a: string, b: string, c: string;
    [g, a] = creature(g, "p1", bear("Oiseau", { keywords: ["Flying"] }));
    [g, b] = creature(g, "p2", bear("Ours"));
    [g, c] = creature(g, "p2", bear("Araignée", { keywords: ["Reach"] }), 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] })).toMatch(/vole/);
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: c, attackerId: a }] });
  });

  it("menace, piétinement, contact mortel et lien de vie", () => {
    let g = newTestGame(3);
    let a: string, b1: string, b2: string;
    [g, a] = creature(g, "p1", bear("Brute", { power: "5", toughness: "5", keywords: ["Menace", "Trample", "Lifelink"] }));
    [g, b1] = creature(g, "p2", bear("Ours A"));
    [g, b2] = creature(g, "p2", bear("Ours B", { power: "1", toughness: "1", keywords: ["Deathtouch"] }), 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: a }] })).toMatch(/menace/);
    g = act(g, "p2", {
      type: "declareBlockers",
      blocks: [
        { cardId: b1, attackerId: a },
        { cardId: b2, attackerId: a },
      ],
    });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    // Le piétinement : l'attaquant répartit, ici la répartition proposée.
    const split = g.combat!.damageSplit![a]!;
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: split.blockers, defender: split.defender });
    // 2 pour l'ours A, 1 pour l'ours B, 2 piétinent sur Bruno ; la brute meurt du contact mortel.
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p1!.life).toBe(45);
    expect(g.players.p2!.zones.graveyard).toEqual(expect.arrayContaining([b1, b2]));
    expect(g.players.p1!.zones.graveyard).toContain(a);
  });

  it("initiative : la créature tuée d'abord ne riposte pas", () => {
    let g = newTestGame(3);
    let a: string, b: string;
    [g, a] = creature(g, "p1", bear("Chevalier", { keywords: ["First strike"] }));
    [g, b] = creature(g, "p2", bear("Ours"));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] });
    g = act(g, "p1", { type: "nextStep" });
    expect(g.players.p2!.zones.graveyard).toContain(b);
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[a]!.damage).toBeUndefined();
  });

  it("blessures de commandant et infection", () => {
    let g = newTestGame(3);
    const commander = g.players.p1!.zones.command[0]!;
    g = structuredClone(g);
    g.cardData[g.cards[commander]!.cardId] = {
      ...g.cardData[g.cards[commander]!.cardId]!,
      power: "4",
      toughness: "4",
    };
    g = act(g, "p1", { type: "moveCard", cardId: commander, to: "battlefield", force: true });
    delete g.cards[commander]!.summoningSick;
    let toxic: string;
    [g, toxic] = creature(g, "p1", bear("Toxique", { keywords: ["Infect"] }));
    g = toAttackers(g);
    g = act(g, "p1", {
      type: "declareAttackers",
      attackers: [
        { cardId: commander, defender: "p2" },
        { cardId: toxic, defender: "p3" },
      ],
    });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.players.p2!.commanderDamage[commander]).toBe(4);
    expect(g.players.p2!.life).toBe(36);
    expect(g.players.p3!.poison).toBe(2);
    expect(g.players.p3!.life).toBe(40);
  });

  it("903.10a : les blessures de commandant infligées avec Infect comptent aussi", () => {
    let g = newTestGame(3);
    const commander = g.players.p1!.zones.command[0]!;
    g = structuredClone(g);
    g.cardData[g.cards[commander]!.cardId] = {
      ...g.cardData[g.cards[commander]!.cardId]!,
      power: "3",
      toughness: "3",
      keywords: ["Infect"],
    };
    g = act(g, "p1", { type: "moveCard", cardId: commander, to: "battlefield", force: true });
    delete g.cards[commander]!.summoningSick;
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: commander, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.players.p2!.poison).toBe(3);
    expect(g.players.p2!.life).toBe(40);
    expect(g.players.p2!.commanderDamage[commander]).toBe(3);
  });

  it("bonus jusqu'à la fin du tour", () => {
    let g = newTestGame(3);
    let a: string;
    [g, a] = creature(g, "p1", bear());
    g = structuredClone(g);
    g.cards[a]!.ptBoost = { power: 3, toughness: 3 };
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.players.p2!.life).toBe(35);
    g = act(g, "p1", { type: "passTurn" });
    expect(g.cards[a]!.ptBoost).toBeUndefined();
  });

  it("Géant à deux têtes : l'un ou l'autre coéquipier peut bloquer", () => {
    const names = ["Alice", "Bruno", "Chloé", "David"];
    let g = keepAllHands(createGame({
      id: "t",
      seed: 1,
      mode: "twoHeadedGiant",
      randomTurnOrder: false,
      players: names.map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), priorityStops: [] })),
    }));
    const [a1] = g.teams[0]!;
    const [d1, d2] = g.teams[1]!;
    let att: string, blk: string;
    [g, att] = creature(g, a1!, bear("Attaquant"));
    [g, blk] = creature(g, d2!, bear("Bloqueur"));
    g = act(g, a1!, { type: "nextStep", to: "declareAttackers" });
    g = act(g, a1!, { type: "declareAttackers", attackers: [{ cardId: att, defender: d1! }] });
    g = act(g, a1!, { type: "nextStep" });
    g = act(g, d2!, { type: "declareBlockers", blocks: [{ cardId: blk, attackerId: att }] });
    g = act(g, a1!, { type: "nextStep" });
    expect(g.cards[att]!.zone).toBe("graveyard");
  });

  it("sans créature pouvant attaquer, la déclaration se fait d'office et on va à la seconde phase principale", () => {
    let g = newTestGame(3);
    let a: string;
    [g, a] = creature(g, "p1", bear());
    g.cards[a]!.summoningSick = true;
    g = toAttackers(g);
    expect(g.turn.step).toBe("main2");
    expect(g.log.some((l) => /aucune créature pouvant attaquer/.test(l.message))).toBe(true);
    expect(g.combat).toBeNull();
  });

  it("sans créature pouvant bloquer (engagée, « can't block », pas de vol contre un volant), rien à déclarer", () => {
    let g = newTestGame(3);
    let a: string, b: string, c: string;
    [g, a] = creature(g, "p1", bear("Oiseau", { oracleText: "Flying", keywords: ["Flying"] }));
    [g, b] = creature(g, "p2", bear("Squelette", { oracleText: "This creature can't block." }));
    [g, c] = creature(g, "p2", bear("Ours"), 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("declareBlockers");
    expect(g.combat!.blocksDeclared).toContain("p2");
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: c, attackerId: a }] })).toMatch(/pas de bloqueurs/);
    void b;
  });
});

describe("Attaque de planeswalkers et de batailles", () => {
  const walker = fakeCard("Walker", { typeLine: "Legendary Planeswalker — Test", loyalty: "3" });
  const siege = fakeCard("Siege", { typeLine: "Battle — Siege", defense: "4" });

  it("un planeswalker attaqué perd de la loyauté et pas le joueur", () => {
    let g = newTestGame(3);
    let a: string, pw: string;
    [g, a] = creature(g, "p1", bear());
    [g, pw] = creature(g, "p2", walker);
    expect(g.cards[pw]!.counters["loyalty"]).toBe(3);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: pw }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[pw]!.counters["loyalty"]).toBe(1);
    expect(g.players.p2!.life).toBe(40);
    expect(g.cards[pw]!.zone).toBe("battlefield");
  });

  it("un planeswalker sans loyauté va au cimetière", () => {
    let g = newTestGame(3);
    let a: string, pw: string;
    [g, a] = creature(g, "p1", bear("Ogre", { power: "4" }));
    [g, pw] = creature(g, "p2", walker);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: pw }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[pw]!.zone).toBe("graveyard");
  });

  it("un attaquant bloqué ne blesse pas le planeswalker", () => {
    let g = newTestGame(3);
    let a: string, pw: string, b: string;
    [g, a] = creature(g, "p1", bear());
    [g, pw] = creature(g, "p2", walker);
    [g, b] = creature(g, "p2", bear("Garde"), 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: pw }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[pw]!.counters["loyalty"]).toBe(3);
  });

  it("une bataille : le protecteur la défend, ses marqueurs de défense baissent, vaincue à zéro", () => {
    let g = newTestGame(3);
    let a: string, sg: string;
    [g, a] = creature(g, "p1", bear("Ogre", { power: "3" }));
    [g, sg] = creature(g, "p1", siege, 1);
    expect(g.cards[sg]!.counters["défense"]).toBe(4);
    expect(g.cards[sg]!.protectorId).toBe("p2");
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: sg }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[sg]!.counters["défense"]).toBe(1);
    expect(g.players.p2!.life).toBe(40);
  });

  it("une bataille (non Siège) à zéro défense va au cimetière (704.5w)", () => {
    let g = newTestGame(3);
    let a: string, sg: string;
    [g, a] = creature(g, "p1", bear("Ogre", { power: "4" }));
    [g, sg] = creature(g, "p1", { ...siege, typeLine: "Battle — Test" }, 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: sg }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[sg]!.zone).toBe("graveyard");
  });

  it("le contrôleur choisit le protecteur en lançant la bataille", () => {
    let g = newTestGame(3);
    g = structuredClone(g);
    g.turn.step = "main1";
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...siege, id: g.cards[id]!.cardId, manaCost: "", manaValue: 0 };
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, protector: "p1" })).toMatch(/adversaires/);
    g = act(g, "p1", { type: "castSpell", cardId: id, protector: "p3" });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p3", { type: "passPriority" });
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.protectorId).toBe("p3");
  });

  it("la capacité d'arrivée d'un Siège (« When this Siege enters ») se déclenche (#845)", () => {
    let g = newTestGame(3);
    g = structuredClone(g);
    g.turn.step = "main1";
    const id = g.players.p1!.zones.hand[0]!;
    const invasion = fakeCard("Invasion of Test", { typeLine: "Battle — Siege", defense: "4", oracleText: "When this Siege enters, you gain 4 life and draw a card." });
    g.cardData[g.cards[id]!.cardId] = { ...invasion, id: g.cards[id]!.cardId, manaCost: "", manaValue: 0 };
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: id, protector: "p2" });
    for (let i = 0; i < 2; i++) for (const p of ["p1", "p2", "p3"]) g = act(g, p, { type: "passPriority" });
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.players.p1!.life).toBe(life + 4);
  });

  it("un Siège vaincu sans face arrière est exilé par sa capacité (310.12b)", () => {
    let g = newTestGame(3);
    let a: string, sg: string;
    [g, a] = creature(g, "p1", bear("Ogre", { power: "4" }));
    [g, sg] = creature(g, "p1", siege, 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: sg }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[sg]!.zone).toBe("battlefield");
    for (const p of ["p1", "p2", "p3"]) g = act(g, p, { type: "passPriority" });
    expect(g.cards[sg]!.zone).toBe("exile");
  });

  it("un Siège vaincu est exilé : son contrôleur peut le lancer transformé sans payer", () => {
    const faces = [
      { name: "Siege", manaCost: "", typeLine: "Battle — Siege", oracleText: "" },
      { name: "Fortress", manaCost: "", typeLine: "Creature — Construct", oracleText: "", power: "3", toughness: "3" },
    ];
    let g = newTestGame(3);
    let a: string, sg: string;
    [g, a] = creature(g, "p1", bear("Ogre", { power: "4" }));
    [g, sg] = creature(g, "p1", { ...siege, faces }, 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: sg }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    // 310.12b : le Siège reste en jeu tant que sa capacité déclenchée est sur la pile (704.5v).
    expect(g.cards[sg]!.zone).toBe("battlefield");
    expect(g.stack.some((id) => g.cards[id]!.ability?.sourceId === sg)).toBe(true);
    for (const p of ["p1", "p2", "p3"]) g = act(g, p, { type: "passPriority" });
    expect(g.cards[sg]!.zone).toBe("exile");
    expect(g.cards[sg]!.castPermission?.castFace).toBe(1);
    g = act(g, "p1", { type: "castSpell", cardId: sg });
    expect(g.cards[sg]!.faceIndex).toBe(1);
  });

  it("refuse une cible qui n'est ni planeswalker ni bataille, ou un mauvais défenseur", () => {
    let g = newTestGame(3);
    let a: string, pw: string, other: string;
    [g, a] = creature(g, "p1", bear());
    [g, pw] = creature(g, "p2", walker);
    [g, other] = creature(g, "p2", bear("Autre"), 1);
    g = toAttackers(g);
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", permanent: other }] })).toMatch(/ni un planeswalker ni une bataille/);
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p3", permanent: pw }] })).toMatch(/défendu/);
  });
});

describe("Répartition des blessures (règle 510.1c, sans ordre des bloqueurs)", () => {
  /** p1 attaque p2 avec `attacker`, bloqué par deux gardes 2/2 ; on arrive à l'étape des blessures. */
  function doubleBlock(extra: Partial<CardData> = {}, power = "4") {
    let g = newTestGame(3);
    let a: string, b1: string, b2: string;
    [g, a] = creature(g, "p1", bear("Brute", { power, toughness: "5", ...extra }));
    [g, b1] = creature(g, "p2", bear("Garde 1"), 0);
    [g, b2] = creature(g, "p2", bear("Garde 2"), 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", {
      type: "declareBlockers",
      blocks: [
        { cardId: b1, attackerId: a },
        { cardId: b2, attackerId: a },
      ],
    });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    return { g, a, b1, b2 };
  }

  it("à l'étape des blessures, les blessures attendent la répartition (proposée : létal au premier, reste au dernier)", () => {
    const { g, a, b1, b2 } = doubleBlock();
    expect(g.combat!.damagePending).toEqual([a]);
    expect(g.combat!.damageSplit![a]).toEqual({ blockers: { [b1]: 2, [b2]: 2 }, defender: 0 });
    expect(g.cards[b1]!.damage ?? 0).toBe(0);
    expect(refuse(g, "p1", { type: "nextStep", to: "main2" })).toMatch(/répartition/);
  });

  it("valider la répartition proposée inflige les blessures", () => {
    let { g, a, b1, b2 } = doubleBlock();
    const split = g.combat!.damageSplit![a]!;
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: split.blockers, defender: split.defender });
    expect(g.combat!.damagePending).toBeUndefined();
    expect(g.cards[b1]?.zone).toBe("graveyard");
    expect(g.cards[b2]?.zone).toBe("graveyard");
  });

  it("l'attaquant répartit librement : tout sur un bloqueur", () => {
    let { g, a, b1, b2 } = doubleBlock();
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: { [b1]: 0, [b2]: 4 } });
    expect(g.cards[b1]!.zone).toBe("battlefield");
    expect(g.cards[b1]!.damage ?? 0).toBe(0);
    expect(g.cards[b2]!.zone).toBe("graveyard");
  });

  it("refuse un total faux, un autre joueur, et du piétinement sans piétinement", () => {
    const { g, a, b1, b2 } = doubleBlock();
    expect(refuse(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: { [b1]: 1, [b2]: 1 } })).toMatch(/exactement 4/);
    expect(refuse(g, "p2", { type: "assignCombatDamage", attackerId: a, blockers: { [b1]: 2, [b2]: 2 } })).toMatch(/attaquant/);
    expect(refuse(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: { [b1]: 2, [b2]: 1 }, defender: 1 })).toMatch(/piétinement/);
  });

  it("piétinement : le létal à tous les bloqueurs avant le surplus au joueur", () => {
    let { g, a, b1, b2 } = doubleBlock({ keywords: ["Trample"] }, "6");
    expect(g.combat!.damageSplit![a]).toEqual({ blockers: { [b1]: 2, [b2]: 2 }, defender: 2 });
    expect(refuse(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: { [b1]: 1, [b2]: 3 }, defender: 2 })).toMatch(/mortelles/);
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: { [b1]: 2, [b2]: 3 }, defender: 1 });
    expect(g.players.p2!.life).toBe(39);
  });

  it("piétinement avec contact mortel : 1 blessure suffit par bloqueur", () => {
    let { g, a, b1 } = doubleBlock({ keywords: ["Trample", "Deathtouch"] }, "4");
    expect(g.combat!.damageSplit![a]!.defender).toBe(2);
    const split = g.combat!.damageSplit![a]!;
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: split.blockers, defender: split.defender });
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[b1]?.zone).toBe("graveyard");
  });

  it("initiative : une répartition à chaque passage de blessures", () => {
    let { g, a, b1, b2 } = doubleBlock({ keywords: ["Double strike"] }, "4");
    expect(g.combat!.damagePending).toEqual([a]);
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: { [b1]: 2, [b2]: 2 } });
    // Les deux gardes sont morts au premier passage : plus rien à répartir, le second passage ne blesse personne.
    expect(g.cards[b1]?.zone).toBe("graveyard");
    expect(g.combat!.damagePending).toBeUndefined();
  });
});
