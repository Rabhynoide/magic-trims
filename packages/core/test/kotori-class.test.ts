import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { classLevelText, isClassText } from "../src/text.js";
import { abilitiesOf } from "../src/triggers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex, act, fails, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const ROCK = fakeCard("Rock", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, colors: [], oracleText: "" });
const CLASS = () => real("Artificer Class");

describe("Classes : niveaux (Artificer Class)", () => {
  it("lit les niveaux du texte Oracle", () => {
    const text = CLASS().oracleText;
    expect(isClassText(text)).toBe(true);
    const l1 = classLevelText(text, 1);
    expect(l1).toContain("costs {1} less");
    expect(l1).toContain("{1}{U}: Level 2");
    expect(l1).not.toContain("reveal cards");
    expect(l1).not.toContain("Level 3");
    const l3 = classLevelText(text, 3);
    expect(l3).toContain("copy of target artifact");
    expect(l3).not.toContain("Level");
  });

  it("l'Artificer Class arrive au niveau 1, monte au niveau 2 puis 3 (à la vitesse d'un rituel)", () => {
    let g = toMain(newTestGame(2));
    let cls: string;
    [g, cls] = place(g, CLASS(), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cls }));
    expect(g.cards[cls]!.counters["niveau"]).toBe(1);
    // Niveau 1 : pas encore le niveau 3.
    expect(abilitiesOf(g.cardData[g.cards[cls]!.cardId]).activated.map((a) => a.text)).toEqual(["{1}{U}: Level 2"]);
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: cls, index: abilityIndex(g, cls, "Level 2") }));
    expect(g.cards[cls]!.counters["niveau"]).toBe(2);
    expect(abilitiesOf(g.cardData[g.cards[cls]!.cardId]).activated.map((a) => a.text)).toEqual(["{5}{U}: Level 3"]);
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 6 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: cls, index: abilityIndex(g, cls, "Level 3") }));
    expect(g.cards[cls]!.counters["niveau"]).toBe(3);
    expect(abilitiesOf(g.cardData[g.cards[cls]!.cardId]).activated).toEqual([]);
    // Quittant le champ de bataille, elle redevient la carte d'origine.
    g = act(g, "p1", { type: "moveCard", cardId: cls, to: "graveyard", force: true });
    expect(g.cardData[g.cards[cls]!.cardId]!.oracleText).toContain("Level 3");
  });

  it("le niveau 3 n'est pas disponible avant le niveau 2", () => {
    let g = toMain(newTestGame(2));
    let cls: string;
    [g, cls] = place(g, CLASS(), "hand");
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cls }));
    expect(() => abilityIndex(g, cls, "Level 3")).toThrow();
  });

  it("niveau 3 : à la fin du tour, un jeton copie d'un artefact", () => {
    let g = toMain(newTestGame(2));
    let cls: string, rock: string;
    [g, rock] = place(g, ROCK, "battlefield");
    [g, cls] = place(g, CLASS(), "battlefield");
    // Posée directement sur le champ de bataille : niveau 1, on la monte.
    expect(g.cards[cls]!.counters["niveau"]).toBe(1);
    for (const [n, mana] of [[2, 2], [3, 6]] as const) {
      g = act(g, "p1", { type: "adjustMana", mana: "U", delta: mana });
      g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: cls, index: abilityIndex(g, cls, `Level ${n}`) }));
    }
    g = act(g, "p1", { type: "nextStep", to: "end" });
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (pending) g = act(g, "p1", { type: "chooseTargets", cardId: pending.instanceId, targets: [{ kind: "card", id: rock }] });
    g = resolveAll(g);
    const rocks = Object.values(g.cards).filter((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === "Rock");
    expect(rocks.length).toBe(2);
    void fails;
  });

  it("niveau 2 : révèle jusqu'à un artefact, le met en main, le reste au fond de la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let cls: string;
    [g, cls] = place(g, CLASS(), "battlefield");
    // Bibliothèque : on place un artefact sous deux cartes d'autre type.
    g = structuredClone(g);
    const lib = g.players.p1!.zones.library;
    const [a, b, c] = lib;
    g.cardData[g.cards[a!]!.cardId] = { ...g.cardData[g.cards[a!]!.cardId]!, typeLine: "Creature — Bear" };
    g.cardData[g.cards[b!]!.cardId] = { ...g.cardData[g.cards[b!]!.cardId]!, typeLine: "Land" };
    g.cardData[g.cards[c!]!.cardId] = { ...g.cardData[g.cards[c!]!.cardId]!, typeLine: "Artifact" };
    const handBefore = g.players.p1!.zones.hand.length;
    const libBefore = lib.length;
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 2 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: cls, index: abilityIndex(g, cls, "Level 2") }));
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand).toContain(c);
    expect(g.players.p1!.zones.hand.length).toBe(handBefore + 1);
    // Les deux cartes révélées retournent au fond.
    expect(g.players.p1!.zones.library.length).toBe(libBefore - 1);
    expect(g.players.p1!.zones.library.slice(-2).sort()).toEqual([a, b].sort());
  });

  it("le support de la carte compte les niveaux (le texte du niveau 2 reste à lire)", () => {
    const unknown = cardSupport(CLASS()).unknown;
    expect(unknown.join("\n")).not.toMatch(/Level/);
  });
});
