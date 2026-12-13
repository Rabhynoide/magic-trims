import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { characteristics } from "../src/layers.js";
import type { ManaType } from "../src/mana.js";
import { cardTypeLine } from "../src/statics.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./prismatic-delicates-oracle.json" with { type: "json" };

// Deck The Prismatic Bridge (Esika) : les neuf cartes « délicates côté règles » (remplacements, prévention, couches), avec leur texte Oracle exact.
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
    manaValue: mv((c.manaCost ?? "").split(" // ")[0]!),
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
/** Résout la pile : ordre des déclencheurs gardé, remplacements dans l'ordre proposé, cibles « up to » laissées vides, regards gardés dessus. */
function settle(g: GameState, max = 80, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id });
      continue;
    }
    if (g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count), bottom: [] });
      continue;
    }
    // Copie (« You may choose new targets for the copy ») : les mêmes cibles sont gardées.
    const copy = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copy) {
      g = act(g, copy.retargetBy ?? copy.controllerId, { type: "chooseTargets", cardId: copy.instanceId, targets: copy.targets ?? [] });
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
const bear = (name = "Ours", cost = "{1}{G}") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: cost, manaValue: mv(cost), colors: ["G"] });
const stats = (g: GameState, id: string) => creatureStats(g, g.cards[id]!);
const plus = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};
/** Le coût de mana payé en incolore pour le générique et X (X fois). */
const costPool = (cost: string, x = 0) => cost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, "C".repeat(x)).replace(/\{G\/U\}/g, "G");
const cast = (g: GameState, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}, playerId = "p1", n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data, n);
  g = mana(g, playerId, costPool(data.manaCost.split(" // ")[extra.face ?? 0]!, extra.x ?? 0));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const tokensNamed = (g: GameState, playerId: string, re: RegExp) => g.players[playerId]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && re.test(g.cardData[g.cards[id]!.cardId]?.name ?? ""));


/** Fin du tour du joueur actif, puis phase principale du suivant. */
function nextTurn(g: GameState): GameState {
  g = settle(endTurn(settle(g), g.turn.activePlayerId));
  return settle(act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" }));
}
const land = (name = "Forest") => fakeCard(name, { typeLine: `Basic Land — ${name}`, manaCost: "", manaValue: 0 });
const relic = (name = "Relique", cost = "{4}", text = "") => fakeCard(name, { typeLine: "Artifact", oracleText: text, manaCost: cost, manaValue: mv(cost) });
const creature = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], ...extra });
/** Remplace la carte n° `i` de la bibliothèque (0 = dessus). */
function libraryCard(g: GameState, playerId: string, i: number, data: CardData): string {
  const id = g.players[playerId]!.zones.library[i]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  return id;
}
const loyalty = (g: GameState, id: string) => g.cards[id]!.counters.loyalty ?? 0;
const pw = (g: GameState, playerId: string, name: string, n = 0): [GameState, string] => put(g, playerId, real(name), n);
const activate = (g: GameState, id: string, index: number, targets: { kind: "card" | "player"; id: string }[] = [], playerId = "p1") =>
  settle(act(g, playerId, { type: "activateAbility", cardId: id, index, ...(targets.length ? { targets } : {}) } as GameAction));

describe("The Prismatic Bridge : cartes délicates", () => {
  it("les neuf cartes sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => c.name);
    expect(notFull).toEqual([]);
  });
});

describe("Animations (couches 4 à 7b)", () => {
  it("Wrenn and Realmbreaker +1 : un terrain 3/3 avec la défense talismanique jusqu'au prochain tour de son lanceur", () => {
    let g = toMain(newTestGame(2));
    let wrenn: string, forest: string;
    [g, wrenn] = pw(g, "p1", "Wrenn and Realmbreaker");
    [g, forest] = put(g, "p1", land(), 1);
    g = activate(g, wrenn, 0, [card(forest)]);
    expect(stats(g, forest)).toMatchObject({ power: 3, toughness: 3 });
    expect(hasKeyword(g, g.cards[forest]!, "Hexproof")).toBe(true);
    expect(cardTypeLine(g, g.cards[forest]!)).toMatch(/Land/);
    g = nextTurn(g); // tour de p2 : toujours une créature
    expect(hasKeyword(g, g.cards[forest]!, "Vigilance")).toBe(true);
    expect(cardTypeLine(g, g.cards[forest]!)).toMatch(/Creature/);
    g = nextTurn(g); // retour de p1 : fin de l'effet
    expect(cardTypeLine(g, g.cards[forest]!)).not.toMatch(/Creature/);
    expect(hasKeyword(g, g.cards[forest]!, "Hexproof")).toBe(false);
  });
  it("Nissa, Who Shakes the World +1 : trois marqueurs, dégagé, Élémental 0/0 avec la célérité, pour toujours", () => {
    let g = toMain(newTestGame(2));
    let nissa: string, forest: string;
    [g, nissa] = pw(g, "p1", "Nissa, Who Shakes the World");
    [g, forest] = put(g, "p1", land(), 1);
    g.cards[forest]!.tapped = true;
    g = activate(g, nissa, 0, [card(forest)]);
    expect(g.cards[forest]!.tapped).toBe(false);
    expect(plus(g, forest)).toBe(3);
    expect(stats(g, forest)).toMatchObject({ power: 3, toughness: 3 });
    g = nextTurn(nextTurn(g));
    expect(hasKeyword(g, g.cards[forest]!, "Haste")).toBe(true);
    expect(cardTypeLine(g, g.cards[forest]!)).toMatch(/Creature/);
    expect(cardTypeLine(g, g.cards[forest]!)).toMatch(/Land/);
  });
  it("Oko, Thief of Crowns +1 : Élan vert 3/3 sans capacités, pour toujours, qui garde son type artefact", () => {
    let g = toMain(newTestGame(2));
    let oko: string, golem: string;
    [g, oko] = pw(g, "p1", "Oko, Thief of Crowns");
    [g, golem] = put(g, "p2", fakeCard("Golem volant", { typeLine: "Artifact Creature — Golem", oracleText: "Flying", power: "5", toughness: "5", manaCost: "{5}", manaValue: 5, keywords: ["Flying"] }));
    g = activate(g, oko, 1, [card(golem)]);
    const st = characteristics(g, g.cards[golem]!);
    expect(st).toMatchObject({ power: 3, toughness: 3, colors: ["G"] });
    expect(st.subtypes).toEqual(["Elk"]);
    expect(st.types).toContain("Artifact");
    expect(hasKeyword(g, g.cards[golem]!, "Flying")).toBe(false);
    g = nextTurn(nextTurn(g));
    expect(stats(g, golem)).toMatchObject({ power: 3, toughness: 3 });
  });
  it("Karn, the Great Creator +1 : un artefact non-créature devient une créature de valeur de mana / valeur de mana jusqu'au prochain tour", () => {
    let g = toMain(newTestGame(2));
    let karn: string, r: string;
    [g, karn] = pw(g, "p1", "Karn, the Great Creator");
    [g, r] = put(g, "p2", relic(), 1);
    g = activate(g, karn, 0, [card(r)]);
    expect(stats(g, r)).toMatchObject({ power: 4, toughness: 4 });
    g = nextTurn(g);
    expect(cardTypeLine(g, g.cards[r]!)).toMatch(/Artifact Creature/);
    g = nextTurn(g);
    expect(cardTypeLine(g, g.cards[r]!)).not.toMatch(/Creature/);
  });
  it("Karn, the Great Creator : les capacités activées des artefacts adverses ne peuvent pas être activées", () => {
    let g = toMain(newTestGame(2));
    let r: string;
    [g] = pw(g, "p1", "Karn, the Great Creator");
    [g, r] = put(g, "p2", relic("Pierre adverse", "{1}", "{1}, {T}: Draw a card."), 1);
    g = nextTurn(g);
    g = mana(g, "p2", "C");
    expect(refuse(g, "p2", { type: "activateAbility", cardId: r, index: 0 } as GameAction)).toMatch(/capacit/);
  });
  it("Grist, the Hunger Tide : une créature Insecte 1/1 hors du champ de bataille, un planeswalker seulement dessus", () => {
    let g = toMain(newTestGame(2));
    let grist: string;
    [g, grist] = inHand(g, "p1", real("Grist, the Hunger Tide"));
    expect(cardTypeLine(g, g.cards[grist]!)).toMatch(/Creature/);
    expect(cardTypeLine(g, g.cards[grist]!)).toMatch(/Insect/);
    g = act(g, "p1", { type: "moveCard", cardId: grist, to: "battlefield", force: true });
    expect(cardTypeLine(g, g.cards[grist]!)).not.toMatch(/Creature/);
  });
});

describe("Grist, Tevesh Szat, Liliana : boucles et sacrifices", () => {
  it("Grist +1 : recommence tant qu'une carte d'Insecte est meulée (un autre Grist compte), un marqueur de loyauté de plus à chaque fois", () => {
    let g = toMain(newTestGame(2));
    let grist: string;
    [g, grist] = pw(g, "p1", "Grist, the Hunger Tide");
    libraryCard(g, "p1", 0, creature("Scarabée", { typeLine: "Creature — Insect" }));
    libraryCard(g, "p1", 1, real("Grist, the Hunger Tide"));
    libraryCard(g, "p1", 2, land());
    const before = loyalty(g, grist);
    g = activate(g, grist, 0);
    const insects = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(insects).toHaveLength(3);
    expect(loyalty(g, grist)).toBe(before + 1 + 2);
  });
  it("Tevesh Szat +1 : sacrifier une autre créature fait piocher deux cartes, trois si c'était un commandant", () => {
    let g = toMain(newTestGame(2));
    let tevesh: string, ours: string;
    [g, tevesh] = pw(g, "p1", "Tevesh Szat, Doom of Fools");
    [g, ours] = put(g, "p1", creature("Ours"), 1);
    g.cards[ours]!.isCommander = true;
    const hand = g.players.p1!.zones.hand.length;
    g = activate(g, tevesh, 1);
    expect(g.cards[ours]?.zone).not.toBe("battlefield");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
  });
  it("Tevesh Szat +1 : sans autre créature ni planeswalker à sacrifier, pas de pioche", () => {
    let g = toMain(newTestGame(2));
    let tevesh: string;
    [g, tevesh] = pw(g, "p1", "Tevesh Szat, Doom of Fools");
    const hand = g.players.p1!.zones.hand.length;
    g = activate(g, tevesh, 1);
    expect(g.cards[tevesh]!.zone).toBe("battlefield");
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });
  it("Tevesh Szat −10 : les commandants de la zone de commandement arrivent sous son contrôle", () => {
    let g = toMain(newTestGame(2));
    let tevesh: string, cmd: string;
    [g, tevesh] = pw(g, "p1", "Tevesh Szat, Doom of Fools");
    g.cards[tevesh]!.counters.loyalty = 10;
    [g, cmd] = inHand(g, "p2", creature("Commandant adverse", { typeLine: "Legendary Creature — Elf" }));
    g.players.p2!.zones.hand = g.players.p2!.zones.hand.filter((id) => id !== cmd);
    g.players.p2!.zones.command.push(cmd);
    g.cards[cmd]!.zone = "command";
    g.cards[cmd]!.isCommander = true;
    g = activate(g, tevesh, 2);
    const now = Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === "Commandant adverse")!;
    expect(now).toBeDefined();
    expect(now.controllerId).toBe("p1");
    expect(now.ownerId).toBe("p2");
  });
  it("Liliana, Dreadhorde General −9 : chaque adversaire garde un permanent de chaque type et sacrifie le reste", () => {
    let g = toMain(newTestGame(2));
    let lili: string, a: string, b: string, l: string;
    [g, lili] = pw(g, "p1", "Liliana, Dreadhorde General");
    g.cards[lili]!.counters.loyalty = 9;
    [g, a] = put(g, "p2", creature("Ours A"));
    [g, b] = put(g, "p2", creature("Ours B"), 1);
    [g, l] = put(g, "p2", land(), 2);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: lili, index: 2 }));
    g = settle(choose(g, [b]));
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[l]!.zone).toBe("battlefield");
    expect(g.cards[a]?.zone).not.toBe("battlefield");
  });
});

describe("Remplacements et prévention", () => {
  it("Vorinclex : les marqueurs que je mets sont doublés (loyauté d'arrivée et coût +N compris)", () => {
    let g = toMain(newTestGame(2));
    let lili: string, ours: string;
    [g] = put(g, "p1", real("Vorinclex, Monstrous Raider"));
    [g, lili] = pw(g, "p1", "Liliana, Dreadhorde General", 1);
    expect(loyalty(g, lili)).toBe(12);
    g = activate(g, lili, 0);
    expect(loyalty(g, lili)).toBe(14);
    [g, ours] = put(g, "p2", creature("Ours"));
    const grow = fakeCard("Croissance", { typeLine: "Instant", oracleText: "Put a +1/+1 counter on target creature.", manaCost: "{G}", manaValue: 1, colors: ["G"] });
    [g] = cast(g, grow, { targets: [card(ours)] } as Partial<Extract<GameAction, { type: "castSpell" }>>, "p1", 2);
    g = settle(g);
    expect(plus(g, ours)).toBe(2);
  });
  it("Vorinclex : un adversaire met moitié moins de marqueurs, arrondi à l'inférieur", () => {
    let g = toMain(newTestGame(2));
    let oko: string;
    [g] = put(g, "p1", real("Vorinclex, Monstrous Raider"));
    [g, oko] = pw(g, "p2", "Oko, Thief of Crowns", 1);
    expect(loyalty(g, oko)).toBe(2);
    g = nextTurn(g);
    g = activate(g, oko, 0, [], "p2"); // +2 : la moitié, 1 marqueur
    expect(loyalty(g, oko)).toBe(3);
  });
  it("Djeru, With Eyes Open : chaque source inflige 1 blessure de moins à mes planeswalkers", () => {
    let g = toMain(newTestGame(2));
    let lili: string;
    [g] = put(g, "p1", real("Djeru, With Eyes Open"));
    g = settle(g);
    const asking = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (asking) g = settle(act(g, "p1", { type: "decideOptional", cardId: asking, accept: false }));
    [g, lili] = pw(g, "p1", "Liliana, Dreadhorde General", 1);
    g = nextTurn(g);
    const choc = fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 3 damage to any target.", manaCost: "{R}", manaValue: 1, colors: ["R"] });
    [g] = cast(g, choc, { targets: [card(lili)] } as Partial<Extract<GameAction, { type: "castSpell" }>>, "p2");
    g = settle(g);
    expect(loyalty(g, lili)).toBe(6 - 2);
  });
});

describe("Nissa −8, Karn −2", () => {
  it("Nissa −8 : emblème « Lands you control have indestructible. » et Forêts mises engagées", () => {
    let g = toMain(newTestGame(2));
    let nissa: string;
    [g, nissa] = pw(g, "p1", "Nissa, Who Shakes the World");
    g.cards[nissa]!.counters.loyalty = 8;
    const f1 = libraryCard(g, "p1", 3, land());
    const f2 = libraryCard(g, "p1", 7, land());
    g = settle(act(g, "p1", { type: "activateAbility", cardId: nissa, index: 1 }));
    if (pending(g)) g = settle(choose(g, [f1, f2]));
    for (const id of [f1, f2]) {
      const now = Object.values(g.cards).find((c) => c.zone === "battlefield" && c.cardId === g.cards[id]?.cardId) ?? g.cards[id];
      expect(now?.zone).toBe("battlefield");
      expect(now?.tapped).toBe(true);
      expect(hasKeyword(g, now!, "Indestructible")).toBe(true);
    }
  });
  it("Karn −2 : une carte d'artefact à moi, face visible en exil, revient dans ma main", () => {
    let g = toMain(newTestGame(2));
    let karn: string, r: string;
    [g, karn] = pw(g, "p1", "Karn, the Great Creator");
    [g, r] = inHand(g, "p1", relic(), 1);
    g = act(g, "p1", { type: "moveCard", cardId: r, to: "exile", force: true });
    g = settle(act(g, "p1", { type: "activateAbility", cardId: karn, index: 1 }));
    const names = g.players.p1!.zones.hand.map((id) => g.cardData[g.cards[id]!.cardId]?.name);
    expect(names).toContain("Relique");
  });
});

describe("Sacrifice facultatif : « Otherwise »", () => {
  it("Giant Opportunity : sans deux Nourritures, trois jetons Nourriture", () => {
    let g = toMain(newTestGame(2));
    const opp = fakeCard("Giant Opportunity", { typeLine: "Sorcery", oracleText: "You may sacrifice two Foods. If you do, create a 7/7 green Giant creature token. Otherwise, create three Food tokens.", manaCost: "{2}{G}", manaValue: 3, colors: ["G"] });
    [g] = cast(g, opp);
    g = settle(g);
    expect(tokensNamed(g, "p1", /Food/)).toHaveLength(3);
    expect(tokensNamed(g, "p1", /Giant/)).toHaveLength(0);
  });
});
