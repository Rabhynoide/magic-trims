import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./sefris-oracle.json" with { type: "json" };

// Deck Sefris of the Hidden Ways (groupe « simples ») : les 12 cartes, texte Oracle exact (`sefris-oracle.json`).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; faces?: { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string }[] };
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...(c.faces ? { faces: c.faces.map((f) => ({ ...f, oracleText: f.oracleText ?? "", manaCost: f.manaCost ?? "" })) } : {}), ...extra } as Partial<CardData>);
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
/** Résout la pile ; s'arrête sur un choix en attente (cartes, décision, lancer gratuit, remplacement). */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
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
/** Résout tout ce qui attend (pile, choix de cartes : les premières options) jusqu'à une pile vide. */
function clear(g: GameState): GameState {
  for (let i = 0; i < 30; i++) {
    g = settle(g);
    const c = g.stack.map((id) => g.cards[id]!).find((x) => x.cardChoice);
    if (!c) {
      if (g.stack.length === 0) return g;
      const d = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision);
      if (d) g = act(g, d.ability!.decider ?? d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: false });
      else if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id });
      else return g;
      continue;
    }
    g = act(g, c.cardChoice!.playerId ?? c.controllerId, { type: "chooseCards", cardId: c.instanceId, cardIds: c.cardChoice!.options.slice(0, c.cardChoice!.min) });
  }
  return g;
}
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours", type = "Creature — Bear", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: type, power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, ...extra });
const pt = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const zoneOf = (g: GameState, id: string) => g.cards[id]!.zone;

const CARDS = ["Sefris of the Hidden Ways", "Plaguecrafter", "Linvala, Shield of Sea Gate", "Rilsa Rael, Kingpin", "Vohar, Vodalian Desecrator", "Malcolm, Alluring Scoundrel", "Toxrill, the Corrosive", "Buried Alive", "Abdel Adrian, Gorion's Ward", "Rona, Herald of Invasion // Rona, Tolarian Obliterator", "Boromir, Warden of the Tower", "Dance of the Dead"];

describe("Sefris of the Hidden Ways : cartes simples", () => {
  it("les 12 cartes sont entièrement gérées", () => {
    for (const name of CARDS) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Plaguecrafter : chaque joueur sacrifie une créature ou un planeswalker, celui qui ne peut pas défausse une carte", () => {
    let g = toMain(newTestGame(2));
    let ours: string, crafter: string;
    [g, ours] = put(g, "p1", bear("Ours"));
    [g, crafter] = inHand(g, "p1", real("Plaguecrafter", { power: "3", toughness: "2" }), 0);
    const handBefore = g.players["p2"]!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: crafter, to: "battlefield", force: true });
    g = settle(g);
    // p1 choisit entre l'Ours et Plaguecrafter ; p2 n'a aucune créature : il doit défausser.
    for (let i = 0; i < 6 && pending(g); i++) {
      const c = pending(g)!;
      const who = c.cardChoice!.playerId ?? c.controllerId;
      const pick = who === "p1" ? [ours] : [c.cardChoice!.options[0]!];
      g = settle(act(g, who, { type: "chooseCards", cardId: c.instanceId, cardIds: pick }));
    }
    expect(zoneOf(g, ours)).toBe("graveyard");
    expect(zoneOf(g, crafter)).toBe("battlefield");
    expect(g.players["p2"]!.zones.hand.length).toBe(handBefore - 1);
    expect(g.players["p1"]!.zones.hand.length).toBe(g.players["p1"]!.zones.hand.length);
  });

  it("Plaguecrafter : un joueur qui a une créature ne défausse pas", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, crafter: string;
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    [g, crafter] = inHand(g, "p1", real("Plaguecrafter", { power: "3", toughness: "2" }), 0);
    const handBefore = g.players["p2"]!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: crafter, to: "battlefield", force: true });
    g = settle(g);
    for (let i = 0; i < 6 && pending(g); i++) {
      const c = pending(g)!;
      const who = c.cardChoice!.playerId ?? c.controllerId;
      g = settle(act(g, who, { type: "chooseCards", cardId: c.instanceId, cardIds: [c.cardChoice!.options[0]!] }));
    }
    expect(zoneOf(g, theirs)).toBe("graveyard");
    expect(g.players["p2"]!.zones.hand.length).toBe(handBefore);
  });

  it("Vohar : pioche puis défausse ; une carte d'éphémère ou de rituel défaussée fait perdre 1 PV aux adversaires et en fait gagner 1", () => {
    for (const [type, drained] of [["Instant", true], ["Creature — Bear", false]] as const) {
      let g = toMain(newTestGame(2));
      let vohar: string;
      [g, vohar] = put(g, "p1", real("Vohar, Vodalian Desecrator", { power: "2", toughness: "2" }));
      const top = g.players["p1"]!.zones.library[0]!;
      g.cardData[g.cards[top]!.cardId] = fakeCard("Carte du dessus", { typeLine: type, manaCost: "{U}", manaValue: 1, id: g.cards[top]!.cardId });
      const [life1, life2] = [g.players["p1"]!.life, g.players["p2"]!.life];
      g = act(g, "p1", { type: "activateAbility", cardId: vohar, index: 0 });
      g = settle(g);
      const c = pending(g)!;
      expect(c).toBeTruthy();
      g = settle(act(g, "p1", { type: "chooseCards", cardId: c.instanceId, cardIds: [top] }));
      expect(zoneOf(g, top)).toBe("graveyard");
      expect(g.players["p2"]!.life).toBe(drained ? life2 - 1 : life2);
      expect(g.players["p1"]!.life).toBe(drained ? life1 + 1 : life1);
    }
  });

  it("Toxrill : les créatures adverses reçoivent -1/-1 par marqueur limon qu'elles portent (pas les nôtres)", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, other: string, mine: string;
    [g] = put(g, "p1", real("Toxrill, the Corrosive", { power: "11", toughness: "9" }));
    [g, theirs] = put(g, "p2", bear("Ours adverse", "Creature — Bear", { power: "5", toughness: "5" }));
    [g, other] = put(g, "p2", bear("Autre ours", "Creature — Bear", { power: "5", toughness: "5" }));
    [g, mine] = put(g, "p1", bear("Mon ours", "Creature — Bear", { power: "5", toughness: "5" }));
    g.cards[theirs]!.counters["slime"] = 3;
    g.cards[mine]!.counters["slime"] = 3;
    expect(pt(g, theirs)).toBe("2/2");
    expect(pt(g, other)).toBe("5/5");
    expect(pt(g, mine)).toBe("5/5");
  });

  it("Sefris : une carte de créature mise au cimetière fait s'aventurer, une fois par tour même pour plusieurs cartes", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Sefris of the Hidden Ways", { power: "3", toughness: "3" }));
    let a: string, b: string;
    [g, a] = inHand(g, "p1", bear("Créature A"), 0);
    [g, b] = inHand(g, "p1", bear("Créature B"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    g = settle(g);
    // S'aventurer : le joueur choisit le donjon.
    expect(pending(g)?.cardChoice?.kind).toBe("venture");
    g = settle(act(g, "p1", { type: "chooseCards", cardId: pending(g)!.instanceId, cardIds: ["choix:Tomb of Annihilation"] }));
    expect(g.players["p1"]!.dungeon).toBeTruthy();
    const room = g.players["p1"]!.dungeon!.room;
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "graveyard", force: true });
    g = settle(g);
    // « This ability triggers only once each turn » : pas de seconde aventure ce tour.
    expect(pending(g)).toBeUndefined();
    expect(g.players["p1"]!.dungeon!.room).toBe(room);
  });

  it("Sefris : une carte qui n'est pas une créature, ou celle d'un adversaire, ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Sefris of the Hidden Ways", { power: "3", toughness: "3" }));
    let land: string, theirs: string;
    [g, land] = inHand(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }), 0);
    [g, theirs] = inHand(g, "p2", bear("Ours adverse"), 0);
    g = act(g, "p1", { type: "moveCard", cardId: land, to: "graveyard", force: true });
    g = act(g, "p2", { type: "moveCard", cardId: theirs, to: "graveyard", force: true });
    g = settle(g);
    expect(pending(g)).toBeUndefined();
    expect(g.players["p1"]!.dungeon).toBeUndefined();
  });

  it("Linvala : sacrifier Linvala donne hexproof ou indestructible, au choix, à nos créatures jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let linvala: string, mine: string, theirs: string;
    [g, linvala] = put(g, "p1", real("Linvala, Shield of Sea Gate", { power: "3", toughness: "4" }));
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    g = act(g, "p1", { type: "activateAbility", cardId: linvala, index: 0, sacrifice: linvala });
    g = settle(g);
    expect(g.replacementChoice).toBeTruthy();
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual(["hexproof", "indestructible"]);
    g = settle(act(g, "p1", { type: "chooseReplacement", optionId: "indestructible" }));
    expect(zoneOf(g, linvala)).toBe("graveyard");
    expect(hasKeyword(g, g.cards[mine]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[mine]!, "Hexproof")).toBe(false);
    expect(hasKeyword(g, g.cards[theirs]!, "Indestructible")).toBe(false);
    g = endTurn(g, "p1");
    expect(hasKeyword(g, g.cards[mine]!, "Indestructible")).toBe(false);
  });

  it("Abdel Adrian : exile autant de permanents non-terrain qu'on veut, un jeton Soldat 1/1 pour chacun, et ils reviennent quand il part", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, land: string, abdel: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", fakeCard("Artefact B", { typeLine: "Artifact" }));
    [g, land] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    [g, abdel] = inHand(g, "p1", real("Abdel Adrian, Gorion's Ward", { power: "3", toughness: "3" }), 0);
    g = act(g, "p1", { type: "moveCard", cardId: abdel, to: "battlefield", force: true });
    g = settle(g);
    const c = pending(g)!;
    expect(c).toBeTruthy();
    // Le terrain et Abdel lui-même ne sont pas proposés.
    expect(c.cardChoice!.options.sort()).toEqual([a, b].sort());
    expect(c.cardChoice!.min).toBe(0);
    g = settle(act(g, "p1", { type: "chooseCards", cardId: c.instanceId, cardIds: [a, b] }));
    expect(zoneOf(g, a)).toBe("exile");
    expect(zoneOf(g, b)).toBe("exile");
    expect(zoneOf(g, land)).toBe("battlefield");
    const soldiers = g.players["p1"]!.zones.battlefield.map((id) => g.cards[id]!).filter((x) => g.cardData[x.cardId]!.name.includes("Soldier"));
    expect(soldiers.length).toBe(2);
    expect(pt(g, soldiers[0]!.instanceId)).toBe("1/1");
    g = act(g, "p1", { type: "moveCard", cardId: abdel, to: "graveyard", force: true });
    g = settle(g);
    expect(zoneOf(g, a)).toBe("battlefield");
    expect(zoneOf(g, b)).toBe("battlefield");
  });

  it("Abdel Adrian : on peut n'exiler aucun permanent (aucun jeton)", () => {
    let g = toMain(newTestGame(2));
    let a: string, abdel: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, abdel] = inHand(g, "p1", real("Abdel Adrian, Gorion's Ward", { power: "3", toughness: "3" }), 0);
    g = act(g, "p1", { type: "moveCard", cardId: abdel, to: "battlefield", force: true });
    g = settle(g);
    g = settle(act(g, "p1", { type: "chooseCards", cardId: pending(g)!.instanceId, cardIds: [] }));
    expect(zoneOf(g, a)).toBe("battlefield");
    expect(g.players["p1"]!.zones.battlefield.length).toBe(2);
  });

  it("Buried Alive : cherche jusqu'à trois cartes de créature et les met au cimetière", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Buried Alive", { manaCost: "{2}{B}", manaValue: 3 }));
    const lib = [...g.players["p1"]!.zones.library];
    for (let i = 0; i < 4; i++) g.cardData[g.cards[lib[i]!]!.cardId] = fakeCard(`Créature ${i}`, { typeLine: "Creature — Elf", power: "1", toughness: "1", id: g.cards[lib[i]!]!.cardId });
    g = mana(g, "p1", "BCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = settle(g);
    const c = pending(g)!;
    expect(c).toBeTruthy();
    expect(c.cardChoice!.max).toBe(3);
    g = settle(act(g, "p1", { type: "chooseCards", cardId: c.instanceId, cardIds: [lib[0]!, lib[1]!, lib[2]!] }));
    const named = (zone: "graveyard" | "library") => g.players["p1"]!.zones[zone].map((id) => g.cardData[g.cards[id]!.cardId]!.name).filter((n) => n.startsWith("Créature"));
    expect(named("graveyard").sort()).toEqual(["Créature 0", "Créature 1", "Créature 2"]);
    expect(named("library")).toEqual(["Créature 3"]);
  });

  it("Boromir : contre le sort d'un adversaire lancé sans dépenser de mana, pas un sort payé", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Boromir, Warden of the Tower", { power: "3", toughness: "3" }));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let free: string, paid: string;
    [g, free] = inHand(g, "p2", fakeCard("Sort gratuit", { typeLine: "Sorcery", manaCost: "{0}", manaValue: 0, oracleText: "You gain 1 life." }), 0);
    [g, paid] = inHand(g, "p2", fakeCard("Sort payé", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "You gain 1 life." }), 1);
    g = act(g, "p2", { type: "castSpell", cardId: free, targets: [] });
    g = settle(g);
    expect(zoneOf(g, free)).toBe("graveyard");
    expect(g.players["p2"]!.life).toBe(40);
    g = mana(g, "p2", "C");
    g = act(g, "p2", { type: "castSpell", cardId: paid, targets: [] });
    g = settle(g);
    expect(zoneOf(g, paid)).toBe("graveyard");
    expect(g.players["p2"]!.life).toBe(41);
  });

  it("Rilsa Rael : quand on attaque, la créature attaquante visée gagne l'contact mortel ; avec un donjon terminé, +5/+0, initiative et menace", () => {
    for (const completed of [false, true]) {
      let g = toMain(newTestGame(2));
      let bearId: string;
      [g] = put(g, "p1", real("Rilsa Rael, Kingpin", { power: "2", toughness: "2" }));
      [g, bearId] = put(g, "p1", bear("Ours", "Creature — Bear", { power: "2", toughness: "2" }));
      g = clear(g);
      if (completed) g.players["p1"]!.completedDungeons = ["Tomb of Annihilation"];
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bearId, defender: "p2" }] });
      g = settle(g, 60, () => [card(bearId)]);
      expect(hasKeyword(g, g.cards[bearId]!, "Deathtouch")).toBe(true);
      expect(hasKeyword(g, g.cards[bearId]!, "First strike")).toBe(completed);
      expect(hasKeyword(g, g.cards[bearId]!, "Menace")).toBe(completed);
      expect(pt(g, bearId)).toBe(completed ? "7/2" : "2/2");
    }
  });

  it("Linvala : au début du combat, avec un groupe complet, un permanent adverse ne peut ni attaquer, ni bloquer, ni activer ses capacités jusqu'à notre prochain tour", () => {
    let g = toMain(newTestGame(2));
    let theirs: string;
    [g] = put(g, "p1", real("Linvala, Shield of Sea Gate", { power: "3", toughness: "4" }));
    [g] = put(g, "p1", bear("Clerc", "Creature — Human Cleric"));
    [g] = put(g, "p1", bear("Voleur", "Creature — Human Rogue"));
    [g] = put(g, "p1", bear("Guerrier", "Creature — Human Warrior"));
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, 60, () => [card(theirs)]);
    const kw = (k: string) => (g.cards[theirs]!.grantedKeywords ?? []).some((x: { keyword?: string } | string) => (typeof x === "string" ? x : x.keyword) === k);
    expect(kw("can't attack") || hasKeyword(g, g.cards[theirs]!, "can't attack")).toBe(true);
    expect(kw("can't block") || hasKeyword(g, g.cards[theirs]!, "can't block")).toBe(true);
    expect(kw("can't activate abilities") || hasKeyword(g, g.cards[theirs]!, "can't activate abilities")).toBe(true);
  });

  it("Linvala : sans groupe complet, la capacité de début de combat ne fait rien", () => {
    let g = toMain(newTestGame(2));
    let theirs: string;
    [g] = put(g, "p1", real("Linvala, Shield of Sea Gate", { power: "3", toughness: "4" }));
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, 60, () => [card(theirs)]);
    expect(g.stack.length).toBe(0);
    expect(hasKeyword(g, g.cards[theirs]!, "can't attack")).toBe(false);
  });

  it("Malcolm : à quatre marqueurs chœur ou plus, la carte défaussée peut être lancée sans payer son coût ; avant, non", () => {
    for (const chorus of [3, 1]) {
      let g = toMain(newTestGame(2));
      let malcolm: string;
      [g, malcolm] = put(g, "p1", real("Malcolm, Alluring Scoundrel", { power: "2", toughness: "2" }));
      g.cards[malcolm]!.counters["chorus"] = chorus;
      const top = g.players["p1"]!.zones.library[0]!;
      g.cardData[g.cards[top]!.cardId] = fakeCard("Gros sort", { typeLine: "Sorcery", manaCost: "{5}{R}", manaValue: 6, oracleText: "You gain 7 life.", id: g.cards[top]!.cardId });
      const life = g.players["p1"]!.life;
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: malcolm, defender: "p2" }] });
      g = advanceUntil(g, (x) => !!pending(x), 12);
      g = settle(act(g, "p1", { type: "chooseCards", cardId: pending(g)!.instanceId, cardIds: [top] }));
      expect(g.cards[malcolm]!.counters["chorus"]).toBe(chorus + 1);
      if (chorus + 1 >= 4) {
        expect(g.pendingCast?.cardId).toBe(top);
        g = act(g, "p1", { type: "castSpell", cardId: top, targets: [] });
        g = settle(g);
        expect(g.players["p1"]!.life).toBe(life + 7);
        expect(zoneOf(g, top)).toBe("graveyard");
      } else {
        expect(g.pendingCast).toBeUndefined();
        expect(zoneOf(g, top)).toBe("graveyard");
        expect(g.players["p1"]!.life).toBe(life);
      }
    }
  });

  it("Rona : quand une source lui inflige des blessures, son contrôleur exile une carte au hasard de la main de la source ; un terrain arrive chez nous, un sort est lancé gratuitement", () => {
    for (const kind of ["land", "spell"] as const) {
      let g = toMain(newTestGame(2));
      let rona: string, burn: string;
      [g, rona] = put(g, "p1", real("Rona, Herald of Invasion // Rona, Tolarian Obliterator", { power: "5", toughness: "5" }));
      // Le déclencheur est sur la face arrière (Rona, Tolarian Obliterator).
      g.cards[rona]!.faceIndex = 1;
      g = endTurn(g, "p1");
      g = act(g, "p2", { type: "nextStep", to: "main1" });
      // Toute la main de p2 est de ce genre : le tirage au hasard n'a pas d'importance.
      for (const id of g.players["p2"]!.zones.hand) {
        const cardId = g.cards[id]!.cardId;
        g.cardData[cardId] = kind === "land" ? fakeCard("Montagne", { typeLine: "Basic Land — Mountain", id: cardId }) : fakeCard("Gros sort", { typeLine: "Sorcery", manaCost: "{6}", manaValue: 6, oracleText: "You gain 7 life.", id: cardId });
      }
      [g, burn] = inHand(g, "p2", fakeCard("Choc", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Choc deals 2 damage to any target." }), 0);
      g = mana(g, "p2", "R");
      const handBefore = g.players["p2"]!.zones.hand.length;
      g = act(g, "p2", { type: "castSpell", cardId: burn, targets: [card(rona)] });
      g = clear(g);
      expect(g.players["p2"]!.zones.hand.length).toBe(handBefore - 2);
      if (kind === "land") {
        const lands = g.players["p1"]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => g.cardData[c.cardId]!.name === "Montagne");
        expect(lands.length).toBe(1);
        expect(lands[0]!.controllerId).toBe("p1");
      } else {
        expect(g.pendingCast?.playerId).toBe("p1");
        g = act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId, targets: [] });
        g = settle(g);
        expect(g.players["p1"]!.life).toBe(47);
      }
    }
  });

  it("Dance of the Dead : à l'entretien du contrôleur de la créature enchantée, ce joueur peut payer {1}{B} pour la dégager", () => {
    for (const pays of [true, false]) {
      let g = toMain(newTestGame(2));
      let creature: string, aura: string;
      [g, creature] = inHand(g, "p1", bear("Mort réanimé"), 0);
      g = act(g, "p1", { type: "moveCard", cardId: creature, to: "graveyard", force: true });
      [g, aura] = inHand(g, "p1", real("Dance of the Dead", { manaCost: "{1}{B}", manaValue: 2 }), 0);
      g = mana(g, "p1", "BC");
      g = act(g, "p1", { type: "castSpell", cardId: aura, targets: [card(creature)] });
      g = clear(g);
      // La créature est revenue sur le champ de bataille sous notre contrôle (elle a changé d'identifiant en changeant de zone).
      const back = g.players["p1"]!.zones.battlefield.map((id) => g.cards[id]!).find((c) => g.cardData[c.cardId]!.name === "Mort réanimé")!;
      expect(back).toBeTruthy();
      g = act(g, "p1", { type: "setTapped", cardIds: [back.instanceId], tapped: true });
      g = endTurn(g, "p1");
      g = endTurn(g, "p2");
      expect(g.turn.activePlayerId).toBe("p1");
      g = advanceUntil(g, (x) => x.stack.some((id) => x.cards[id]?.ability?.awaitingDecision), 10);
      const t = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
      expect(t.ability!.decider ?? t.controllerId).toBe("p1");
      if (pays) g = mana(g, "p1", "BC");
      g = settle(act(g, "p1", { type: "decideOptional", cardId: t.instanceId, accept: pays }));
      expect(g.cards[back.instanceId]!.tapped).toBe(!pays);
    }
  });
});
