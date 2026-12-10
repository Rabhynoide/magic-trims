// Deck Zedruu v2 : cartes du Prompt moteur (Oracle exact dans zedruu-v2-oracle.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cardManaOptions } from "../src/reducer.js";
import { stackDecision } from "../src/bot.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder } from "./helpers.js";
import deck from "./zedruu-v2-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; colors?: string[]; keywords?: string[]; power?: string; toughness?: string };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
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
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "W", delta: 1 });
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
const creature = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", ...extra });
const legend = (name: string) => creature(name, { typeLine: "Legendary Creature — Human" });

describe("Deck Zedruu v2 : terrains", () => {
  it("Eiganjo : canalisation, 4 blessures à une créature attaquante ou bloqueuse, moins chère par légende", () => {
    expect(cardSupport(real("Eiganjo, Seat of the Empire")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let attacker: string, idle: string, eiganjo: string;
    [g, attacker] = put(g, "p1", creature("Attaquant", { toughness: "4" }));
    [g, idle] = put(g, "p1", creature("Spectateur", { toughness: "4" }), 1);
    [g, eiganjo] = inHand(g, "p2", real("Eiganjo, Seat of the Empire"));
    [g] = put(g, "p2", legend("Légende"), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
    g = resolveAll(g);
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    // Une légende : {2}{W} devient {1}{W}.
    g = mana(g, "p2", "WC");
    expect(refuse(g, "p2", { type: "activateAbility", cardId: eiganjo, index: 0, targets: [{ kind: "card", id: idle }] })).toMatch(/Cible invalide/);
    g = act(g, "p2", { type: "activateAbility", cardId: eiganjo, index: 0, targets: [{ kind: "card", id: attacker }] });
    expect(g.cards[eiganjo]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(g.cards[attacker]!.zone).toBe("graveyard");
    expect(g.cards[idle]!.zone).toBe("battlefield");
  });

  it("Sokenzan : deux Esprits 1/1 qui ont la célérité jusqu'à la fin du tour", () => {
    expect(cardSupport(real("Sokenzan, Crucible of Defiance")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let sokenzan: string;
    [g, sokenzan] = inHand(g, "p1", real("Sokenzan, Crucible of Defiance"));
    g = mana(g, "p1", "RCCC");
    g = act(g, "p1", { type: "activateAbility", cardId: sokenzan, index: 0, targets: [] });
    g = resolveAll(g);
    const spirits = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Spirit");
    expect(spirits).toHaveLength(2);
    expect(spirits.every((id) => hasKeyword(g, g.cards[id]!, "Haste"))).toBe(true);
    g = endTurn(g, "p1");
    expect(spirits.some((id) => hasKeyword(g, g.cards[id]!, "Haste"))).toBe(false);
  });

  it("City of Brass : 1 blessure à son contrôleur chaque fois qu'il devient engagé", () => {
    expect(cardSupport(real("City of Brass")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let city: string;
    [g, city] = put(g, "p1", real("City of Brass"));
    expect(cardManaOptions(g, g.cards[city]!)).toHaveLength(5);
    g = act(g, "p1", { type: "tapForMana", cardId: city, choice: 2 });
    expect(g.players.p1!.manaPool.B).toBe(1);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(39);
    // Engagé autrement que pour son mana : la capacité se déclenche aussi.
    g = act(g, "p1", { type: "setTapped", cardIds: [city], tapped: false });
    g = act(g, "p1", { type: "setTapped", cardIds: [city], tapped: true });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p2!.life).toBe(40);
  });

  it("Reflecting Pool : un type de mana que l'un de ses terrains pourrait produire", () => {
    expect(cardSupport(real("Reflecting Pool")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let pool: string;
    [g, pool] = put(g, "p1", real("Reflecting Pool"));
    // Seule, elle ne produit rien (106.7) ; deux Reflecting Pool non plus.
    expect(cardManaOptions(g, g.cards[pool]!)).toEqual([]);
    [g] = put(g, "p1", real("Reflecting Pool"), 1);
    expect(cardManaOptions(g, g.cards[pool]!)).toEqual([]);
    [g] = put(g, "p1", fakeCard("Wastes", { typeLine: "Basic Land — Wastes", oracleText: "{T}: Add {C}." }), 1);
    [g] = put(g, "p1", fakeCard("Island", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)" }), 1);
    // Un terrain adverse ne compte pas.
    [g] = put(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 0);
    expect(cardManaOptions(g, g.cards[pool]!)).toEqual([["U"], ["C"]]);
    g = act(g, "p1", { type: "tapForMana", cardId: pool, choice: 1 });
    expect(g.players.p1!.manaPool.C).toBe(1);
  });
});

describe("Deck Zedruu v2 : sorts et enchantements", () => {
  it("Ponder : remet les trois cartes du dessus dans l'ordre choisi (rien dessous), mélange facultatif, puis pioche", () => {
    expect(cardSupport(real("Ponder")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let ponder: string;
    [g, ponder] = inHand(g, "p1", real("Ponder"));
    const [a, b, c] = g.players.p1!.zones.library.slice(0, 3) as [string, string, string];
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: ponder });
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    if (g.priority?.playerId === "p2") g = act(g, "p2", { type: "passPriority" });
    expect(g.cards[ponder]!.scry).toMatchObject({ count: 3, topOnly: true, mayShuffle: true });
    expect(refuse(g, "p1", { type: "scry", cardId: ponder, top: [a, b], bottom: [c] })).toMatch(/au-dessus/);
    g = act(g, "p1", { type: "scry", cardId: ponder, top: [c, b, a], bottom: [] });
    g = resolveAll(g);
    // « Draw a card » : la carte remise en premier.
    expect(g.cards[c]!.zone).toBe("hand");
    expect(g.players.p1!.zones.library.slice(0, 2)).toEqual([b, a]);
  });

  it("Ponder : « You may shuffle » mélange la bibliothèque après le rangement", () => {
    let g = toMain(newTestGame(2));
    let ponder: string;
    [g, ponder] = inHand(g, "p1", real("Ponder"));
    const before = [...g.players.p1!.zones.library];
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: ponder });
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    if (g.priority?.playerId === "p2") g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p1", { type: "scry", cardId: ponder, top: before.slice(0, 3), bottom: [], shuffle: true });
    g = resolveAll(g);
    expect(g.log.some((l) => /mélange sa bibliothèque/.test(l.message))).toBe(true);
    expect(g.players.p1!.zones.library).toHaveLength(before.length - 1);
  });

  it("Fractured Identity : exile le permanent, chaque autre joueur que son contrôleur en crée une copie", () => {
    expect(cardSupport(real("Fractured Identity")).level).toBe("full");
    let g = toMain(newTestGame(3));
    let spell: string, victim: string;
    [g, spell] = inHand(g, "p1", real("Fractured Identity"));
    [g, victim] = put(g, "p2", creature("Grizzly", { typeLine: "Creature — Bear" }));
    g = mana(g, "p1", "WUCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("exile");
    const copies = (p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && g.cardData[g.cards[id]!.cardId]?.name === "Grizzly");
    expect(copies("p1")).toHaveLength(1);
    expect(copies("p3")).toHaveLength(1);
    expect(copies("p2")).toHaveLength(0);
  });

  it("Solemnity : aucun marqueur sur les créatures, aucun marqueur poison pour les joueurs", () => {
    expect(cardSupport(real("Solemnity")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let bear: string, spell: string, infect: string;
    [g] = put(g, "p2", real("Solemnity"));
    [g, bear] = put(g, "p1", creature("Ours"));
    [g, infect] = put(g, "p1", creature("Infecteur", { oracleText: "Infect", keywords: ["Infect"] }), 1);
    [g, spell] = inHand(g, "p1", fakeCard("Croissance", { typeLine: "Sorcery", manaCost: "{G}", oracleText: "Put a +1/+1 counter on target creature." }), 1);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(g.cards[bear]!.counters["+1/+1"] ?? 0).toBe(0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: infect, defender: "p2" }] });
    for (let i = 0; i < 10 && g.turn.step !== "main2"; i++) g = g.priority ? act(g, g.priority.playerId, { type: "passPriority" }) : act(g, "p1", { type: "nextStep" });
    expect(g.log.some((l) => /Infecteur/.test(l.message) && /inflige|blessure/.test(l.message))).toBe(true);
    expect(g.players.p2!.poison).toBe(0);
    expect(g.players.p2!.life).toBe(40);
  });

  it("Transcendence : pas de défaite à 0 PV, gagne le double de la vie perdue, perd la partie à 20 PV ou plus", () => {
    expect(cardSupport(real("Transcendence")).level).toBe("full");
    let g = toMain(newTestGame(3));
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -35 });
    [g] = put(g, "p1", real("Transcendence"));
    g = resolveAll(g);
    let drain: string;
    [g, drain] = inHand(g, "p1", fakeCard("Saignée", { typeLine: "Sorcery", manaCost: "{B}", oracleText: "You lose 5 life." }), 1);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: drain });
    g = resolveAll(g);
    // 5 → 0 : toujours en jeu ; puis la capacité rend 10 PV.
    expect(g.players.p1!.lostReason).toBeUndefined();
    expect(g.players.p1!.life).toBe(10);
    // 20 PV ou plus : déclencheur d'état, la défaite arrive à la résolution.
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: 10 });
    expect(g.stack.length).toBeGreaterThan(0);
    g = resolveAll(g);
    expect(g.players.p1!.lostReason ?? (g.players.p1!.hasConceded ? "perdu" : undefined)).toBeDefined();
  });
});

describe("Deck Zedruu v2 : contrôle et déguisement", () => {
  it("Coveted Falcon : déguisement (face cachée avec la garde {2}), retourné il donne des permanents et pioche autant", () => {
    expect(cardSupport(real("Coveted Falcon")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let falcon: string, a: string, b: string, kill: string;
    [g, falcon] = inHand(g, "p1", real("Coveted Falcon"));
    [g, a] = put(g, "p1", creature("Cadeau A"), 1);
    [g, b] = put(g, "p1", creature("Cadeau B"), 1);
    g = mana(g, "p1", "CCC");
    g = act(g, "p1", { type: "castMorph", cardId: falcon });
    g = resolveAll(g);
    expect(g.cards[falcon]!.faceDown).toBe(true);
    // La garde {2} : le sort adverse est contrecarré faute de paiement.
    [g, kill] = inHand(g, "p2", fakeCard("Meurtre", { typeLine: "Instant", manaCost: "{B}", oracleText: "Destroy target creature." }));
    g = mana(g, "p2", "B");
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: falcon }] });
    for (let i = 0; i < 20 && g.stack.length > 0; i++) {
      g = keepTriggerOrder(g);
      const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
      if (waiting) g = act(g, "p2", { type: "decideOptional", cardId: waiting.instanceId, accept: false });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[falcon]!.zone).toBe("battlefield");
    expect(g.cards[kill]!.zone).toBe("graveyard");
    // Retourné pour {1}{U} : p2 reçoit A et B, p1 pioche deux cartes.
    const hand = g.players.p1!.zones.hand.length;
    g = mana(g, "p1", "UC");
    g = act(g, "p1", { type: "turnFaceUp", cardId: falcon });
    g = keepTriggerOrder(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: trigger.instanceId, targets: [{ kind: "player", id: "p2" }, { kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.controllerId).toBe("p2");
    expect(g.cards[b]!.controllerId).toBe("p2");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });

  it("Coveted Falcon : en attaquant, reprend un permanent dont on est propriétaire", () => {
    let g = toMain(newTestGame(2));
    let falcon: string, mine: string;
    [g, falcon] = put(g, "p1", real("Coveted Falcon"));
    [g, mine] = inHand(g, "p1", creature("Prêté"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: mine, to: "battlefield", controllerId: "p2", force: true });
    expect(g.cards[mine]!.controllerId).toBe("p2");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: falcon, defender: "p2" }] });
    g = resolveAll(g);
    expect(g.cards[mine]!.controllerId).toBe("p1");
  });

  it("Khârn : attaque à chaque combat si possible", () => {
    expect(cardSupport(real("Khârn the Betrayer")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let kharn: string;
    [g, kharn] = put(g, "p1", real("Khârn the Betrayer"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [] })).toMatch(/attaque à chaque combat/);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: kharn, defender: "p2" }] });
    expect(g.combat!.attackers[kharn]).toBe("p2");
  });

  it("Khârn : les blessures sont prévenues, un adversaire en prend le contrôle et l'ancien contrôleur pioche deux cartes", () => {
    let g = toMain(newTestGame(2));
    let kharn: string, bolt: string;
    [g, kharn] = put(g, "p1", real("Khârn the Betrayer"));
    [g, bolt] = inHand(g, "p2", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "Éclair deals 3 damage to any target." }));
    g = mana(g, "p2", "R");
    const hand = g.players.p1!.zones.hand.length;
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: kharn }] });
    g = resolveAll(g);
    expect(g.cards[kharn]!.zone).toBe("battlefield");
    expect(g.cards[kharn]!.damage ?? 0).toBe(0);
    expect(g.cards[kharn]!.controllerId).toBe("p2");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });

  it("Khârn : à plusieurs adversaires, son contrôleur choisit lequel en prend le contrôle", () => {
    let g = toMain(newTestGame(3));
    let kharn: string, bolt: string;
    [g, kharn] = put(g, "p1", real("Khârn the Betrayer"));
    [g, bolt] = inHand(g, "p2", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "Éclair deals 3 damage to any target." }));
    g = mana(g, "p2", "R");
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: kharn }] });
    for (let i = 0; i < 10 && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "p3" });
    expect(g.cards[kharn]!.controllerId).toBe("p3");
  });

  it("Perplexing Chimera : échange le contrôle de la créature et du sort adverse, puis de nouvelles cibles", () => {
    expect(cardSupport(real("Perplexing Chimera")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let chimera: string, mine: string, theirs: string, kill: string;
    [g, chimera] = put(g, "p1", real("Perplexing Chimera"));
    [g, mine] = put(g, "p1", creature("Mon ours"), 1);
    [g, theirs] = put(g, "p2", creature("Son ours"), 0);
    [g, kill] = inHand(g, "p2", fakeCard("Meurtre", { typeLine: "Instant", manaCost: "{B}", oracleText: "Destroy target creature." }), 1);
    g = mana(g, "p2", "B");
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: mine }] });
    g = keepTriggerOrder(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability)!;
    for (let i = 0; i < 5 && !g.cards[trigger.instanceId]?.ability?.awaitingDecision && g.stack.includes(trigger.instanceId); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true });
    for (let i = 0; i < 5 && g.stack.includes(trigger.instanceId); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[chimera]!.controllerId).toBe("p2");
    expect(g.cards[kill]!.controllerId).toBe("p1");
    // p1 choisit la nouvelle cible du sort.
    expect(g.cards[kill]!.newTargets).toBe(true);
    g = act(g, "p1", { type: "chooseTargets", cardId: kill, targets: [{ kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.cards[mine]!.zone).toBe("battlefield");
  });

  // #574 : le sort échangé garde ses cibles si son nouveau contrôleur ne les change pas (115.7d), même devenues illégales pour lui.
  const exchangeWith = (spellCard: CardData, targetOf: "p1" | "p2") => {
    let g = toMain(newTestGame(2));
    let chimera: string, mine: string, theirs: string, spell: string;
    [g, chimera] = put(g, "p1", real("Perplexing Chimera"));
    [g, mine] = put(g, "p1", creature("Mon ours"), 1);
    [g, theirs] = put(g, "p2", creature("Son ours"), 0);
    [g, spell] = inHand(g, "p2", spellCard, 1);
    g = mana(g, "p2", "G");
    if (g.priority?.playerId === "p1") g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: targetOf === "p1" ? mine : theirs }] });
    g = keepTriggerOrder(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability)!;
    for (let i = 0; i < 5 && !g.cards[trigger.instanceId]?.ability?.awaitingDecision && g.stack.includes(trigger.instanceId); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true });
    for (let i = 0; i < 5 && g.stack.includes(trigger.instanceId); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[chimera]!.controllerId).toBe("p2");
    expect(g.cards[spell]!.controllerId).toBe("p1");
    expect(g.cards[spell]!.newTargets).toBe(true);
    return { g, spell, mine, theirs };
  };

  it("Perplexing Chimera : le nouveau contrôleur peut garder une cible devenue illégale pour lui (115.7d, #574)", () => {
    const pump = fakeCard("Croissance", { typeLine: "Instant", manaCost: "{G}", oracleText: "Put a +1/+1 counter on target creature you control." });
    let { g, spell, theirs } = exchangeWith(pump, "p2");
    // « creature you control » : Son ours n'est plus une cible légale pour p1, mais il la garde.
    const kept = stackDecision(g, "p1");
    expect(kept).toEqual({ type: "chooseTargets", cardId: spell, targets: [{ kind: "card", id: theirs }] });
    g = act(g, "p1", kept!);
    expect(g.cards[spell]!.newTargets).toBeUndefined();
    g = resolveAll(g);
    // Cible illégale à la résolution : le sort ne fait rien (608.2b).
    expect(g.cards[theirs]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("Perplexing Chimera : un sort d'Aura échangé garde ou change ce qu'il enchantera (#574)", () => {
    const aura = fakeCard("Bénédiction", { typeLine: "Enchantment — Aura", manaCost: "{G}", keywords: ["Flash"], oracleText: "Flash\nEnchant creature\nEnchanted creature gets +2/+2." });
    let { g, spell, mine } = exchangeWith(aura, "p2");
    // Une nouvelle cible légale est acceptée (avant : « Nombre de cibles invalide », l'Aura n'avait aucune cible prévue).
    g = act(g, "p1", { type: "chooseTargets", cardId: spell, targets: [{ kind: "card", id: mine }] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("battlefield");
    expect(g.cards[spell]!.controllerId).toBe("p1");
    expect(g.cards[spell]!.attachedTo).toBe(mine);
  });
});
