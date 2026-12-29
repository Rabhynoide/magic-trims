import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import cartes from "./capacite-retardee-suite-oracle.json" with { type: "json" };

// #1191 : les phrases qui parlent des objets de la capacité retardée lui appartiennent (603.7a).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte avec son texte Oracle exact (extrait du bulk Scryfall). */
function real(name: string): CardData {
  const c = cartes.find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  const { power, toughness } = c as { power?: string; toughness?: string };
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, ...(power ? { power, toughness } : {}) });
}

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const ours = (force: string) => fakeCard(`Ours ${force}`, { typeLine: "Creature — Bear", power: force, toughness: "2" });
const jetons = (g: GameState, p = "p1") => g.players[p]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
const enMain = () => act(newTestGame(2, 4), "p1", { type: "nextStep", to: "main1" });

describe("Suite d'une capacité retardée « Whenever … this turn » (#1191)", () => {
  it("les cartes restent gérées", () => {
    for (const { name } of cartes) expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
  });

  it("la phrase suivante fait partie du corps de la capacité retardée", () => {
    const lu = (texte: string) => parseSpellEffects(texte, "Exemple").effects;
    expect(lu("Whenever a creature you control attacks alone this turn, put three +1/+1 counters on it. It gains trample, lifelink, and indestructible until end of turn.")).toEqual([
      { type: "delayedTrigger", once: false, text: "Whenever a creature you control attacks alone, put three +1/+1 counters on it. It gains trample, lifelink, and indestructible until end of turn." },
    ]);
    // Une phrase qui ne parle pas de ces objets reste un effet du sort.
    expect(lu("Whenever a creature you control enters this turn, put a +1/+1 counter on it. Draw a card.")).toMatchObject([{ type: "delayedTrigger" }, { type: "draw" }]);
  });

  it("Dalkovan Encampment : les deux Guerriers attaquent, puis sont sacrifiés à l'étape de fin", () => {
    let g = enMain();
    let terrain: string;
    let ours1: string;
    [g, terrain] = put(g, "p1", real("Dalkovan Encampment"));
    [g, ours1] = put(g, "p1", ours("2"));
    g = structuredClone(g);
    g.cards[terrain]!.tapped = false;
    Object.assign(g.players.p1!.manaPool, { W: 1, C: 2 });
    const index = parsePermanentAbilities(real("Dalkovan Encampment").oracleText, "Dalkovan Encampment").activated.findIndex((a) => /Whenever you attack/.test(a.text));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: terrain, index }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours1, defender: "p2" }] }));
    expect(jetons(g).map((c) => [c.tapped, g.combat!.attackers[c.instanceId]])).toEqual([[true, "p2"], [true, "p2"]]);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(jetons(g)).toHaveLength(0);
    expect(g.players.p1!.zones.battlefield).toContain(terrain);
  });

  it("Surge to Victory : à la blessure de combat, une copie de la carte exilée peut être lancée", () => {
    let g = enMain();
    let attaquant: string;
    [g, attaquant] = put(g, "p1", ours("2"));
    g = structuredClone(g);
    const [surge, rituel] = g.players.p1!.zones.hand as [string, string];
    g.cardData[g.cards[surge]!.cardId] = { ...real("Surge to Victory"), id: g.cards[surge]!.cardId };
    g.cardData[g.cards[rituel]!.cardId] = { ...fakeCard("Soin", { typeLine: "Sorcery", oracleText: "You gain 3 life.", manaCost: "{2}{W}", manaValue: 3 }), id: g.cards[rituel]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: rituel, to: "graveyard", force: true });
    g = structuredClone(g);
    Object.assign(g.players.p1!.manaPool, { R: 10, C: 0 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: surge, targets: [{ kind: "card", id: rituel }] }));
    expect(g.cards[rituel]!.zone).toBe("exile");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attaquant, defender: "p2" }] }));
    const pv = g.players.p1!.life;
    for (let i = 0; i < 60 && g.players.p1!.life === pv && g.turn.step !== "main2"; i++) {
      const choix = g.replacementChoice;
      g = choix ? act(g, choix.playerId, { type: "chooseReplacement", optionId: choix.options[0]!.id }) : g.pendingCast ? act(g, "p1", { type: "castSpell", cardId: g.pendingCast.cardId }) : g.stack.length > 0 ? act(g, g.priority!.playerId, { type: "passPriority" }) : nextStepNoBlocks(g);
    }
    // La force +3 (valeur de mana de la carte exilée) et la copie résolue.
    expect(g.players.p2!.life).toBe(40 - 5);
    expect(g.players.p1!.life).toBe(pv + 3);
  });
});
