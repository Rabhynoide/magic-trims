import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { characteristics } from "../src/layers.js";
import { restrictionFits } from "../src/reducer-mana.js";
import { abilitiesOfCard } from "../src/triggers.js";
import deck from "./kaalia-v2-oracle.json" with { type: "json" };

// Deck Kaalia of the Vast V2 : les huit cartes ajoutées (Oracle exact de Scryfall).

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: unknown };

/** Valeur de mana d'un coût (« {X} » vaut 0). */
const mv = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : m[1] === "X" ? 0 : 1), 0);

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: mv((c.manaCost ?? "").split(" // ").join("")),
    colors: [...new Set((c.manaCost ?? "").match(/[WUBRG]/g) ?? [])],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: (c.faces as NonNullable<CardData["faces"]>).map((f, i) => ({ ...f, manaCost: (c.manaCost ?? "").split(" // ")[i] ?? "" })) } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
let firstTrigger: RegExp | undefined;
/** Fait avancer la partie : ordre des déclencheurs, cibles « up to » laissées vides, regards gardés dessus, priorité. */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
      // Ordre choisi (603.3b) : les capacités dont le texte correspond à `firstTrigger` se résolvent d'abord.
      if (firstTrigger) ids.sort((a, b) => Number(firstTrigger!.test(g.cards[b]!.ability?.text ?? "")) - Number(firstTrigger!.test(g.cards[a]!.ability?.text ?? "")));
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      const shown = g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count);
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: shown, bottom: [] });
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
/** Jusqu'à la phase principale du prochain tour de p1 (chapitres de saga, entretien). */
function nextMainP1(g: GameState, pick?: Parameters<typeof settle>[2]): GameState {
  g = endTurn(settle(g), "p1");
  for (let i = 0; i < 30 && !(g.turn.activePlayerId === "p1" && g.turn.step === "main1" && g.stack.length === 0); i++) {
    g = settle(g, 60, pick);
    if (g.turn.activePlayerId !== "p1") g = endTurn(g, g.turn.activePlayerId);
    else if (g.stack.length === 0 && g.turn.step !== "main1") g = act(g, "p1", { type: "nextStep" });
  }
  return settle(g, 60, pick);
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (_g: GameState, id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] });
const creaturePower = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;

const castFree = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = mana(g, playerId, data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, ""));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const answer = (g: GameState, option: 1 | 2) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: [`choix:Option ${option}`] });
};
/** Jusqu'au début du combat de p1 (déclencheurs « at the beginning of combat on your turn »). */
function toCombat(g: GameState): GameState {
  for (let i = 0; i < 5 && g.turn.step !== "beginCombat"; i++) g = act(g, "p1", { type: "nextStep" });
  return settle(g);
}


function attackWith(g: GameState, playerId: string, ids: string[], defender: string): GameState {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
}
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};

const accept = (g: GameState, yes = true) => {
  const d = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  return act(g, d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: yes });
};
const instant = (name = "Éclair", cost = "{R}", text = "~ deals 2 damage to any target.") => fakeCard(name, { typeLine: "Instant", manaCost: cost, manaValue: mv(cost), oracleText: text, colors: [...new Set(cost.match(/[WUBRG]/g) ?? [])] });
const artifact = (name = "Bibelot", cost = "{1}") => fakeCard(name, { typeLine: "Artifact", manaCost: cost, manaValue: mv(cost), oracleText: "" });
const zoneOf = (g: GameState, id: string) => g.cards[id]!.zone;
const hasName = (g: GameState, name: string, zone: string, pid = "p1") => g.players[pid]!.zones[zone as "hand"].some((id) => g.cardData[g.cards[id]!.cardId]!.name === name);

describe("Kaalia of the Vast V2 : support", () => {
  it("les cartes du deck sont toutes entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("Subterranean Tremors : « If X is 4 or more, destroy all artifacts »", () => {
  const cast = (x: number) => {
    let g = newTestGame(2, 1);
    let art: string, mine: string;
    [g, art] = put(g, "p2", artifact());
    [g, mine] = put(g, "p1", bear());
    let id: string;
    [g, id] = inHand(g, "p1", real("Subterranean Tremors"), 1);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = mana(g, "p1", "R" + "C".repeat(x));
    g = act(g, "p1", { type: "castSpell", cardId: id, x });
    return { g: settle(g), art, mine };
  };
  it("X = 4 : les artefacts sont détruits et les créatures sans vol subissent X blessures", () => {
    const { g, art, mine } = cast(4);
    expect(zoneOf(g, art)).toBe("graveyard");
    expect(zoneOf(g, mine)).toBe("graveyard");
  });
  it("X = 3 : les artefacts restent", () => {
    const { g, art } = cast(3);
    expect(zoneOf(g, art)).toBe("battlefield");
  });
});

describe("Blast-Furnace Hellkite", () => {
  it("les créatures qui attaquent un adversaire ont la double initiative, pas les autres", () => {
    let g = newTestGame(2, 2);
    let hk: string, mine: string, theirs: string;
    [g, hk] = put(g, "p1", real("Blast-Furnace Hellkite"));
    [g, mine] = put(g, "p1", bear());
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    expect(hasKeyword(g, g.cards[mine]!, "Double strike")).toBe(false);
    g = attackWith(g, "p1", [mine], "p2");
    expect(hasKeyword(g, g.cards[mine]!, "Double strike")).toBe(true);
    expect(hasKeyword(g, g.cards[theirs]!, "Double strike")).toBe(false);
    expect(hasKeyword(g, g.cards[hk]!, "Double strike")).toBe(true);
  });

  it("offrande d'artefact : sacrifier un artefact permet de la lancer à vitesse d'éphémère et retire son coût de mana", () => {
    let g = newTestGame(2, 3);
    let sol: string, id: string;
    [g, sol] = put(g, "p1", artifact("Anneau", "{1}"));
    [g, id] = inHand(g, "p1", real("Blast-Furnace Hellkite"), 1);
    // Pendant le tour de l'adversaire, avec la priorité : {7}{R}{R} moins {1} = huit mana.
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = endTurn(g, "p1");
    g = mana(g, "p1", "RR" + "C".repeat(5));
    expect(refuse(g, "p1", { type: "castSpell", cardId: id })).toMatch(/./);
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, offering: sol } as GameAction)).toMatch(/mana/i);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "castSpell", cardId: id, offering: sol } as GameAction);
    expect(zoneOf(g, sol)).toBe("graveyard");
    expect(zoneOf(g, id)).toBe("stack");
  });

  it("offrande : le mana coloré du permanent sacrifié réduit le même mana", () => {
    let g = newTestGame(2, 4);
    let art: string, id: string;
    [g, art] = put(g, "p1", artifact("Rubis", "{R}"));
    [g, id] = inHand(g, "p1", real("Blast-Furnace Hellkite"), 1);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = endTurn(g, "p1");
    // {7}{R}{R} moins {R} = {7}{R} : huit mana dont un rouge.
    g = mana(g, "p1", "R" + "C".repeat(7));
    g = act(g, "p1", { type: "castSpell", cardId: id, offering: art } as GameAction);
    expect(zoneOf(g, id)).toBe("stack");
  });

  it("offrande : un permanent qui n'est pas un artefact est refusé", () => {
    let g = newTestGame(2, 5);
    let b: string, id: string;
    [g, b] = put(g, "p1", bear());
    [g, id] = inHand(g, "p1", real("Blast-Furnace Hellkite"), 1);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = mana(g, "p1", "RR" + "C".repeat(7));
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, offering: b } as GameAction)).toMatch(/Offrande/);
  });
});

describe("Terror of the Peaks : les sorts adverses qui la ciblent coûtent 3 PV de plus", () => {
  const setup = (seed: number) => {
    let g = newTestGame(2, seed);
    let terror: string, bolt: string, other: string;
    [g, other] = put(g, "p1", bear());
    [g, terror] = put(g, "p1", real("Terror of the Peaks"));
    [g, bolt] = inHand(g, "p2", instant("Éclair", "{R}", "~ deals 2 damage to any target."));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = mana(g, "p2", "R");
    return { g, terror, bolt, other };
  };
  it("l'adversaire paie 3 PV de plus pour la cibler", () => {
    const { g, terror, bolt } = setup(6);
    const after = act(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: terror }] });
    expect(after.players.p2!.life).toBe(g.players.p2!.life - 3);
  });
  it("pas de PV payés quand le sort vise une autre créature", () => {
    const { g, other, bolt } = setup(7);
    const after = act(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: other }] });
    expect(after.players.p2!.life).toBe(g.players.p2!.life);
  });
  it("avec moins de 3 PV, l'adversaire ne peut pas la cibler", () => {
    let { g, terror, bolt } = setup(8);
    g = structuredClone(g);
    g.players.p2!.life = 2;
    expect(refuse(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: terror }] })).toMatch(/PV/);
  });
});

describe("Angel of Serenity", () => {
  it("exile jusqu'à trois autres créatures (champ de bataille ou cimetières), puis les rend dans la main de leur propriétaire quand elle part", () => {
    let g = newTestGame(2, 9);
    let onBf: string, inGy: string, mine: string, angel: string;
    [g, onBf] = put(g, "p2", bear("Ours adverse"));
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, inGy] = inHand(g, "p2", bear("Ours mort"), 1);
    g = act(g, "p2", { type: "moveCard", cardId: inGy, to: "graveyard", force: true });
    [g, angel] = inHand(g, "p1", real("Angel of Serenity"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: angel, to: "battlefield", force: true });
    g = settle(g, 60, () => [{ kind: "card", id: onBf }, { kind: "card", id: inGy }, { kind: "card", id: mine }]);
    if (g.stack.some((id) => g.cards[id]?.ability?.awaitingDecision)) g = settle(accept(g));
    expect(zoneOf(g, onBf)).toBe("exile");
    expect(zoneOf(g, inGy)).toBe("exile");
    expect(zoneOf(g, mine)).toBe("exile");
    // « other » : l'Ange lui-même n'est pas une cible légale ; sa propre créature peut l'être.
    expect(zoneOf(g, angel)).toBe("battlefield");
    // L'Ange quitte le champ de bataille : les cartes exilées reviennent dans la main de leur propriétaire.
    g = act(g, "p1", { type: "moveCard", cardId: angel, to: "graveyard", force: true });
    g = settle(g);
    expect(zoneOf(g, onBf)).toBe("hand");
    expect(zoneOf(g, inGy)).toBe("hand");
    expect(zoneOf(g, mine)).toBe("hand");
    expect(g.cards[onBf]!.ownerId).toBe("p2");
  });
});

describe("Drakuseth, Maw of Flames", () => {
  it("en attaquant : 4 blessures à une cible et 3 à chacune de deux autres cibles", () => {
    let g = newTestGame(2, 10);
    let dr: string, b1: string, b2: string;
    [g, dr] = put(g, "p1", real("Drakuseth, Maw of Flames"));
    [g, b1] = put(g, "p2", bear("Ours 1"));
    [g, b2] = put(g, "p2", bear("Ours 2"));
    const life = g.players.p2!.life;
    g = attackWith(g, "p1", [dr], "p2");
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }, { kind: "card", id: b1 }, { kind: "card", id: b2 }]);
    expect(zoneOf(g, b1)).toBe("graveyard");
    expect(zoneOf(g, b2)).toBe("graveyard");
    expect(g.players.p2!.life).toBe(life - 4);
  });
  it("les deux autres cibles doivent être différentes de la première et entre elles", () => {
    let g = newTestGame(2, 11);
    let dr: string, b1: string;
    [g, dr] = put(g, "p1", real("Drakuseth, Maw of Flames"));
    [g, b1] = put(g, "p2", bear("Ours 1"));
    g = attackWith(g, "p1", [dr], "p2");
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    const targets = (list: { kind: "card" | "player"; id: string }[]) => ({ type: "chooseTargets" as const, cardId: waiting.instanceId, targets: list });
    expect(refuse(g, "p1", targets([{ kind: "card", id: b1 }, { kind: "card", id: b1 }]))).toMatch(/./);
    expect(refuse(g, "p1", targets([{ kind: "player", id: "p2" }, { kind: "card", id: b1 }, { kind: "card", id: b1 }]))).toMatch(/./);
    act(g, "p1", targets([{ kind: "player", id: "p2" }, { kind: "card", id: b1 }]));
  });
});

describe("Demonlord Belzenlok", () => {
  const setLibrary = (g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] => {
    g = structuredClone(g);
    const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
    ids.forEach((id, i) => {
      g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId };
    });
    return [g, ids];
  };
  const forest = () => fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "{T}: Add {G}." });
  const spell = (name: string, cost: string) => fakeCard(name, { typeLine: "Sorcery", manaCost: cost, manaValue: mv(cost), oracleText: "" });

  it("exile jusqu'à une carte non-terrain, la met dans la main, recommence tant que sa valeur de mana est 4 ou plus, puis 1 blessure par carte", () => {
    let g = newTestGame(2, 12);
    let ids: string[], bel: string;
    [g, ids] = setLibrary(g, "p1", [forest(), spell("Gros", "{4}{B}"), forest(), forest(), spell("Petit", "{1}{B}"), spell("Suivant", "{B}")]);
    [g, bel] = inHand(g, "p1", real("Demonlord Belzenlok"), 1);
    const life = g.players.p1!.life;
    const handBefore = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: bel, to: "battlefield", force: true });
    g = settle(g);
    expect(zoneOf(g, ids[1]!)).toBe("hand");
    expect(zoneOf(g, ids[4]!)).toBe("hand");
    expect(zoneOf(g, ids[5]!)).toBe("library");
    expect([0, 2, 3].map((i) => zoneOf(g, ids[i]!))).toEqual(["exile", "exile", "exile"]);
    expect(g.players.p1!.zones.hand.length).toBe(handBefore - 1 + 2);
    expect(g.players.p1!.life).toBe(life - 2);
  });
  it("une seule carte de valeur de mana inférieure à 4 : 1 blessure, pas de répétition", () => {
    let g = newTestGame(2, 13);
    let ids: string[], bel: string;
    [g, ids] = setLibrary(g, "p1", [forest(), spell("Petit", "{1}{B}"), spell("Suivant", "{5}")]);
    [g, bel] = inHand(g, "p1", real("Demonlord Belzenlok"), 1);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "moveCard", cardId: bel, to: "battlefield", force: true });
    g = settle(g);
    expect(zoneOf(g, ids[2]!)).toBe("library");
    expect(g.players.p1!.life).toBe(life - 1);
  });
});

describe("Rakdos, Patron of Chaos", () => {
  const setup = (seed: number) => {
    let g = newTestGame(2, seed);
    let rk: string, a: string, b: string, c: string;
    [g, a] = put(g, "p2", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"));
    [g, c] = put(g, "p2", bear("Ours C"));
    [g, rk] = put(g, "p1", real("Rakdos, Patron of Chaos"));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }]);
    return { g, rk, a, b, c };
  };
  it("l'adversaire sacrifie deux permanents : pas de pioche", () => {
    let { g, a, b } = setup(14);
    const hand = g.players.p1!.zones.hand.length;
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: a });
    g = act(g, "p2", { type: "chooseReplacement", optionId: b });
    g = settle(g);
    expect(zoneOf(g, a)).toBe("graveyard");
    expect(zoneOf(g, b)).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });
  it("l'adversaire refuse : le contrôleur de Rakdos pioche deux cartes", () => {
    let { g, a } = setup(15);
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p2", { type: "chooseReplacement", optionId: "none" });
    g = settle(g);
    expect(zoneOf(g, a)).toBe("battlefield");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });
});

describe("Faith's Shield", () => {
  const play = (seed: number, life: number) => {
    let g = newTestGame(2, seed);
    let mine: string, other: string, fs: string, bolt: string;
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, other] = put(g, "p1", bear("Autre ours"));
    [g, fs] = inHand(g, "p1", real("Faith's Shield"), 1);
    [g, bolt] = inHand(g, "p2", instant("Éclair", "{R}", "~ deals 2 damage to any target."));
    g = structuredClone(g);
    g.players.p1!.life = life;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "castSpell", cardId: fs, targets: [{ kind: "card", id: mine }] });
    g = settle(g);
    if (g.replacementChoice) g = act(g, "p1", { type: "chooseReplacement", optionId: "red" });
    g = settle(g);
    return { g, mine, other, bolt };
  };
  const boltAt = (g: GameState, bolt: string, target: { kind: "card" | "player"; id: string }) => {
    g = structuredClone(g);
    g.priority = { ...g.priority!, playerId: "p2" };
    g = mana(g, "p2", "R");
    return applyAction(g, { actorId: "p2", action: { type: "castSpell", cardId: bolt, targets: [target] } });
  };
  it("à 5 PV ou moins : le joueur et chacun de ses permanents ont la protection contre la couleur choisie", () => {
    const { g, mine, other, bolt } = play(16, 5);
    expect(hasKeyword(g, g.cards[mine]!, "protection from red" as never)).toBe(true);
    expect(hasKeyword(g, g.cards[other]!, "protection from red" as never)).toBe(true);
    expect(boltAt(g, bolt, { kind: "player", id: "p1" }).ok).toBe(false);
    expect(boltAt(g, bolt, { kind: "card", id: other }).ok).toBe(false);
    expect(boltAt(g, bolt, { kind: "player", id: "p2" }).ok).toBe(true);
  });
  it("les blessures d'une source de cette couleur sont prévenues pour le joueur protégé", () => {
    let { g } = play(18, 5);
    let sweep: string;
    [g, sweep] = inHand(g, "p2", instant("Éruption", "{R}", "~ deals 2 damage to each player."));
    g = structuredClone(g);
    g.priority = { ...g.priority!, playerId: "p2" };
    g = mana(g, "p2", "R");
    g = settle(act(g, "p2", { type: "castSpell", cardId: sweep }));
    expect(g.players.p1!.life).toBe(5);
    expect(g.players.p2!.life).toBe(38);
  });
  it("à plus de 5 PV : seule la cible choisie est protégée", () => {
    const { g, mine, other, bolt } = play(17, 6);
    expect(hasKeyword(g, g.cards[mine]!, "protection from red" as never)).toBe(true);
    expect(hasKeyword(g, g.cards[other]!, "protection from red" as never)).toBe(false);
    expect(boltAt(g, bolt, { kind: "player", id: "p1" }).ok).toBe(true);
  });
});
