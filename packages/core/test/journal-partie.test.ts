import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { drawCards } from "../src/reducer.js";
import { viewFor } from "../src/view.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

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

/** Une carte avec son texte Oracle exact (fichier des préconstruits) ; le coût de mana est celui de la carte imprimée. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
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
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
/** Passe la priorité jusqu'à ce que la pile ne contienne plus que des capacités (le sort lui-même est résolu). */
function resolveSpell(g: GameState, spellId: string): GameState {
  for (let i = 0; i < 20 && g.cards[spellId]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}
/** Résout la pile en choisissant, quand une recherche le demande, le maximum de cartes proposées. */
function resolveWithChoices(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.stack.length > 0; i++) {
    const asking = Object.values(g.cards).find((c) => c.cardChoice);
    if (asking) {
      const choice = asking.cardChoice!;
      g = act(g, "p1", { type: "chooseCards", cardId: asking.instanceId, cardIds: choice.options.slice(0, choice.max) });
    } else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const abilitiesOnStack = (g: GameState) => g.stack.filter((id) => g.cards[id]!.ability);



// Défauts de journal relevés sur une partie réelle (Zedruu / Captain America / T'Challa, 2026-12-02).
const wrongTurn = fakeCard("Wrong Turn", {
  typeLine: "Instant",
  manaCost: "{0}",
  oracleText: "Target opponent gains control of target creature. (If an attacking or blocking creature changes controllers, it's removed from combat.)",
});
const matt = fakeCard("Matt Murdock, Justice Seeker", {
  typeLine: "Legendary Creature — Human Advisor Hero",
  manaCost: "{1}{W}",
  power: "2",
  toughness: "2",
  oracleText:
    "At the beginning of combat on your turn, you may pay {1}. When you do, put a +1/+1 counter on target creature you control.\nEach creature you control with a counter on it has ward {1}. (Whenever it becomes the target of a spell or ability an opponent controls, counter it unless that player pays {1}.)",
});
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "" });
const messages = (g: GameState) => g.log.map((l) => l.message);

describe("Journal de partie", () => {
  it("Wrong Turn sur une créature que l'adversaire visé contrôle déjà : le journal dit que rien ne change", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p2", bear("Ours"));
    let spell: string;
    [g, spell] = inHand(g, "p1", wrongTurn);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }, { kind: "card", id: ours }] });
    g = resolveAll(g);
    expect(g.cards[ours]!.controllerId).toBe("p2");
    expect(messages(g)).toContain(`${g.players.p2!.name} contrôle déjà Ours : rien ne change.`);
  });

  it("Path to Exile : la résolution est annoncée avant le choix de la carte, une seule fois (608.2)", () => {
    let g = toMain(newTestGame(2));
    let ours: string;
    [g, ours] = put(g, "p2", bear("Ours"));
    const plains = g.players.p2!.zones.library[0]!;
    g.cardData[g.cards[plains]!.cardId] = { ...fakeCard("Plains", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)" }), id: g.cards[plains]!.cardId };
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Path to Exile", { manaCost: "{0}", manaValue: 0 }));
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ours }] });
    const start = g.log.length;
    for (let i = 0; i < 10 && g.stack.length > 0; i++) {
      const asking = Object.values(g.cards).find((c) => c.cardChoice);
      if (asking) g = act(g, asking.cardChoice!.playerId ?? asking.controllerId, { type: "chooseCards", cardId: asking.instanceId, cardIds: asking.cardChoice!.options.slice(0, 1) });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    const log = messages(g).slice(start);
    const resolves = log.flatMap((m, i) => (m === "Path to Exile se résout." ? [i] : []));
    const choice = log.findIndex((m) => /choisit une carte pour Path to Exile/.test(m));
    expect(resolves).toHaveLength(1);
    expect(choice).toBeGreaterThan(resolves[0]!);
    expect(g.cards[ours]!.zone).toBe("exile");
  });

  it("piocher zéro carte : « ne pioche aucune carte » plutôt que « pioche 0 carte »", () => {
    const g = structuredClone(newTestGame(2));
    drawCards(g, g.players.p1!, 0);
    expect(g.log.at(-1)!.message).toBe(`${g.players.p1!.name} ne pioche aucune carte.`);
  });

  it("Matt Murdock : la seule cible possible de la capacité réflexe est nommée dans le journal", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", matt);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    for (let i = 0; i < 6 && !abilitiesOnStack(g).some((s) => g.cards[s]!.ability?.awaitingDecision); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const trig = abilitiesOnStack(g).find((s) => g.cards[s]!.ability?.awaitingDecision)!;
    expect(trig).toBeDefined();
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "decideOptional", cardId: trig, accept: true });
    expect(messages(g)).toContain(`Capacité réflexe de Matt Murdock, Justice Seeker : ${g.players.p1!.name} vise Matt Murdock, Justice Seeker (seule cible possible).`);
    g = resolveAll(g, 6);
    expect(g.cards[id]!.counters?.["+1/+1"]).toBe(1);
  });

  it("déclaration des attaquants : la vue dit quelles créatures peuvent attaquer (mal d'invocation)", () => {
    let g = toMain(newTestGame(2));
    let ready: string, fresh: string;
    [g, ready] = put(g, "p1", bear("Ours prêt"));
    [g, fresh] = inHand(g, "p1", bear("Ours frais"));
    g = act(g, "p1", { type: "moveCard", cardId: fresh, to: "battlefield", force: true });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    const view = viewFor(g, "p1");
    const find = (id: string) => view.players.p1!.zones.battlefield.find((c) => c.instanceId === id)!;
    expect(find(ready)).toMatchObject({ canAttack: true });
    expect(find(fresh)).toMatchObject({ canAttack: false });
  });

  it("jouer un terrain pendant l'étape de pioche : le refus dit de passer à la phase principale", () => {
    let g = newTestGame(2);
    g = act(g, "p1", { type: "nextStep", to: "draw" });
    const land = fakeCard("Plains", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)", manaCost: "" });
    let id: string;
    [g, id] = inHand(g, "p1", land);
    expect(refuse(g, "p1", { type: "playLand", cardId: id })).toMatch(/passe d'abord à la phase principale/);
  });
});
