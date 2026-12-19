import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./kaalia-simples-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

const colorsOf = (cost: string) => [...new Set(cost.match(/[WUBRG]/g) ?? [])];

/** Une carte du deck Kaalia (cartes simples), avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    colors: colorsOf(c.manaCost ?? ""),
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...extra,
  });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function inGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard" });
  return [g, id];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, p: string, t: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Test", power: p, toughness: t, manaCost: "", manaValue: 0, ...extra });

/** p1 attaque p2 avec ces créatures ; avance jusqu'après les blessures de combat (les déclencheurs se résolvent, aucun bloqueur). */
function attack(g: GameState, ids: string[], until = (s: GameState) => s.turn.step === "endCombat" || s.turn.step === "main2"): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
  return advanceUntil(g, until);
}

describe("Deck Kaalia : cartes simples gérées", () => {
  for (const c of deck as OracleCard[]) {
    it(`${c.name} : full`, () => {
      expect(cardSupport(real(c.name)).level).toBe("full");
    });
  }
});

describe("Master of Cruelties", () => {
  it("ne peut attaquer qu'en solitaire (508.1c)", () => {
    let g = toMain(newTestGame(2));
    let master: string, other: string;
    [g, master] = put(g, "p1", real("Master of Cruelties"), 0);
    [g, other] = put(g, "p1", creature("Ours", "2", "2"), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    const err = refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: master, defender: "p2" }, { cardId: other, defender: "p2" }] });
    expect(err).toMatch(/seule/);
    // Seul, ou l'autre seul : permis.
    act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: master, defender: "p2" }] });
    act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: other, defender: "p2" }] });
  });

  it("non bloquée, le total de vie du joueur devient 1 et elle n'assigne aucune blessure de combat", () => {
    let g = toMain(newTestGame(2));
    let master: string;
    [g, master] = put(g, "p1", real("Master of Cruelties"), 0);
    g = attack(g, [master]);
    expect(g.players.p2!.life).toBe(1);
    expect(g.players.p2!.hasLost).toBeFalsy();
  });
});

describe("Kaya's Guile", () => {
  it("exile les cimetières des adversaires et fait gagner 4 PV", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, ] = inGraveyard(g, "p2", creature("Mort", "1", "1"), 0);
    [g, spell] = inHand(g, "p1", real("Kaya's Guile"));
    const gy1 = g.players.p1!.zones.graveyard.length;
    const life = g.players.p1!.life;
    g = mana(g, "p1", "WWBB");
    const modes = (g.cardData[g.cards[spell]!.cardId]!.oracleText ?? "").split("\n").filter((l) => l.startsWith("•")).findIndex((l) => /Exile all/.test(l));
    void modes;
    g = act(g, "p1", { type: "castSpell", cardId: spell, modes: [1, 3] });
    g = resolveAll(g);
    expect(g.players.p2!.zones.graveyard.length).toBe(0);
    expect(g.players.p2!.zones.exile.length).toBe(1);
    expect(g.players.p1!.life).toBe(life + 4);
    expect(g.players.p1!.zones.graveyard.length).toBe(gy1 + 1);
  });
});

describe("Dawn Charm", () => {
  it("contre un sort qui vous cible, mais pas un autre", () => {
    let g = toMain(newTestGame(2));
    let burn: string, charm: string;
    [g, burn] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", colors: ["R"], oracleText: "Éclair deals 2 damage to target player or planeswalker." }));
    [g, charm] = inHand(g, "p2", real("Dawn Charm"));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: burn, targets: [{ kind: "player", id: "p2" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "WW");
    g = act(g, "p2", { type: "castSpell", cardId: charm, modes: [2], targets: [{ kind: "card", id: burn }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(40);
    expect(g.cards[burn]!.zone).toBe("graveyard");
  });

  it("ne peut pas viser un sort qui ne vous cible pas", () => {
    let g = toMain(newTestGame(2));
    let burn: string, charm: string;
    [g, burn] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", colors: ["R"], oracleText: "Éclair deals 2 damage to target player or planeswalker." }));
    [g, charm] = inHand(g, "p2", real("Dawn Charm"));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: burn, targets: [{ kind: "player", id: "p1" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "WW");
    refuse(g, "p2", { type: "castSpell", cardId: charm, modes: [2], targets: [{ kind: "card", id: burn }] });
  });
});

describe("Crackling Doom", () => {
  it("2 blessures à chaque adversaire, qui sacrifie une créature de plus grande force", () => {
    let g = toMain(newTestGame(2));
    let spell: string, small: string, big: string;
    [g, spell] = inHand(g, "p1", real("Crackling Doom"));
    [g, small] = put(g, "p2", creature("Petit", "2", "2"), 0);
    [g, big] = put(g, "p2", creature("Grand", "5", "5"), 0);
    g = mana(g, "p1", "RWB");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[big]!.zone).toBe("graveyard");
    expect(g.cards[small]!.zone).toBe("battlefield");
  });

  it("à égalité de force, l'adversaire choisit parmi les plus fortes", () => {
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string, small: string;
    [g, spell] = inHand(g, "p1", real("Crackling Doom"));
    [g, a] = put(g, "p2", creature("A", "4", "4"), 0);
    [g, b] = put(g, "p2", creature("B", "4", "1"), 0);
    [g, small] = put(g, "p2", creature("Petit", "1", "1"), 0);
    g = mana(g, "p1", "RWB");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g, 5);
    const asked = Object.values(g.cards).find((c) => c.cardChoice);
    expect(asked).toBeTruthy();
    expect([...asked!.cardChoice!.options].sort()).toEqual([a, b].sort());
    expect(asked!.cardChoice!.options).not.toContain(small);
  });
});

describe("Firemane Angel", () => {
  const upkeepGain = (zone: "graveyard" | "battlefield") => {
    let g = newTestGame(2);
    let angel: string;
    [g, angel] = zone === "graveyard" ? inGraveyard(g, "p1", real("Firemane Angel"), 0) : put(g, "p1", real("Firemane Angel"), 0);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    const life = g.players.p1!.life;
    g = keepTriggerOrder(g);
    const top = g.stack.at(-1);
    expect(top).toBeTruthy();
    g = resolveAll(g);
    const waiting = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (waiting) g = act(g, "p1", { type: "decideOptional", cardId: waiting, accept: true });
    g = resolveAll(g);
    return { life: g.players.p1!.life - life, zone: g.cards[angel]!.zone };
  };

  it("à l'entretien, gagne 1 PV depuis le cimetière", () => {
    expect(upkeepGain("graveyard")).toEqual({ life: 1, zone: "graveyard" });
  });

  it("à l'entretien, gagne 1 PV depuis le champ de bataille", () => {
    expect(upkeepGain("battlefield")).toEqual({ life: 1, zone: "battlefield" });
  });
});

describe("Painful Truths (convergence)", () => {
  it("pioche et perd autant que de couleurs de mana dépensées", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Painful Truths"));
    const hand = g.players.p1!.zones.hand.length - 1;
    g = mana(g, "p1", "BRG");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
    expect(g.players.p1!.life).toBe(37);
  });

  it("deux couleurs : deux cartes et deux PV", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Painful Truths"));
    const hand = g.players.p1!.zones.hand.length - 1;
    g = mana(g, "p1", "BBR");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
    expect(g.players.p1!.life).toBe(38);
  });
});

describe("Ancient Gold Dragon", () => {
  it("blesse un joueur : autant de jetons Faerie Dragon que le résultat du d20", () => {
    let g = toMain(newTestGame(2));
    let dragon: string;
    [g, dragon] = put(g, "p1", real("Ancient Gold Dragon"), 0);
    g = attack(g, [dragon]);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken && /Faerie Dragon/.test(g.cardData[g.cards[id]!.cardId]!.typeLine ?? ""));
    const rolled = g.log.map((l) => /lance un d20 : (\d+)/.exec(l.message)).filter(Boolean).map((m) => parseInt(m![1]!, 10));
    expect(rolled.length).toBe(1);
    expect(tokens.length).toBe(rolled[0]);
  });
});

describe("Bladewing, Deathless Tyrant", () => {
  it("crée un Zombie Chevalier 2/2 avec menace par créature de votre cimetière", () => {
    let g = toMain(newTestGame(2));
    let wing: string;
    [g, wing] = put(g, "p1", real("Bladewing, Deathless Tyrant"), 0);
    for (let i = 0; i < 3; i++) [g] = inGraveyard(g, "p1", creature(`Mort ${i}`, "1", "1"), 0);
    [g] = inGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}" }), 0);
    g = attack(g, [wing]);
    const tokens = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(tokens.length).toBe(3);
    for (const t of tokens) expect(g.cardData[g.cards[t]!.cardId]!.oracleText ?? "").toMatch(/Menace/i);
  });
});

describe("Kaalia of the Vast", () => {
  it("à l'attaque, met un Ange, Démon ou Dragon de la main engagé et attaquant ce joueur", () => {
    let g = toMain(newTestGame(2));
    let kaalia: string, dragon: string;
    [g, kaalia] = put(g, "p1", real("Kaalia of the Vast"), 0);
    [g, dragon] = inHand(g, "p1", creature("Dragon de test", "4", "4", { typeLine: "Creature — Dragon" }), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: kaalia, defender: "p2" }] });
    g = keepTriggerOrder(g);
    // La capacité est facultative : on l'accepte, puis on choisit la carte.
    for (let i = 0; i < 6 && g.cards[dragon]!.zone === "hand"; i++) {
      const top = g.stack.at(-1);
      const c = top ? g.cards[top]! : undefined;
      if (c?.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top!, accept: true });
      else if (Object.values(g.cards).some((x) => x.cardChoice)) {
        const holder = Object.values(g.cards).find((x) => x.cardChoice)!;
        g = act(g, "p1", { type: "chooseCards", cardId: holder.instanceId, cardIds: [dragon] });
      } else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[dragon]!.zone).toBe("battlefield");
    expect(g.cards[dragon]!.tapped).toBe(true);
    expect(g.combat!.attackers[dragon]).toBe("p2");
  });
});

describe("Kaalia, Zenith Seeker", () => {
  it("regarde six cartes et peut prendre un Ange, un Démon et un Dragon, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    let kaalia: string;
    [g, kaalia] = inHand(g, "p1", real("Kaalia, Zenith Seeker"), 0);
    g = structuredClone(g);
    const lib = g.players.p1!.zones.library;
    const names: [string, string][] = [["Ange", "Creature — Angel"], ["Démon", "Creature — Demon"], ["Dragon", "Creature — Dragon"], ["Dragon 2", "Creature — Dragon"], ["Ours", "Creature — Bear"], ["Terrain", "Land"]];
    names.forEach(([n, t], i) => {
      g.cardData[g.cards[lib[i]!]!.cardId] = { ...fakeCard(n, { typeLine: t, manaCost: "" }), id: g.cards[lib[i]!]!.cardId };
    });
    const libSize = lib.length;
    g = mana(g, "p1", "1WRB3".replace(/\d/g, "") + "WWWW");
    g = act(g, "p1", { type: "castSpell", cardId: kaalia });
    g = resolveAll(g);
    for (let i = 0; i < 12; i++) {
      const holder = Object.values(g.cards).find((x) => x.cardChoice);
      if (!holder) {
        if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
        else break;
        continue;
      }
      const options = holder.cardChoice!.options;
      const pick = options.length > 0 ? [options[0]!] : [];
      g = act(g, "p1", { type: "chooseCards", cardId: holder.instanceId, cardIds: pick });
    }
    const handNames = g.players.p1!.zones.hand.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(handNames).toContain("Ange");
    expect(handNames).toContain("Démon");
    expect(handNames).toContain("Dragon");
    expect(handNames).not.toContain("Dragon 2");
    expect(handNames).not.toContain("Ours");
    expect(g.players.p1!.zones.library.length).toBe(libSize - 3);
  });
});

describe("Geode Golem", () => {
  it("blessure de combat à un joueur : lance votre commandant sans payer son coût de mana", () => {
    let g = toMain(newTestGame(2));
    let golem: string;
    [g, golem] = put(g, "p1", real("Geode Golem"), 0);
    const cmd = g.players.p1!.zones.command[0]!;
    g = structuredClone(g);
    g.cardData[g.cards[cmd]!.cardId] = { ...fakeCard("Commandant de test", { typeLine: "Legendary Creature — Elf", manaCost: "{3}{G}{G}", colors: ["G"], power: "3", toughness: "3" }), id: g.cards[cmd]!.cardId };
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: golem, defender: "p2" }] });
    g = advanceUntil(g, (s) => s.pendingCast !== undefined || Object.values(s.cards).some((c) => c.ability?.awaitingDecision) || s.turn.step === "main2");
    const top = g.stack.at(-1);
    if (top && g.cards[top]!.ability?.awaitingDecision) {
      g = act(g, "p1", { type: "decideOptional", cardId: top, accept: true });
      g = resolveAll(g);
    }
    expect(g.pendingCast?.cardId).toBe(cmd);
    g = act(g, "p1", { type: "castSpell", cardId: cmd });
    g = resolveAll(g);
    expect(g.cards[cmd]!.zone).toBe("battlefield");
    expect(g.pendingCast).toBeUndefined();
  });
});

describe("Sephara, Sky's Blade", () => {
  const flyers = (g: GameState, n: number): [GameState, string[]] => {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      let id: string;
      [g, id] = put(g, "p1", creature(`Volant ${i}`, "1", "1", { keywords: ["Flying"], oracleText: "Flying" }), 0);
      ids.push(id);
    }
    return [g, ids];
  };

  it("se lance en payant {W} et en engageant quatre créatures volantes dégagées", () => {
    let g = toMain(newTestGame(2));
    let sephara: string;
    let ids: string[];
    [g, ids] = flyers(g, 4);
    [g, sephara] = inHand(g, "p1", real("Sephara, Sky's Blade"), 0);
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "castSpell", cardId: sephara, alternative: true, altTap: ids });
    g = resolveAll(g);
    expect(g.cards[sephara]!.zone).toBe("battlefield");
    for (const id of ids) expect(g.cards[id]!.tapped).toBe(true);
  });

  it("refuse si le nombre de créatures engagées est insuffisant", () => {
    let g = toMain(newTestGame(2));
    let sephara: string;
    let ids: string[];
    [g, ids] = flyers(g, 3);
    [g, sephara] = inHand(g, "p1", real("Sephara, Sky's Blade"), 0);
    g = mana(g, "p1", "W");
    refuse(g, "p1", { type: "castSpell", cardId: sephara, alternative: true, altTap: ids });
  });
});
