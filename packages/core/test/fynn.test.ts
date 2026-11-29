import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { chooseBotAction } from "../src/bot.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./fynn-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[] };

/** Une carte du deck Fynn, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
  });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

/** Passe la priorité jusqu'à vider la pile, en s'arrêtant sur un choix en attente. */
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "G", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const toAttackers = (g: GameState) => act(g, "p1", { type: "nextStep", to: "declareAttackers" });
const beast = (name: string, power: number, toughness: number, oracleText = "", extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", power: String(power), toughness: String(toughness), manaCost: "{1}{G}", oracleText, ...extra });
const choiceOf = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
const poison = (g: GameState, p: string) => g.players[p]!.poison;

describe("Fynn : lecture des cartes", () => {
  it("toutes les cartes de cette famille sont gérées en entier", () => {
    for (const c of deck as OracleCard[]) {
      const level = cardSupport({ name: c.name, typeLine: c.typeLine, oracleText: c.oracleText ?? "" }).level;
      expect([c.name, level]).toEqual([c.name, "full"]);
    }
  });

  it("les filtres « avec une force de N ou plus » se lisent et se vérifient", () => {
    const parsed = parsePermanentAbilities(real("Ornery Dilophosaur").oracleText, "Ornery Dilophosaur", "Creature — Dinosaur");
    expect(parsed.triggers[0]!.ifControls?.filter.minPower).toBe(4);
    expect(parseSpellEffects("Proliferate.", "Test").effects).toEqual([{ type: "proliferate" }]);
  });
});

describe("Fynn, the Fangbearer : poison", () => {
  it("une créature avec le contact mortel qui blesse un joueur lui donne deux marqueurs poison", () => {
    let g = toMain(newTestGame(2));
    let fynn: string, bear: string;
    [g, fynn] = put(g, "p1", real("Fynn, the Fangbearer"));
    [g, bear] = put(g, "p1", beast("Ours", 2, 2));
    g = toAttackers(g);
    g = act(g, "p1", {
      type: "declareAttackers",
      attackers: [
        { cardId: fynn, defender: "p2" },
        { cardId: bear, defender: "p2" },
      ],
    });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    // Seule la créature avec le contact mortel donne du poison (une seule capacité).
    expect(poison(g, "p2")).toBe(2);
    expect(g.players.p2!.life).toBe(37);
  });

  it("une créature d'un adversaire avec le contact mortel ne le déclenche pas", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Fynn, the Fangbearer"), 0);
    let killer: string;
    [g, killer] = put(g, "p2", beast("Tueur", 2, 2, "Deathtouch", { keywords: ["Deathtouch"] }));
    g = act(g, "p1", { type: "passTurn" });
    expect(g.turn.activePlayerId).toBe("p2");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    delete g.cards[killer]!.summoningSick;
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: killer, defender: "p1" }] });
    g = act(g, "p2", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    expect(poison(g, "p1")).toBe(0);
  });

  it("Pistus Strike : détruit une créature volante, son contrôleur reçoit un marqueur poison", () => {
    let g = toMain(newTestGame(2));
    let flyer: string, spell: string;
    [g, flyer] = put(g, "p2", beast("Oiseau", 1, 1, "Flying", { keywords: ["Flying"] }));
    [g, spell] = inHand(g, "p1", real("Pistus Strike"), 1);
    g = mana(g, "p1", "2G".replace("2", "C").concat("C"));
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: flyer }] });
    g = resolveAll(g);
    expect(g.cards[flyer]!.zone).toBe("graveyard");
    expect(poison(g, "p2")).toBe(1);
    expect(poison(g, "p1")).toBe(0);
  });
});

describe("Prolifération (701.27)", () => {
  it("Bloom Hulk : le contrôleur choisit permanents et joueurs, chacun reçoit un marqueur de plus de chaque type", () => {
    let g = toMain(newTestGame(3));
    let mine: string, theirs: string, plain: string;
    [g, mine] = put(g, "p1", beast("À moi", 2, 2));
    [g, theirs] = put(g, "p2", beast("À lui", 3, 3));
    [g, plain] = put(g, "p3", beast("Sans marqueur", 2, 2));
    g.cards[mine]!.counters["+1/+1"] = 1;
    g.cards[theirs]!.counters["-1/-1"] = 1;
    g.cards[theirs]!.counters.shield = 2;
    g.players.p2!.poison = 3;
    g.players.p3!.poison = 1;
    [g] = put(g, "p1", real("Bloom Hulk"), 1);
    g = resolveAll(g);
    const pending = choiceOf(g);
    // Seuls les permanents et les joueurs qui ont des marqueurs sont proposés.
    expect([...pending.cardChoice!.options].sort()).toEqual([mine, theirs, "joueur:p2", "joueur:p3"].sort());
    expect(refuse(g, "p1", { type: "chooseCards", cardId: pending.instanceId, cardIds: [plain] })).toMatch(/parmi celles proposées/);
    expect(refuse(g, "p2", { type: "chooseCards", cardId: pending.instanceId, cardIds: [mine] })).toMatch(/C'est à/);
    g = act(g, "p1", { type: "chooseCards", cardId: pending.instanceId, cardIds: [mine, theirs, "joueur:p2"] });
    g = resolveAll(g);
    expect(g.cards[mine]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[theirs]!.counters["-1/-1"]).toBe(2);
    expect(g.cards[theirs]!.counters.shield).toBe(3);
    expect(poison(g, "p2")).toBe(4);
    expect(poison(g, "p3")).toBe(1);
    expect(g.stack).toHaveLength(0);
  });

  it("on peut ne rien choisir ; sans aucun marqueur en jeu, il n'y a rien à choisir", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Bloom Hulk"));
    g = resolveAll(g);
    expect(g.stack).toHaveLength(0);
    let h = toMain(newTestGame(2));
    let c: string;
    [h, c] = put(h, "p2", beast("Ours", 2, 2));
    h.cards[c]!.counters["+1/+1"] = 1;
    [h] = put(h, "p1", real("Bloom Hulk"));
    h = resolveAll(h);
    h = act(h, "p1", { type: "chooseCards", cardId: choiceOf(h).instanceId, cardIds: [] });
    h = resolveAll(h);
    expect(h.cards[c]!.counters["+1/+1"]).toBe(1);
  });

  it("Core Prowler : prolifère quand elle meurt", () => {
    let g = toMain(newTestGame(2));
    let prowler: string, ours: string;
    [g, prowler] = put(g, "p1", real("Core Prowler"));
    [g, ours] = put(g, "p1", beast("Ours", 2, 2));
    g.cards[ours]!.counters["+1/+1"] = 1;
    g = act(g, "p1", { type: "moveCard", cardId: prowler, to: "graveyard" });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: choiceOf(g).instanceId, cardIds: [ours] });
    g = resolveAll(g);
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(2);
  });

  it("Evolution Sage : à chaque terrain qui arrive", () => {
    let g = toMain(newTestGame(2));
    let ours: string, land: string;
    [g] = put(g, "p1", real("Evolution Sage"));
    [g, ours] = put(g, "p1", beast("Ours", 2, 2));
    g.cards[ours]!.counters["+1/+1"] = 1;
    [g, land] = inHand(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "" }), 1);
    g = act(g, "p1", { type: "playLand", cardId: land });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: choiceOf(g).instanceId, cardIds: [ours] });
    g = resolveAll(g);
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(2);
  });

  it("Contagion Clasp : { 4 }, { T } : prolifère", () => {
    let g = toMain(newTestGame(2));
    let clasp: string;
    g.players.p2!.poison = 2;
    [g, clasp] = put(g, "p1", real("Contagion Clasp"));
    // L'arrivée du Clasp pose un marqueur -1/-1 sur une créature s'il y en a une : ici aucune.
    g = resolveAll(g);
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "activateAbility", cardId: clasp, index: 0 });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: choiceOf(g).instanceId, cardIds: ["joueur:p2"] });
    g = resolveAll(g);
    expect(poison(g, "p2")).toBe(3);
    expect(g.cards[clasp]!.tapped).toBe(true);
  });

  it("Courage in Crisis : un marqueur +1/+1, puis prolifération (celui qu'on vient de poser compte)", () => {
    let g = toMain(newTestGame(2));
    let ours: string, spell: string;
    [g, ours] = put(g, "p1", beast("Ours", 2, 2));
    [g, spell] = inHand(g, "p1", real("Courage in Crisis"), 1);
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ours }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: choiceOf(g).instanceId, cardIds: [ours] });
    g = resolveAll(g);
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(2);
  });

  it("Pollenbright Druid : au choix un marqueur +1/+1 ou la prolifération", () => {
    const parsed = parsePermanentAbilities(real("Pollenbright Druid").oracleText, "Pollenbright Druid", "Creature — Elf Druid");
    const modes = parsed.triggers[0]!.effects.modes!;
    expect(modes.list.map((m) => m.effects.map((e) => e.type))).toEqual([["counterTarget"], ["proliferate"]]);
  });

  it("le bot ne prolifère que ses propres marqueurs « utiles »", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string;
    [g, mine] = put(g, "p2", beast("Bot", 2, 2));
    [g, theirs] = put(g, "p1", beast("Humain", 2, 2));
    g.cards[mine]!.counters["+1/+1"] = 1;
    g.cards[theirs]!.counters["+1/+1"] = 1;
    g.players.p1!.poison = 4;
    [g] = put(g, "p2", real("Bloom Hulk"), 1);
    g = resolveAll(g);
    const waiting = choiceOf(g);
    const action = chooseBotAction(g, "p2");
    expect(action).toEqual({ type: "chooseCards", cardId: waiting.instanceId, cardIds: [mine] });
  });
});

describe("Morsures et combats", () => {
  it("Rabid Bite : la créature inflige des blessures égales à sa force, sans riposte", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Gros", 3, 3));
    [g, theirs] = put(g, "p2", beast("Petit", 2, 2));
    [g, spell] = inHand(g, "p1", real("Rabid Bite"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.cards[mine]!.damage ?? 0).toBe(0);
  });

  it("Rabid Bite : on ne peut viser qu'une créature d'un adversaire pour la seconde cible", () => {
    let g = toMain(newTestGame(2));
    let mine: string, other: string, spell: string;
    [g, mine] = put(g, "p1", beast("Gros", 3, 3));
    [g, other] = put(g, "p1", beast("Autre", 1, 1));
    [g, spell] = inHand(g, "p1", real("Rabid Bite"), 2);
    g = mana(g, "p1", "CG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: other }] })).toMatch(/Cible invalide/);
  });

  it("si la créature qui mord disparaît avant la résolution, il n'y a pas de blessures", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Gros", 3, 3));
    [g, theirs] = put(g, "p2", beast("Petit", 2, 2));
    [g, spell] = inHand(g, "p1", real("Rabid Bite"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = act(g, "p1", { type: "moveCard", cardId: mine, to: "graveyard" });
    g = resolveAll(g);
    expect(g.cards[theirs]!.zone).toBe("battlefield");
    expect(g.cards[theirs]!.damage ?? 0).toBe(0);
  });

  it("Nature's Way : vigilance et piétinement jusqu'à la fin du tour, puis les blessures", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Gros", 4, 4));
    [g, theirs] = put(g, "p2", beast("Moyen", 3, 3));
    [g, spell] = inHand(g, "p1", real("Nature's Way"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[mine]!, "Vigilance")).toBe(true);
    expect(hasKeyword(g, g.cards[mine]!, "Trample")).toBe(true);
    expect(g.cards[theirs]!.zone).toBe("graveyard");
  });

  it("Ram Through : avec le piétinement, le surplus va au contrôleur de la créature", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Piétineur", 5, 5, "Trample", { keywords: ["Trample"] }));
    [g, theirs] = put(g, "p2", beast("Petit", 2, 2));
    [g, spell] = inHand(g, "p1", real("Ram Through"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(37);
  });

  it("Ram Through : sans piétinement, tout va à la créature ; avec contact mortel, 1 seule blessure suffit", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Gros", 5, 5));
    [g, theirs] = put(g, "p2", beast("Mur", 1, 6));
    [g, spell] = inHand(g, "p1", real("Ram Through"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.damage).toBe(5);
    expect(g.players.p2!.life).toBe(40);

    let h = toMain(newTestGame(2));
    [h, mine] = put(h, "p1", beast("Mortel", 5, 5, "Deathtouch\nTrample", { keywords: ["Deathtouch", "Trample"] }));
    [h, theirs] = put(h, "p2", beast("Mur", 1, 6));
    [h, spell] = inHand(h, "p1", real("Ram Through"), 1);
    h = mana(h, "p1", "CG");
    h = act(h, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    h = resolveAll(h);
    expect(h.cards[theirs]!.zone).toBe("graveyard");
    expect(h.players.p2!.life).toBe(36);
  });

  it("Ram Through : les blessures déjà subies comptent pour les blessures létales", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Piétineur", 5, 5, "Trample", { keywords: ["Trample"] }));
    [g, theirs] = put(g, "p2", beast("Mur", 1, 4));
    g.cards[theirs]!.damage = 3;
    [g, spell] = inHand(g, "p1", real("Ram Through"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(36);
  });

  it("une source avec l'infection mord avec des marqueurs -1/-1 (120.3)", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Infecté", 3, 3, "Infect", { keywords: ["Infect"] }));
    [g, theirs] = put(g, "p2", beast("Gros", 5, 5));
    [g, spell] = inHand(g, "p1", real("Rabid Bite"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.counters["-1/-1"]).toBe(3);
    expect(g.cards[theirs]!.damage ?? 0).toBe(0);
    expect(creatureStats(g, g.cards[theirs]!)).toEqual({ power: 2, toughness: 2 });
  });

  it("le lien de vie compte les blessures d'une morsure", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Vampire", 3, 3, "Lifelink", { keywords: ["Lifelink"] }));
    [g, theirs] = put(g, "p2", beast("Petit", 2, 2));
    [g, spell] = inHand(g, "p1", real("Rabid Bite"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(43);
  });

  it("Smell Fear : prolifération, puis la créature se bat contre la cible d'un adversaire", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Gros", 3, 4));
    [g, theirs] = put(g, "p2", beast("Petit", 2, 2));
    [g, spell] = inHand(g, "p1", real("Smell Fear"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    // Rien n'a de marqueur : pas de choix de prolifération.
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.cards[mine]!.damage).toBe(2);
  });

  it("Smell Fear : « up to one » : sans seconde cible, il n'y a pas de combat", () => {
    let g = toMain(newTestGame(2));
    let mine: string, spell: string;
    [g, mine] = put(g, "p1", beast("Gros", 3, 4));
    [g, spell] = inHand(g, "p1", real("Smell Fear"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }] });
    g = resolveAll(g);
    expect(g.cards[mine]!.damage ?? 0).toBe(0);
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("le combat (fight) avec une créature à infection : -1/-1 en retour, et les deux frappent en même temps", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string;
    [g, mine] = put(g, "p1", beast("Infecté", 3, 3, "Infect", { keywords: ["Infect"] }));
    [g, theirs] = put(g, "p2", beast("Gros", 4, 4));
    [g, spell] = inHand(g, "p1", real("Smell Fear"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.counters["-1/-1"]).toBe(3);
    expect(g.cards[mine]!.zone).toBe("graveyard");
  });
});

describe("Combat : exigences de blocage et bonus temporaires", () => {
  it("Tangle Angler : la cible doit bloquer l'Angler si elle le peut", () => {
    let g = toMain(newTestGame(2));
    let angler: string, blocker: string, other: string, decoy: string;
    [g, angler] = put(g, "p1", real("Tangle Angler"));
    [g, decoy] = put(g, "p1", beast("Leurre", 2, 2));
    [g, blocker] = put(g, "p2", beast("Bloqueur", 2, 2));
    [g, other] = put(g, "p2", beast("Autre", 2, 2));
    g = toAttackers(g);
    g = act(g, "p1", {
      type: "declareAttackers",
      attackers: [
        { cardId: angler, defender: "p2" },
        { cardId: decoy, defender: "p2" },
      ],
    });
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: angler, index: 0, targets: [{ kind: "card", id: blocker }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("declareBlockers");
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [] })).toMatch(/doit bloquer/);
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: decoy }] })).toMatch(/doit bloquer/);
    // Une autre créature, elle, bloque librement.
    const ok = applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: angler }, { cardId: other, attackerId: decoy }] } });
    expect(ok.ok).toBe(true);
  });

  it("l'exigence tombe si la créature est engagée ou ne peut pas bloquer l'attaquant", () => {
    let g = toMain(newTestGame(2));
    let angler: string, blocker: string;
    [g, angler] = put(g, "p1", real("Tangle Angler"));
    [g, blocker] = put(g, "p2", beast("Bloqueur", 2, 2));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: angler, defender: "p2" }] });
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: angler, index: 0, targets: [{ kind: "card", id: blocker }] });
    g = resolveAll(g);
    g = structuredClone(g);
    g.cards[blocker]!.tapped = true;
    // Aucune créature ne peut bloquer : l'étape est passée sans exigence, l'Angler n'est pas bloquée.
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("main2");
    expect(poison(g, "p2")).toBe(1);
  });

  it("le bot respecte l'exigence de blocage", () => {
    let g = toMain(newTestGame(2));
    let angler: string, blocker: string;
    [g, angler] = put(g, "p1", real("Tangle Angler"));
    [g, blocker] = put(g, "p2", beast("Bloqueur", 1, 1));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: angler, defender: "p2" }] });
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: angler, index: 0, targets: [{ kind: "card", id: blocker }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(chooseBotAction(g, "p2")).toEqual({ type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: angler }] });
  });

  it("Ichorclaw Myr : devient bloquée, +2/+2 jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let myr: string, blocker: string;
    [g, myr] = put(g, "p1", real("Ichorclaw Myr"));
    [g, blocker] = put(g, "p2", beast("Ours", 2, 2));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: myr, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: myr }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[myr]!)).toEqual({ power: 3, toughness: 3 });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    // Infection : trois marqueurs -1/-1 sur l'ours ; la Myr (3/3) survit à 2 blessures.
    expect(g.cards[blocker]!.zone).toBe("graveyard");
    expect(g.cards[myr]!.zone).toBe("battlefield");
  });

  it("Ichorclaw Myr : non bloquée, elle ne reçoit rien", () => {
    let g = toMain(newTestGame(2));
    let myr: string;
    [g, myr] = put(g, "p1", real("Ichorclaw Myr"));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: myr, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[myr]!)).toEqual({ power: 1, toughness: 1 });
  });

  it("Ornery Dilophosaur : +2/+2 à l'attaque seulement si on contrôle une créature de force 4 ou plus", () => {
    let g = toMain(newTestGame(2));
    let dino: string;
    [g, dino] = put(g, "p1", real("Ornery Dilophosaur"));
    [g] = put(g, "p1", beast("Géant", 4, 4));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: dino, defender: "p2" }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[dino]!)).toEqual({ power: 4, toughness: 4 });

    let h = toMain(newTestGame(2));
    [h, dino] = put(h, "p1", real("Ornery Dilophosaur"));
    [h] = put(h, "p1", beast("Petit", 3, 3));
    h = toAttackers(h);
    h = act(h, "p1", { type: "declareAttackers", attackers: [{ cardId: dino, defender: "p2" }] });
    // La condition est vérifiée au déclenchement : rien n'est mis sur la pile.
    expect(h.stack).toHaveLength(0);
    expect(creatureStats(h, h.cards[dino]!)).toEqual({ power: 2, toughness: 2 });
  });

  it("Snakeskin Veil : marqueur +1/+1 et défense talismanique jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let ours: string, spell: string;
    [g, ours] = put(g, "p1", beast("Ours", 2, 2));
    [g, spell] = inHand(g, "p1", real("Snakeskin Veil"), 1);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ours }] });
    g = resolveAll(g);
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(1);
    expect(hasKeyword(g, g.cards[ours]!, "Hexproof")).toBe(true);
    g = act(g, "p1", { type: "passTurn" });
    expect(hasKeyword(g, g.cards[ours]!, "Hexproof")).toBe(false);
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(1);
  });
});

describe("Gain de vie, sacrifices imposés, pioche", () => {
  it("Nature's Claim : le contrôleur de la cible détruite gagne 4 points de vie", () => {
    let g = toMain(newTestGame(2));
    let aura: string, spell: string;
    [g, aura] = put(g, "p2", fakeCard("Idole", { typeLine: "Artifact" }));
    [g, spell] = inHand(g, "p1", real("Nature's Claim"), 1);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: aura }] });
    g = resolveAll(g);
    expect(g.cards[aura]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(44);
    expect(g.players.p1!.life).toBe(40);
  });

  it("Putrefax : sacrifié au début de l'étape de fin de chaque tour", () => {
    let g = toMain(newTestGame(2));
    let putrefax: string;
    [g, putrefax] = put(g, "p1", real("Putrefax"));
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.cards[putrefax]!.zone).toBe("graveyard");

    // Aussi à l'étape de fin d'un adversaire.
    let h = toMain(newTestGame(2));
    [h, putrefax] = put(h, "p1", real("Putrefax"));
    h = act(h, "p1", { type: "passTurn" });
    h = resolveAll(h);
    expect(h.cards[putrefax]!.zone).toBe("graveyard");
  });

  it("Tribute to the Wild : chaque adversaire sacrifie, à son choix, un artefact ou un enchantement", () => {
    let g = toMain(newTestGame(3));
    let a1: string, a2: string, e3: string, spell: string, keep: string;
    [g, a1] = put(g, "p2", fakeCard("Anneau", { typeLine: "Artifact" }));
    [g, a2] = put(g, "p2", fakeCard("Coupe", { typeLine: "Artifact" }));
    [g, e3] = put(g, "p3", fakeCard("Rite", { typeLine: "Enchantment" }));
    [g, keep] = put(g, "p3", beast("Ours", 2, 2));
    [g, spell] = inHand(g, "p1", real("Tribute to the Wild"), 1);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const pending = choiceOf(g);
    expect(pending.cardChoice!.playerId).toBe("p2");
    expect([...pending.cardChoice!.options].sort()).toEqual([a1, a2].sort());
    g = act(g, "p2", { type: "chooseCards", cardId: pending.instanceId, cardIds: [a2] });
    g = resolveAll(g);
    expect(g.cards[a2]!.zone).toBe("graveyard");
    expect(g.cards[a1]!.zone).toBe("battlefield");
    expect(g.cards[e3]!.zone).toBe("graveyard");
    expect(g.cards[keep]!.zone).toBe("battlefield");
  });

  it("Rot Wolf : quand une créature qu'il a blessée ce tour-ci meurt, son contrôleur peut piocher", () => {
    let g = toMain(newTestGame(2));
    let wolf: string, blocker: string;
    [g, wolf] = put(g, "p1", real("Rot Wolf"));
    [g, blocker] = put(g, "p2", beast("Ours", 1, 2));
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: wolf, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: blocker, attackerId: wolf }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    expect(g.cards[blocker]!.zone).toBe("graveyard");
    const trigger = g.stack.at(-1)!;
    expect(g.cards[trigger]!.ability?.awaitingDecision).toBe(true);
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Rot Wolf : une créature qu'il n'a pas blessée ne fait rien piocher", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g] = put(g, "p1", real("Rot Wolf"));
    [g, victim] = put(g, "p2", beast("Ours", 2, 2));
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.stack).toHaveLength(0);
  });
});
