import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 20 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const refuse = (g: GameState, actorId: string, action: GameAction): string => {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée");
  return r.error;
};

const real = (name: string, typeLine: string, oracleText: string, extra: Partial<CardData> = {}): CardData => fakeCard(name, { typeLine, oracleText, ...extra });
const full = (c: CardData) => expect(cardSupport(c)).toMatchObject({ level: "full", unknown: [] });

describe("Bonus temporaires (suite) : lecture", () => {
  it("perte de mots-clés (613.1f) : cible, soi-même, groupe, et « gains … and loses … »", () => {
    full(real("Canopy Claws", "Instant", "Target creature loses flying until end of turn."));
    full(real("Downdraft", "Enchantment", "{G}: Target creature loses flying until end of turn."));
    full(real("Vintara Elephant", "Creature — Elephant", "{3}: This creature loses trample until end of turn."));
    full(real("Canopy Dragon", "Creature — Dragon", "{1}{G}: This creature gains flying and loses trample until end of turn."));
    full(real("Gargoyle Sentinel", "Artifact Creature — Gargoyle", "{3}: Until end of turn, this creature loses defender and gains flying."));
    full(real("Leering Gargoyle", "Creature — Gargoyle", "{T}: This creature gets -2/+2 and loses flying until end of turn."));
    full(real("Crash Landing", "Instant", "Target creature with flying loses flying until end of turn."));
    full(real("Shoal Serpent", "Creature — Serpent", "Landfall — Whenever a land you control enters, this creature loses defender until end of turn."));
  });

  it("« it gets +1/-2 » (la créature de l'événement, bonus signé)", () => {
    full(real("Cave People", "Creature — Human", "Whenever this creature attacks, it gets +1/-2 until end of turn."));
    full(real("Slinking Giant", "Creature — Giant", "Whenever this creature blocks or becomes blocked, it gets -3/-0 until end of turn."));
    full(real("Briar Patch", "Enchantment", "Whenever a creature attacks you, it gets -1/-0 until end of turn."));
  });

  it("Infusion : « as long as you gained life this turn »", () => {
    full(real("Tenured Concocter", "Creature — Vampire", "Infusion — This creature gets +2/+0 as long as you gained life this turn."));
    full(real("Thornfist Striker", "Creature — Elf", "Infusion — Creatures you control get +1/+0 and have trample as long as you gained life this turn."));
  });

  it("« Untap that creature / it » et « They gain … » : les mêmes objets que l'effet précédent", () => {
    full(real("Seedcradle Witch", "Creature — Elf", "{2}{G}{W}: Target creature gets +3/+3 until end of turn. Untap that creature."));
    full(real("Nav Squad Commandos", "Creature — Human", "Battalion — Whenever this creature and at least two other creatures attack, this creature gets +1/+1 until end of turn. Untap it."));
    expect(parseSpellEffects("Target creature gets +3/+3 until end of turn. Untap that creature.", "Test").effects).toMatchObject([{ type: "pumpTarget" }, { type: "untapTarget", target: 0 }]);
    const r = parseSpellEffects("Creatures you control get +1/+0 until end of turn. They gain haste until end of turn.", "Test");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toMatchObject([{ type: "grantAll", power: 1, keywords: ["haste"] }]);
  });

  it("« can't be regenerated this turn » et « can attack this turn as though it didn't have defender »", () => {
    full(real("Furnace Brood", "Creature — Elemental", "{R}: Target creature can't be regenerated this turn."));
    full(real("Engulfing Flames", "Instant", "Engulfing Flames deals 1 damage to target creature. It can't be regenerated this turn."));
    full(real("Krotiq Nestguard", "Creature — Insect", "Defender\n{2}{G}: This creature can attack this turn as though it didn't have defender."));
    full(real("Wall of Wonder", "Creature — Wall", "Defender\n{2}{U}{U}: This creature gets +4/-4 until end of turn and can attack this turn as though it didn't have defender."));
    full(real("Wakestone Gargoyle", "Artifact Creature — Gargoyle", "Defender, flying\n{1}{W}: Creatures you control with defender can attack this turn as though they didn't have defender."));
  });

  it("« Activate no more than twice each turn »", () => {
    full(real("Pit Imp", "Creature — Imp", "Flying\n{B}: This creature gets +1/+0 until end of turn. Activate no more than twice each turn."));
  });
});

describe("Bonus temporaires (suite) : en jeu", () => {
  function setup(extra: Partial<CardData>, name = "Cobaye", other: Partial<CardData> | null = null) {
    let g = structuredClone(newTestGame(2, 7));
    const id = g.players.p1!.zones.hand[0]!;
    const cardId = g.cards[id]!.cardId;
    g.cardData[cardId] = { ...fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra }), id: cardId };
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    delete g.cards[id]!.summoningSick;
    let id2 = "";
    if (other) {
      id2 = g.players.p1!.zones.hand[0]!;
      const cardId2 = g.cards[id2]!.cardId;
      g.cardData[cardId2] = { ...fakeCard("Cible", { typeLine: "Creature — Bird", power: "1", toughness: "1", ...other }), id: cardId2 };
      g = act(g, "p1", { type: "moveCard", cardId: id2, to: "battlefield", force: true });
      delete g.cards[id2]!.summoningSick;
    }
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g.players.p1!.manaPool = { W: 5, U: 5, B: 5, R: 5, G: 5, C: 5 } as never;
    return { g, id, id2 };
  }

  it("Pit Imp : au plus deux activations par tour", () => {
    let { g, id } = setup({ keywords: ["Flying"], oracleText: "Flying\n{B}: This creature gets +1/+0 until end of turn. Activate no more than twice each turn." }, "Pit Imp");
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = resolveAll(g);
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = resolveAll(g);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: id, index: 0 })).toMatch(/pas plus de 2 fois/);
  });

  it("Canopy Dragon : perd le piétinement, gagne le vol (même mot-clé redonné par un effet plus récent)", () => {
    let { g, id } = setup({ keywords: ["Trample"], oracleText: "Trample\n{1}{G}: This creature gains flying and loses trample until end of turn." }, "Canopy Dragon");
    expect(hasKeyword(g, g.cards[id]!, "Trample")).toBe(true);
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[id]!, "Trample")).toBe(false);
    expect(hasKeyword(g, g.cards[id]!, "Flying")).toBe(true);
  });

  it("Downdraft : la cible perd le vol imprimé jusqu'à la fin du tour", () => {
    let { g, id, id2 } = setup({ oracleText: "{G}: Target creature loses flying until end of turn." }, "Downdraft", { keywords: ["Flying"], oracleText: "Flying" });
    expect(hasKeyword(g, g.cards[id2]!, "Flying")).toBe(true);
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0, targets: [{ kind: "card", id: id2 }] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[id2]!, "Flying")).toBe(false);
    expect(creatureStats(g, g.cards[id2]!)).toMatchObject({ power: 1, toughness: 1 });
  });

  it("Krotiq Nestguard : le défenseur n'empêche plus d'attaquer ce tour", () => {
    let { g, id } = setup({ keywords: ["Defender"], oracleText: "Defender\n{2}{G}: This creature can attack this turn as though it didn't have defender." }, "Krotiq Nestguard");
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
    expect(g.cards[id]!.tapped).toBe(true);
  });

  it("Furnace Brood : la régénération est ignorée", () => {
    let { g, id, id2 } = setup({ oracleText: "{R}: Target creature can't be regenerated this turn." }, "Furnace Brood", { oracleText: "{G}: Regenerate this creature." });
    g = act(g, "p1", { type: "activateAbility", cardId: id2, index: 0 });
    g = resolveAll(g);
    expect(g.cards[id2]!.regenerationShield).toBe(true);
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0, targets: [{ kind: "card", id: id2 }] });
    g = resolveAll(g);
    g.cards[id2]!.damage = 5;
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    // Les blessures létales détruisent la créature malgré le bouclier.
    expect(g.cards[id2]!.zone).toBe("graveyard");
  });
});
