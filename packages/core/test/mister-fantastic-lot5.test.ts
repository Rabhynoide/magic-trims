import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";

const addMana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};
const bear = (name = "Ours", extra = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "", ...extra });
const waiting = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);

describe("Mister Fantastic, lot 5 : effets collectifs", () => {
  it("Ultimate Nullification : sacrifie une créature légendaire, exile créatures et cimetières, va au fond de la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let legend: string, mine: string, theirs: string, spell: string, dead: string;
    [g, legend] = place(g, bear("Légende", { typeLine: "Legendary Creature — Human" }), "battlefield", "p1", 0);
    [g, mine] = place(g, bear("Mon ours"), "battlefield", "p1", 0);
    [g, theirs] = place(g, bear("Son ours"), "battlefield", "p2", 0);
    [g, dead] = place(g, bear("Morte"), "hand", "p2", 0);
    g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    [g, spell] = place(g, real("Ultimate Nullification"), "hand", "p1", 0);
    g = addMana(g, "WWWWW");
    g = act(g, "p1", { type: "castSpell", cardId: spell, sacrifice: legend });
    g = resolveAll(g);
    expect(g.cards[mine]!.zone).toBe("exile");
    expect(g.cards[theirs]!.zone).toBe("exile");
    expect(g.cards[legend]!.zone).not.toBe("battlefield");
    expect(g.cards[dead]!.zone).toBe("exile");
    // Le sort lui-même est au fond de la bibliothèque de son propriétaire.
    const bottom = g.players.p1!.zones.library.at(-1)!;
    expect(g.cardData[g.cards[bottom]!.cardId]!.name).toBe("Ultimate Nullification");
    expect(cardSupport(real("Ultimate Nullification")).level).toBe("full");
  });

  it("Tragic Arrogance : le lanceur garde un permanent de chaque type par joueur, les autres non-terrains sont sacrifiés", () => {
    let g = toMain(newTestGame(2));
    const ids: Record<string, string> = {};
    const put = (player: string, name: string, card: ReturnType<typeof bear>) => ([g, ids[name]] = place(g, card, "battlefield", player, 0));
    put("p1", "c1", bear("Créature A"));
    put("p1", "c2", bear("Créature B"));
    put("p1", "art", fakeCard("Artefact A", { typeLine: "Artifact" }));
    put("p1", "land", fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }));
    put("p2", "d1", bear("Créature C"));
    put("p2", "d2", bear("Créature D"));
    put("p2", "ench", fakeCard("Enchantement B", { typeLine: "Enchantment" }));
    let spell: string;
    [g, spell] = place(g, real("Tragic Arrogance"), "hand", "p1", 0);
    g = addMana(g, "WWWWW");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // Un artefact (p1 seulement, choisi d'office), une créature par joueur (choix), un enchantement (p2, d'office).
    let w = waiting(g);
    for (let i = 0; i < 6 && w; i++) {
      const options = w.cardChoice!.options;
      const want = options.includes(ids.c1!) ? [ids.c1!, ids.d2!] : [options[0]!];
      g = act(g, "p1", { type: "chooseCards", cardId: w.instanceId, cardIds: want });
      g = resolveAll(g);
      w = waiting(g);
    }
    expect(g.cards[ids.c1!]!.zone).toBe("battlefield");
    expect(g.cards[ids.c2!]!.zone).not.toBe("battlefield");
    expect(g.cards[ids.d2!]!.zone).toBe("battlefield");
    expect(g.cards[ids.d1!]!.zone).not.toBe("battlefield");
    expect(g.cards[ids.art!]!.zone).toBe("battlefield");
    expect(g.cards[ids.ench!]!.zone).toBe("battlefield");
    expect(g.cards[ids.land!]!.zone).toBe("battlefield");
    expect(cardSupport(real("Tragic Arrogance")).level).toBe("full");
  });

  it("Alicia Masters : à la fin du tour, chaque joueur reprend ses créatures", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, steal: string;
    [g] = place(g, real("Alicia Masters, Skilled Sculptor"), "battlefield", "p1", 0);
    [g, theirs] = place(g, bear("Son ours"), "battlefield", "p2", 0);
    [g, steal] = place(g, fakeCard("Contrôle", { typeLine: "Instant", manaCost: "", oracleText: "Gain control of target creature." }), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: steal, targets: [{ kind: "card", id: theirs }] });
    g = resolveAll(g);
    expect(g.cards[theirs]!.controllerId).toBe("p1");
    // Le contrôle ne change pas avant la fin du tour : on avance étape par étape jusqu'à l'étape de fin.
    for (let i = 0; i < 10 && g.turn.step !== "end"; i++) g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    g = resolveAll(g);
    expect(g.turn.step).toBe("end");
    expect(g.cards[theirs]!.controllerId).toBe("p2");
    expect(cardSupport(real("Alicia Masters, Skilled Sculptor")).level).toBe("full");
  });
});
