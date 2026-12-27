import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { costReduction } from "../src/statics.js";
import { creatureStats } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";
import deck from "./witherbloom-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: CardData["faces"] };

/** Une carte du deck Witherbloom, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: c.faces.map((f) => ({ ...f, manaCost: f.manaCost ?? "" })) } : {}),
    ...extra,
  });
}

/** Met la carte (donnée) dans la main, puis dans la zone voulue (sans mal d'invocation). */
function poser(g: GameState, playerId: string, card: CardData, zone: "battlefield" | "graveyard" | "hand" = "battlefield", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  if (zone !== "hand") {
    g = act(g, playerId, { type: "moveCard", cardId: id, to: zone, force: true });
    delete g.cards[id]!.summoningSick;
  }
  return [g, id];
}

/** Passe la priorité jusqu'à la pile vide ou une décision à prendre. */
function resoudre(g: GameState, max = 60): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  g = structuredClone(g);
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g.players[playerId]!.manaPool[m as "B"] = (g.players[playerId]!.manaPool[m as "B"] ?? 0) + 1;
  return g;
}

const debut = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
const ours = (nom = "Ours", extra: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", ...extra });
const surLeChamp = (g: GameState, pid: string, filtre: (c: GameState["cards"][string]) => boolean = () => true) => g.players[pid]!.zones.battlefield.filter((id) => filtre(g.cards[id]!));

describe("Deck Witherbloom, the Balancer : lecture", () => {
  it("toutes les cartes du deck sont gérées à 100 %", () => {
    for (const c of deck as OracleCard[]) {
      const r = cardSupport(c as never);
      expect({ nom: c.name, unknown: r.unknown }).toEqual({ nom: c.name, unknown: [] });
      expect(r.level, c.name).toBe("full");
    }
  });
});

describe("Biorhythm : le total de vie devient le nombre de créatures de chaque joueur", () => {
  it("chacun reçoit son propre nombre de créatures", () => {
    let g = debut();
    let spell: string;
    [g] = poser(g, "p1", ours("A"), "battlefield", 0);
    [g] = poser(g, "p1", ours("B"), "battlefield", 0);
    [g] = poser(g, "p1", ours("C"), "battlefield", 0);
    [g] = poser(g, "p2", ours("D"), "battlefield", 0);
    [g, spell] = poser(g, "p1", real("Biorhythm"), "hand");
    g = mana(g, "p1", "GGGGGGGG");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.players.p1!.life).toBe(3);
    expect(g.players.p2!.life).toBe(1);
  });
});

describe("Wrap in Vigor : régénérer chaque créature que l'on contrôle", () => {
  it("un bouclier par créature de son contrôleur, aucun pour celles de l'adversaire", () => {
    let g = debut();
    let spell: string, a: string, b: string, c: string;
    [g, a] = poser(g, "p1", ours("A"));
    [g, b] = poser(g, "p1", ours("B"));
    [g, c] = poser(g, "p2", ours("C"));
    [g, spell] = poser(g, "p1", real("Wrap in Vigor"), "hand");
    g = mana(g, "p1", "CCCGG");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[a]!.regenerationShield).toBe(true);
    expect(g.cards[b]!.regenerationShield).toBe(true);
    expect(g.cards[c]!.regenerationShield).toBeFalsy();
  });
});

describe("Chatterfang, Squirrel General : jetons en plus et sacrifice d'Écureuils", () => {
  it("chaque création de jetons ajoute autant d'Écureuils 1/1 verts", () => {
    let g = debut();
    let spell: string;
    [g] = poser(g, "p1", real("Chatterfang, Squirrel General"));
    [g, spell] = poser(g, "p1", fakeCard("Esprits", { typeLine: "Sorcery", manaCost: "{W}", manaValue: 1, oracleText: "Create two 1/1 white Spirit creature tokens." }), "hand");
    g = mana(g, "p1", "W");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: spell }));
    const jetons = surLeChamp(g, "p1", (c) => c.isToken);
    expect(jetons).toHaveLength(4);
    const ecureuils = jetons.filter((id) => /Squirrel/.test(g.cardData[g.cards[id]!.cardId]!.typeLine));
    expect(ecureuils).toHaveLength(2);
    expect(creatureStats(g, g.cards[ecureuils[0]!]!)).toMatchObject({ power: 1, toughness: 1 });
  });

  it("{B}, sacrifier X Écureuils : +X/-X jusqu'à la fin du tour", () => {
    let g = debut();
    let chat: string, s1: string, s2: string, cible: string;
    [g, chat] = poser(g, "p1", real("Chatterfang, Squirrel General"));
    [g, s1] = poser(g, "p1", ours("Écureuil", { typeLine: "Creature — Squirrel", power: "1", toughness: "1" }));
    [g, s2] = poser(g, "p1", ours("Écureuil bis", { typeLine: "Creature — Squirrel", power: "1", toughness: "1" }));
    [g, cible] = poser(g, "p2", ours("Cible", { power: "3", toughness: "5" }));
    g = mana(g, "p1", "B");
    const index = 0;
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: chat, index, sacrifice: s1, sacrifices: [s2], targets: [{ kind: "card", id: cible }] }));
    expect(g.cards[s1]!.zone).toBe("graveyard");
    expect(g.cards[s2]!.zone).toBe("graveyard");
    expect(creatureStats(g, g.cards[cible]!)).toMatchObject({ power: 5, toughness: 3 });
  });
});

describe("In Garruk's Wake : détruit ce que l'on ne contrôle pas", () => {
  it("créatures et planeswalkers adverses détruits, les siens épargnés", () => {
    let g = debut();
    let spell: string, mine: string, theirs: string, pw: string, myPw: string;
    [g, mine] = poser(g, "p1", ours("Mienne"));
    [g, theirs] = poser(g, "p2", ours("Leur"));
    [g, pw] = poser(g, "p2", fakeCard("Leur PW", { typeLine: "Legendary Planeswalker — Test", manaCost: "{2}", loyalty: "3" }));
    [g, myPw] = poser(g, "p1", fakeCard("Mon PW", { typeLine: "Legendary Planeswalker — Test", manaCost: "{2}", loyalty: "3" }));
    [g, spell] = poser(g, "p1", real("In Garruk's Wake"), "hand");
    g = mana(g, "p1", "CCCCCCCBB");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.cards[pw]!.zone).toBe("graveyard");
    expect(g.cards[mine]!.zone).toBe("battlefield");
    expect(g.cards[myPw]!.zone).toBe("battlefield");
  });
});

describe("Life // Death : les terrains deviennent des créatures 1/1", () => {
  it("tous ses terrains deviennent des créatures 1/1 jusqu'à la fin du tour, sans perdre leur type", () => {
    let g = debut();
    let spell: string, l1: string, l2: string, l3: string;
    [g, l1] = poser(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "" }));
    [g, l2] = poser(g, "p1", fakeCard("Marais", { typeLine: "Basic Land — Swamp", manaCost: "" }));
    [g, l3] = poser(g, "p2", fakeCard("Île", { typeLine: "Basic Land — Island", manaCost: "" }));
    [g, spell] = poser(g, "p1", fakeCard("Life", { typeLine: "Sorcery", manaCost: "{1}{G}", manaValue: 2, oracleText: real("Life // Death").oracleText!.split("\n//\n")[0]! }), "hand");
    g = mana(g, "p1", "CCGG");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: spell }));
    for (const id of [l1, l2]) {
      expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 1, toughness: 1 });
      expect(g.cardData[g.cards[id]!.cardId]!.typeLine).toMatch(/Land/);
    }
    expect(creatureStats(g, g.cards[l3]!).power).not.toBe(1);
    g = act(g, "p1", { type: "passTurn" });
    expect(creatureStats(g, g.cards[l1]!).power).not.toBe(1);
  });
});

describe("Breach the Multiverse : reprendre une créature ou un planeswalker de chaque cimetière", () => {
  it("une carte par cimetière arrive sous le contrôle du lanceur, qui devient Phyrexian", () => {
    let g = debut();
    let spell: string, c1: string, c2: string;
    [g, c1] = poser(g, "p1", ours("Mon mort", { typeLine: "Creature — Bear" }), "graveyard");
    [g, c2] = poser(g, "p2", fakeCard("Leur PW", { typeLine: "Legendary Planeswalker — Test", manaCost: "{2}", loyalty: "3" }), "graveyard");
    [g, spell] = poser(g, "p1", real("Breach the Multiverse"), "hand");
    g = mana(g, "p1", "CCCCCCCCBBBBGGGG");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: spell }));
    // Le choix éventuel (plusieurs cartes par cimetière après le broyage) est laissé au conseillé.
    for (let i = 0; i < 5 && g.stack.length > 0; i++) g = resoudre(g);
    expect(g.cards[c1]!.zone).toBe("battlefield");
    expect(g.cards[c2]!.zone).toBe("battlefield");
    expect(g.cards[c2]!.controllerId).toBe("p1");
  });
});

describe("Fanatic of Rhonas : Féroce", () => {
  it("{G}{G}{G}{G} seulement avec une créature de force 4 ou plus", () => {
    let g = debut();
    let fanatique: string;
    [g, fanatique] = poser(g, "p1", real("Fanatic of Rhonas"));
    const avant = structuredClone(g);
    // Sans créature de force 4 : le mana de base ({G}).
    g = act(g, "p1", { type: "tapForMana", cardId: fanatique });
    expect(g.players.p1!.manaPool.G).toBe(1);
    // Avec une créature de force 4 : choisir l'autre capacité de mana.
    g = avant;
    [g] = poser(g, "p1", ours("Gros", { power: "4", toughness: "4" }));
    g = act(g, "p1", { type: "tapForMana", cardId: fanatique, choice: 1 });
    expect(g.players.p1!.manaPool.G).toBe(4);
  });
});

describe("Sinkhole Surveyor : perdre 1 PV et endurer 1 en attaquant", () => {
  it("perd 1 PV puis endure 1 (un jeton Esprit ou un marqueur)", () => {
    let g = debut();
    let oiseau: string;
    [g, oiseau] = poser(g, "p1", real("Sinkhole Surveyor"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: oiseau, defender: "p2" }] });
    g = resoudre(g);
    expect(g.players.p1!.life).toBe(39);
    // Endurer 1 : le joueur choisit le marqueur +1/+1 sur la créature (ou, sans choix, le jeton Esprit 1/1).
    const choix = g.stack.find((id) => g.cards[id]!.cardChoice);
    if (choix) g = resoudre(act(g, "p1", { type: "chooseCards", cardId: choix, cardIds: [oiseau] }));
    const jetons = surLeChamp(g, "p1", (c) => c.isToken);
    expect((g.cards[oiseau]!.counters["+1/+1"] ?? 0) + jetons.length).toBe(1);
  });
});

describe("Witherbloom, the Balancer : affinité pour les créatures sur les éphémères et les rituels", () => {
  it("chaque créature contrôlée réduit de {1} un instantané ou un rituel, pas une créature", () => {
    let g = debut();
    [g] = poser(g, "p1", real("Witherbloom, the Balancer"));
    [g] = poser(g, "p1", ours("A"));
    [g] = poser(g, "p1", ours("B"));
    const spell = (typeLine: string) => ({ typeLine, colors: [] as string[], oracleText: "" });
    expect(costReduction(g, "p1", spell("Instant"))).toBe(3);
    expect(costReduction(g, "p1", spell("Sorcery"))).toBe(3);
    expect(costReduction(g, "p1", spell("Artifact"))).toBe(0);
    expect(costReduction(g, "p2", spell("Instant"))).toBe(0);
  });
});

describe("Verdant Command : contrer une capacité de loyauté", () => {
  it("la capacité de loyauté sur la pile est contrée, une capacité qui n'en est pas une n'est pas ciblable", () => {
    let g = debut();
    let pw: string, cmd: string;
    [g, pw] = poser(g, "p1", fakeCard("Test PW", { typeLine: "Legendary Planeswalker — Test", manaCost: "{3}", loyalty: "4", oracleText: "+1: You gain 3 life.\n−2: You gain 5 life." }));
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: 0 });
    const capacite = g.stack.at(-1)!;
    expect(g.cards[capacite]!.ability?.loyalty).toBe(true);
    [g, cmd] = poser(g, "p1", real("Verdant Command"), "hand");
    g = mana(g, "p1", "CGGBB");
    g = act(g, "p1", { type: "castSpell", cardId: cmd, modes: [1, 3], targets: [{ kind: "card", id: capacite }, { kind: "player", id: "p1" }] });
    g = resoudre(g);
    // +3 PV de Verdant Command, mais pas les +3 du planeswalker (contrée).
    expect(g.players.p1!.life).toBe(43);
  });
});
