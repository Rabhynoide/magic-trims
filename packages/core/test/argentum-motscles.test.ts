import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { endTurn, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, named, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";

/** Déplace un permanent au cimetière (il meurt), puis résout ce qui se déclenche. */
const kill = (g: GameState, id: string) => resolveAll(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }));

/** Passe au prochain entretien d'Alice (deux joueurs) et résout ses déclencheurs. */
function nextUpkeep(g: GameState): GameState {
  g = endTurn(endTurn(g, "p1"), "p2");
  return resolveAll(g);
}

describe("Mots-clés de permanent définis par leur rappel (lot 7 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Ministrant of Obligation", "Deep Forest Hermit", "Blastoderm", "Arcbound Worker", "Carnage Wurm", "Tyrranax Atrocity", "Deadbridge Goliath", "Brighthearth Banneret", "Batterskull"])
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Afterlife 2 : deux Esprits volants à la mort", () => {
    let g = toMain(newTestGame(2));
    let ministrant: string;
    [g, ministrant] = put(g, "p1", real("Ministrant of Obligation"));
    g = kill(g, ministrant);
    expect(named(g, "p1", "Spirit").length).toBe(2);
  });

  it("Modular : arrive avec ses marqueurs, puis les donne à une créature-artefact en mourant", () => {
    let g = toMain(newTestGame(2));
    let worker: string, thopter: string;
    [g, thopter] = put(g, "p1", real("Ornithopter"), 1);
    [g, worker] = inHand(g, "p1", real("Arcbound Worker"));
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: worker }));
    expect(g.cards[worker]!.counters["+1/+1"]).toBe(1);
    g = act(g, "p1", { type: "moveCard", cardId: worker, to: "graveyard", force: true });
    // La capacité cible une créature-artefact (Ornithopter, seule possible) ; « you may ».
    g = resolveAll(g);
    const decide = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (decide) g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: decide, accept: true }));
    expect(g.cards[thopter]!.counters["+1/+1"]).toBe(1);
  });

  it("Disparition : un marqueur de temps en moins à l'entretien, sacrifiée quand le dernier part", () => {
    let g = toMain(newTestGame(2));
    let hermit: string;
    [g, hermit] = put(g, "p1", real("Deep Forest Hermit"));
    g = resolveAll(g);
    g.cards[hermit]!.counters["time"] = 2;
    g = nextUpkeep(g);
    expect(g.cards[hermit]!.counters["time"]).toBe(1);
    g = nextUpkeep(g);
    expect(g.cards[hermit]!.zone).toBe("graveyard");
  });

  it("Estompement : retirer un marqueur d'estompement, sinon sacrifier", () => {
    let g = toMain(newTestGame(2));
    let derm: string;
    [g, derm] = put(g, "p1", real("Blastoderm"));
    g.cards[derm]!.counters["fade"] = 1;
    g = nextUpkeep(g);
    expect(g.cards[derm]!.counters["fade"] ?? 0).toBe(0);
    expect(g.cards[derm]!.zone).toBe("battlefield");
    g = nextUpkeep(g);
    expect(g.cards[derm]!.zone).toBe("graveyard");
  });

  it("Soif de sang : les marqueurs seulement si un adversaire a reçu des blessures ce tour", () => {
    let g = toMain(newTestGame(2));
    let wurm: string;
    [g, wurm] = inHand(g, "p1", real("Carnage Wurm"));
    g = mana(g, "p1", "GGGGGGG");
    const dry = resolveAll(act(structuredClone(g), "p1", { type: "castSpell", cardId: wurm }));
    expect(dry.cards[wurm]!.counters["+1/+1"] ?? 0).toBe(0);
    let bolt: string;
    [g, bolt] = inHand(g, "p1", { ...creature("Choc", 0, 0), typeLine: "Instant", manaCost: "{R}", oracleText: "Choc deals 2 damage to any target." }, 1);
    g = mana(g, "p1", "R");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] }));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: wurm }));
    expect(g.cards[wurm]!.counters["+1/+1"]).toBe(3);
  });

  it("Toxique 3 : des marqueurs poison en plus des blessures de combat", () => {
    let g = toMain(newTestGame(2));
    let rex: string;
    [g, rex] = put(g, "p1", real("Tyrranax Atrocity"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: rex, defender: "p2" }] });
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect(g.players.p2!.poison).toBe(3);
    expect(g.players.p2!.life).toBeLessThan(40);
    expect(pending(g)).toBeUndefined();
  });

  it("Arme vivante : un Germe 0/0 arrive et l'équipement s'y attache", () => {
    let g = toMain(newTestGame(2));
    let skull: string;
    [g, skull] = put(g, "p1", real("Batterskull"));
    g = resolveAll(g);
    const [germ] = named(g, "p1", "Phyrexian Germ");
    expect(germ).toBeTruthy();
    expect(g.cards[skull]!.attachedTo).toBe(germ);
  });

  it("Récupération : depuis le cimetière, autant de marqueurs que sa force", () => {
    let g = toMain(newTestGame(2));
    let goliath: string, bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, goliath] = put(g, "p1", real("Deadbridge Goliath"));
    g = act(g, "p1", { type: "moveCard", cardId: goliath, to: "graveyard", force: true });
    g = mana(g, "p1", "GGGGGG");
    g = act(g, "p1", { type: "activateAbility", cardId: goliath, index: 0, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(g.cards[goliath]!.zone).toBe("exile");
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(5);
  });
});
