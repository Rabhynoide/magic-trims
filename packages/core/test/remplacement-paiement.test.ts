import { describe, expect, it } from "vitest";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { chooseBotAction } from "../src/bot.js";
import { tryActionThrough } from "../src/reducer.js";
import { act, inHand, put, toMain } from "./argentum-helpers.js";

// #505 : un choix de remplacement posé pendant le paiement d'un sort (blessure d'un Talisman payée en lançant).
// Oracle exact (préconstruits) : Talisman of Creativity, The Wanderer.
const TALISMAN = fakeCard("Talisman of Creativity", { typeLine: "Artifact", oracleText: "{T}: Add {C}.\n{T}: Add {U} or {R}. This artifact deals 1 damage to you.", manaCost: "{2}", manaValue: 2 });
const WANDERER = fakeCard("The Wanderer", { typeLine: "Legendary Planeswalker", oracleText: "Prevent all noncombat damage that would be dealt to you and other permanents you control.\n−2: Exile target creature with power 4 or greater.", manaCost: "{3}{W}", manaValue: 4, loyalty: "5" });
// Spark Double devenu une copie de The Wanderer : même texte, pas légendaire.
const WANDERER_COPY = { ...WANDERER, typeLine: "Planeswalker" };
const BLUE = fakeCard("Sort bleu", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{U}", manaValue: 1, colors: ["U"] });
const BLUE_RED = fakeCard("Sort bleu-rouge", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{U}{R}", manaValue: 2, colors: ["U", "R"] });

function setup(): { g: GameState; talisman: string } {
  let g = toMain(newTestGame(2));
  let talisman: string;
  [g, talisman] = put(g, "p1", TALISMAN);
  [g] = put(g, "p1", WANDERER);
  return { g, talisman };
}

describe("Remplacement pendant le paiement d'un sort (#505)", () => {
  it("deux boucliers identiques (deux The Wanderer) : aucune question, la blessure du Talisman est prévenue", () => {
    let { g, talisman } = setup();
    let spell: string;
    [g] = put(g, "p1", WANDERER_COPY);
    [g, spell] = inHand(g, "p1", BLUE);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[spell]!.zone).toBe("stack");
    expect(g.cards[talisman]!.tapped).toBe(true);
    expect(g.players.p1!.life).toBe(life);
  });

  it("paiement impossible découvert après la question : l'action est annulée (733), la partie n'est pas bloquée", () => {
    let { g, talisman } = setup();
    let spell: string;
    // Un second bouclier qui s'épuise : l'ordre change quelque chose, la question est légitime (616.1).
    g = structuredClone(g);
    g.damagePreventions = [{ sourceName: "Bouclier", controllerId: "p1", remaining: 2, toPlayers: ["p1"] }];
    [g, spell] = inHand(g, "p1", BLUE_RED);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    expect(g.replacementChoice?.playerId).toBe("p1");
    const option = g.replacementChoice!.options[0]!.id;
    g = act(g, "p1", { type: "chooseReplacement", optionId: option });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[spell]!.zone).toBe("hand");
    expect(g.cards[talisman]!.tapped).toBeFalsy();
    expect(g.stack).toEqual([]);
    expect(g.log.at(-1)!.message).toMatch(/annulée/);
    // La partie continue : le joueur peut encore agir.
    g = act(g, "p1", { type: "nextStep" });
  });

  it("le bot ne relance pas un sort que le moteur annulerait après la question (#627)", () => {
    let { g } = setup();
    let spell: string;
    g = structuredClone(g);
    g.damagePreventions = [{ sourceName: "Bouclier", controllerId: "p1", remaining: 2, toPlayers: ["p1"] }];
    [g, spell] = inHand(g, "p1", BLUE_RED);
    const cast = { type: "castSpell" as const, cardId: spell };
    expect(tryActionThrough(g, { actorId: "p1", action: cast }).ok).toBe(false);
    const choice = chooseBotAction(g, "p1");
    expect(choice).not.toEqual(expect.objectContaining(cast));
  });
});
