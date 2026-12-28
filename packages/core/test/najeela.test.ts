import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { abilitiesOfCard } from "../src/triggers.js";
import { coupNuisible } from "../src/ia/bot-test.js";
import deck from "./najeela-oracle.json" with { type: "json" };

// Deck Najeela, the Blade-Blossom : les 15 cartes ajoutées (Oracle exact de Scryfall), lecture et comportement.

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
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.newTargets || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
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
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const player = (id: string) => ({ kind: "player" as const, id });
const bear = (name = "Ours", subtype = "Bear") => fakeCard(name, { typeLine: `Creature — ${subtype}`, power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] });
const blue = (name = "Esprit bleu") => fakeCard(name, { typeLine: "Creature — Spirit", power: "1", toughness: "1", manaCost: "{U}", manaValue: 1, colors: ["U"] });
const land = (name = "Montagne") => fakeCard(name, { typeLine: "Basic Land — Mountain", oracleText: "{T}: Add {R}." });
const eclair = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "~ deals 2 damage to any target." });
const cout = (data: CardData) => data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, "");
const cast = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}, n = 0, plus = ""): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data, n);
  g = mana(g, playerId, cout(data) + plus);
  return [act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction), id];
};
/** Répond à la question posée pendant une résolution, par l'identifiant ou le libellé de l'option. */
const reply = (g: GameState, playerId: string, option: string | RegExp) => {
  const q = g.replacementChoice!;
  expect(q?.playerId).toBe(playerId);
  const o = q.options.find((x) => (typeof option === "string" ? x.id === option : option.test(x.label)))!;
  expect(o).toBeTruthy();
  return settle(act(g, playerId, { type: "chooseReplacement", optionId: o.id }));
};
const accept = (g: GameState, yes = true) => {
  const d = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  expect(d).toBeTruthy();
  return settle(act(g, d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: yes }));
};
const field = (g: GameState, playerId: string, name: string) => g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => g.cardData[c.cardId]!.name === name);
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
const abilityIndex = (g: GameState, id: string, re: RegExp) => abilitiesOfCard(g, g.cards[id]!).activated.findIndex((a) => re.test(a.text));
const attackWith = (g: GameState, playerId: string, ids: string[], defender: string) => {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
};
const names = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);

describe("Najeela : support", () => {
  it("les 15 cartes sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
    expect((deck as OracleCard[]).length).toBe(15);
  });
});

describe("Najeela, the Blade-Blossom", () => {
  it("le contrôleur du Guerrier attaquant reçoit le jeton engagé et attaquant, si Najeela l'accepte", () => {
    let g = toMain(newTestGame(2));
    let w: string;
    [g] = put(g, "p2", real("Najeela, the Blade-Blossom"));
    [g, w] = put(g, "p1", bear("Guerrier", "Warrior"));
    // Attaquante de p1 : p2, qui contrôle Najeela, décide ; le jeton est à p1 (« its controller »).
    g = settle(attackWith(g, "p1", [w], "p2"));
    expect(g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!.controllerId).toBe("p2");
    g = accept(g);
    const jetons = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
    expect(jetons).toHaveLength(1);
    expect(jetons[0]!.tapped).toBe(true);
    expect(g.combat!.attackers[jetons[0]!.instanceId]).toBe("p2");
    expect(currentTypeLine(g, jetons[0]!)).toMatch(/Warrior/);
    expect(g.players.p2!.zones.battlefield.some((id) => g.cards[id]!.isToken)).toBe(false);
  });
  it("sa capacité ne s'active que pendant le combat : attaquants dégagés, mots-clés, combat de plus", () => {
    let g = toMain(newTestGame(2));
    let n: string;
    [g, n] = put(g, "p1", real("Najeela, the Blade-Blossom"));
    const index = abilityIndex(g, n, /Untap all attacking/);
    g = mana(g, "p1", "WUBRG");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: n, index })).toMatch(/pendant le combat/);
    g = accept(settle(attackWith(g, "p1", [n], "p2")), false);
    g = mana(g, "p1", "WUBRG");
    expect(g.cards[n]!.tapped).toBe(true);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: n, index }));
    expect(g.cards[n]!.tapped).toBe(false);
    expect((["Trample", "Lifelink", "Haste"] as const).map((k) => hasKeyword(g, g.cards[n]!, k))).toEqual([true, true, true]);
    expect(g.turn.extraPhases).toContain("combat");
  });
  it("Revenge of Ravens : « that creature's controller » est l'attaquant, pas le joueur attaqué", () => {
    let g = toMain(newTestGame(2));
    let w: string;
    [g] = put(g, "p2", fakeCard("Vengeance", { typeLine: "Enchantment", oracleText: "Whenever a creature attacks you or a planeswalker you control, that creature's controller loses 1 life and you gain 1 life." }));
    [g, w] = put(g, "p1", bear());
    const [a, b] = [g.players.p1!.life, g.players.p2!.life];
    g = settle(attackWith(g, "p1", [w], "p2"));
    expect([g.players.p1!.life, g.players.p2!.life]).toEqual([a - 1, b + 1]);
  });
});

describe("Interdictions de lancer", () => {
  it("Silence : les adversaires ne lancent plus rien ce tour, son contrôleur si ; fini au tour suivant", () => {
    let g = toMain(newTestGame(3));
    [g] = cast(g, "p1", real("Silence"));
    g = settle(g);
    let id: string;
    [g, id] = inHand(g, "p2", eclair);
    g = mana(g, "p2", "R");
    // p1 lance un sort : p2 ne peut pas répondre.
    [g] = cast(g, "p1", bear(), {}, 1);
    g = act(g, "p1", { type: "passPriority" });
    expect(refuse(g, "p2", { type: "castSpell", cardId: id, targets: [player("p1")] })).toMatch(/Silence : tu ne peux pas lancer/);
    g = endTurn(settle(g), "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = mana(g, "p2", "R");
    act(g, "p2", { type: "castSpell", cardId: id, targets: [player("p1")] });
  });
  it("Ranger-Captain of Eos : seulement les sorts non-créature", () => {
    let g = toMain(newTestGame(2));
    let r: string, e: string, f: string;
    [g, r] = put(g, "p1", real("Ranger-Captain of Eos"));
    g = accept(settle(g), false);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: r, index: abilityIndex(g, r, /noncreature spells/) }));
    expect(zone(g, r)).toBe("graveyard");
    [g, e] = inHand(g, "p2", eclair);
    [g, f] = inHand(g, "p2", fakeCard("Éclaireur", { typeLine: "Creature — Scout", power: "1", toughness: "1", manaCost: "{G}", manaValue: 1, oracleText: "Flash", keywords: ["Flash"] }), 1);
    g = mana(g, "p2", "RG");
    [g] = cast(g, "p1", bear(), {}, 1);
    g = act(g, "p1", { type: "passPriority" });
    expect(refuse(g, "p2", { type: "castSpell", cardId: e, targets: [player("p1")] })).toMatch(/Ranger-Captain of Eos : tu ne peux pas lancer/);
    act(g, "p2", { type: "castSpell", cardId: f });
  });
});

describe("Red Elemental Blast, Mindbreak Trap", () => {
  it("Red Elemental Blast contrecarre un sort bleu, pas un autre", () => {
    let g = toMain(newTestGame(2));
    let b: string, v: string;
    [g, v] = cast(g, "p1", bear());
    g = act(g, "p1", { type: "passPriority" });
    let r: string;
    [g, r] = inHand(g, "p2", real("Red Elemental Blast"));
    g = mana(g, "p2", "R");
    expect(refuse(g, "p2", { type: "castSpell", cardId: r, modes: [0], targets: [card(v)] } as GameAction)).toBeTruthy();
    g = settle(g);
    [g, b] = cast(g, "p1", blue(), {}, 1);
    g = act(g, "p1", { type: "passPriority" });
    g = settle(act(mana(g, "p2", "R"), "p2", { type: "castSpell", cardId: r, modes: [0], targets: [card(b)] } as GameAction));
    expect(zone(g, b)).toBe("graveyard");
  });
  it("Mindbreak Trap exile tous les sorts ciblés, même ceux qui ne peuvent pas être contrecarrés", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = cast(g, "p1", eclair, { targets: [player("p2")] });
    [g, b] = cast(g, "p1", fakeCard("Têtu", { typeLine: "Instant", manaCost: "{G}", manaValue: 1, oracleText: "This spell can't be countered.\nDraw a card." }), {}, 1);
    g = act(g, "p1", { type: "passPriority" });
    let t: string;
    [g, t] = cast(g, "p2", real("Mindbreak Trap"), { targets: [card(a), card(b)] });
    const pv = g.players.p2!.life;
    g = settle(g);
    expect([a, b, t].map((id) => zone(g, id))).toEqual(["exile", "exile", "graveyard"]);
    expect(g.players.p2!.life).toBe(pv);
  });
});

describe("Final Fortune, Warrior's Oath", () => {
  it("un tour de plus, puis la partie est perdue à l'étape de fin de ce tour-là seulement", () => {
    let g = toMain(newTestGame(3));
    [g] = cast(g, "p1", real("Warrior's Oath"));
    g = settle(g);
    g = endTurn(g, "p1");
    // L'étape de fin du tour en cours ne fait rien.
    expect(g.players.p1!.hasConceded).toBeFalsy();
    expect(g.turn.activePlayerId).toBe("p1");
    g = act(g, "p1", { type: "nextStep", to: "end" });
    expect(g.stack.map((id) => g.cards[id]!.ability?.text)).toEqual([expect.stringMatching(/you lose the game/)]);
    g = settle(g);
    expect(g.players.p1!.hasConceded).toBe(true);
    expect(g.delayedTriggers).toBeUndefined();
  });
  it("si le tour supplémentaire est sauté, la partie n'est pas perdue", () => {
    let g = toMain(newTestGame(3));
    [g] = cast(g, "p1", real("Final Fortune"));
    g = structuredClone(settle(g));
    expect(g.delayedTriggers).toHaveLength(1);
    g.players.p1!.skipTurns = 1;
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.delayedTriggers).toBeUndefined();
  });
  it("le bot de test ne la lance pas", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Final Fortune"));
    expect(coupNuisible(g, "p1", { type: "castSpell", cardId: id } as GameAction as never, 0)).toBe(true);
  });
});

describe("Intuition", () => {
  it("l'adversaire ciblé choisit la carte qui va en main, les autres vont au cimetière", () => {
    let g = toMain(newTestGame(3));
    g = structuredClone(g);
    const [x, y, z] = g.players.p1!.zones.library.slice(5, 8) as [string, string, string];
    for (const [id, nom] of [[x, "Un"], [y, "Deux"], [z, "Trois"]] as const) g.cardData[g.cards[id]!.cardId] = { ...bear(nom), id: g.cards[id]!.cardId };
    [g] = cast(g, "p1", real("Intuition"), { targets: [player("p3")] });
    g = settle(g);
    // 701.23d : trois cartes à trouver, sans pouvoir s'arrêter avant.
    expect(g.replacementChoice!.options.some((o) => o.id === "stop")).toBe(false);
    for (const id of [x, y, z]) g = reply(g, "p1", id);
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual([x, y, z].sort());
    g = reply(g, "p3", y);
    expect([x, y, z].map((id) => zone(g, id))).toEqual(["graveyard", "hand", "graveyard"]);
  });
});

describe("Lion's Eye Diamond", () => {
  it("défausse la main et se sacrifie pour trois manas, avec la priorité seulement", () => {
    let g = toMain(newTestGame(2));
    let l: string;
    [g, l] = put(g, "p1", real("Lion's Eye Diamond"));
    const index = abilityIndex(g, l, /three mana/);
    let h = act(g, "p1", { type: "activateAbility", cardId: l, index, color: "B" } as GameAction);
    expect(h.players.p1!.zones.hand).toHaveLength(0);
    expect(h.players.p1!.manaPool.B).toBe(3);
    expect(zone(h, l)).toBe("graveyard");
    // Un sort est sur la pile et p2 a la priorité : p1 doit attendre (« Activate only as an instant »).
    [h] = cast(g, "p1", eclair, { targets: [player("p2")] });
    h = act(h, "p1", { type: "passPriority" });
    expect(refuse(h, "p1", { type: "activateAbility", cardId: l, index, color: "B" } as GameAction)).toMatch(/priorité/);
  });
});

describe("Derevi, Empyrial Tactician", () => {
  it("arrive depuis la zone de commandement, sans être lancée ni taxée", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    const id = g.players.p1!.zones.command[0]!;
    const cardId = g.cards[id]!.cardId;
    g.cardData[cardId] = { ...real("Derevi, Empyrial Tactician"), id: cardId };
    const taxe = JSON.stringify(g.players.p1!.commanderCasts ?? null);
    g = mana(g, "p1", "CGWU");
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: abilityIndex(g, id, /command zone/) });
    // 113.6b : une capacité sur la pile ; la carte reste dans la zone de commandement jusqu'à la résolution.
    expect(zone(g, id)).toBe("command");
    for (let i = 0; i < 4 && zone(g, id) === "command"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(field(g, "p1", "Derevi, Empyrial Tactician")).toHaveLength(1);
    expect(JSON.stringify(g.players.p1!.commanderCasts ?? null)).toBe(taxe);
    expect(refuse(mana(g, "p1", "CGWU"), "p1", { type: "activateAbility", cardId: id, index: abilityIndex(g, id, /command zone/) })).toMatch(/zone de commandement/);
  });
});

describe("Samut, The Cabbage Merchant, Starting Town", () => {
  it("Samut : une carte pour la créature arrivée ce tour, rien pour l'autre", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g] = put(g, "p1", real("Samut, Vizier of Naktamun"), 0);
    [g, a] = put(g, "p1", bear("Nouvelle"), 1);
    [g, b] = put(g, "p1", bear("Ancienne"), 2);
    g = structuredClone(g);
    g.cards[b]!.enteredTurn = g.turn.number - 1;
    const main = g.players.p1!.zones.hand.length;
    g = attackWith(g, "p1", [a, b], "p2");
    g = settle(advanceUntil(g, (s) => s.turn.step === "combatDamage" || s.turn.step === "endCombat"));
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });
  it("The Cabbage Merchant : blessé au combat, son contrôleur sacrifie un jeton Food", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = put(g, "p2", real("The Cabbage Merchant"));
    [g] = cast(g, "p1", fakeCard("Pique-nique", { typeLine: "Sorcery", manaCost: "{G}", manaValue: 1, oracleText: "Target player creates two Food tokens." }), { targets: [player("p2")] });
    g = settle(g);
    const food = () => g.players.p2!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length;
    const avant = food();
    expect(avant).toBeGreaterThanOrEqual(2);
    [g, a] = put(g, "p1", bear(), 1);
    g = attackWith(g, "p1", [a], "p2");
    g = settle(advanceUntil(g, (s) => s.turn.step === "combatDamage" || s.turn.step === "endCombat"));
    const q = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (q) g = settle(act(g, "p2", { type: "chooseCards", cardId: q.instanceId, cardIds: [q.cardChoice!.options[0]!] }));
    expect(food()).toBe(avant - 1);
  });
  it("Starting Town : dégagé pendant ses trois premiers tours, engagé hors de son tour et au quatrième", () => {
    let g = toMain(newTestGame(2));
    const arrive = (s: GameState) => {
      const [h, id] = put(s, "p1", real("Starting Town"));
      return !!h.cards[id]!.tapped;
    };
    const vus: boolean[] = [];
    for (let t = 1; t <= 4; t++) {
      vus.push(arrive(g));
      g = endTurn(settle(g), "p1");
      if (t === 1) expect(arrive(g)).toBe(true);
      g = endTurn(settle(g), "p2");
    }
    expect(vus).toEqual([false, false, false, true]);
  });
});

describe("Mockingbird", () => {
  it("ne copie qu'une créature de valeur au plus égale au mana dépensé ; Oiseau avec le vol en plus", () => {
    let g = toMain(newTestGame(2));
    let ours: string, geant: string, m: string;
    [g, ours] = put(g, "p2", bear());
    [g, geant] = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", power: "5", toughness: "5", manaCost: "{4}{R}", manaValue: 5 }), 1);
    [g, m] = cast(g, "p1", real("Mockingbird"), { x: 1 }, 0, "C");
    g = settle(g);
    const q = g.cards[m]!.cardChoice!;
    expect(q.options).toContain(ours);
    expect(q.options).not.toContain(geant);
    g = settle(act(g, "p1", { type: "chooseCards", cardId: m, cardIds: [ours] }));
    expect(currentTypeLine(g, g.cards[m]!)).toMatch(/Bird/);
    expect(currentTypeLine(g, g.cards[m]!)).toMatch(/Bear/);
    expect(hasKeyword(g, g.cards[m]!, "Flying")).toBe(true);
    expect(creatureStats(g, g.cards[m]!).power).toBe(2);
  });
  it("mise en jeu sans être lancée : aucun mana dépensé, seules les valeurs 0 conviennent", () => {
    let g = toMain(newTestGame(2));
    let m: string;
    [g] = put(g, "p2", bear());
    [g, m] = put(g, "p1", real("Mockingbird"));
    expect(g.replacementChoice).toBeFalsy();
    expect(names(g, [m])).toEqual(["Mockingbird"]);
  });
});

describe("Chain of Vapor et sa famille", () => {
  it("le contrôleur du permanent renvoyé sacrifie un terrain, copie le sort et choisit une autre cible", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string, t: string;
    [g, a] = put(g, "p2", bear("Ours de p2"), 0);
    [g, t] = put(g, "p2", land(), 1);
    [g, b] = put(g, "p1", bear("Ours de p1"), 1);
    [g] = cast(g, "p1", real("Chain of Vapor"), { targets: [card(a)] });
    g = reply(settle(g), "p2", "yes");
    g = reply(g, "p2", "oui");
    expect([a, t].map((id) => zone(g, id))).toEqual(["hand", "graveyard"]);
    const copie = g.stack.map((id) => g.cards[id]!).find((c) => c.spellCopy)!;
    expect(copie.controllerId).toBe("p2");
    g = act(g, "p2", { type: "chooseTargets", cardId: copie.instanceId, targets: [card(b)] });
    g = settle(g);
    expect(zone(g, b)).toBe("hand");
    // p1 n'a pas de terrain : la chaîne s'arrête sans question.
    expect(g.replacementChoice).toBeFalsy();
    expect(g.stack).toHaveLength(0);
  });
  it("refuser de sacrifier : pas de copie", () => {
    let g = toMain(newTestGame(2));
    let a: string, t: string;
    [g, a] = put(g, "p2", bear(), 0);
    [g, t] = put(g, "p2", land(), 1);
    [g] = cast(g, "p1", real("Chain of Vapor"), { targets: [card(a)] });
    g = reply(settle(g), "p2", "no");
    expect(zone(g, t)).toBe("battlefield");
    expect(g.stack).toHaveLength(0);
  });
  it("Chain Lightning : le joueur touché paie {R}{R} pour copier", () => {
    let g = toMain(newTestGame(2));
    const chaine = fakeCard("Chaîne", { typeLine: "Sorcery", manaCost: "{R}", manaValue: 1, oracleText: "~ deals 3 damage to any target. Then that player or that permanent's controller may pay {R}{R}. If the player does, they may copy this spell and may choose a new target for that copy." });
    [g] = put(g, "p2", land(), 0);
    [g] = put(g, "p2", land(), 1);
    const [a, b] = [g.players.p1!.life, g.players.p2!.life];
    [g] = cast(g, "p1", chaine, { targets: [player("p2")] });
    g = reply(settle(g), "p2", "yes");
    g = reply(g, "p2", "oui");
    const copie = g.stack.map((id) => g.cards[id]!).find((c) => c.spellCopy)!;
    g = act(g, "p2", { type: "chooseTargets", cardId: copie.instanceId, targets: [player("p1")] });
    g = settle(g);
    expect(field(g, "p2", "Montagne").every((c) => c.tapped)).toBe(true);
    expect([g.players.p1!.life, g.players.p2!.life]).toEqual([a - 3, b - 3]);
  });
});
