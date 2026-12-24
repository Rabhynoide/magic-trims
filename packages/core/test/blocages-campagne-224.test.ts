import { describe, expect, it } from "vitest";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";
import { act as actPrep } from "./argentum-helpers.js";
import deckLarceny from "./grand-larceny-delicates-oracle.json" with { type: "json" };

/** Met une carte au cimetière de son propriétaire (préparation de test). */
function auCimetiere(g: GameState, player: string, card: ReturnType<typeof bear>): [GameState, string] {
  let id: string;
  [g, id] = place(g, card, "hand", player, 0);
  return [actPrep(g, player, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
}
/** Une carte du fichier Oracle du deck Grand Larceny (texte exact). */
function realLarceny(name: string) {
  const c = (deckLarceny as { name: string; typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string }[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost ?? "", manaValue: 5 });
}
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "" });
const waiting = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);

describe("Blocages de la campagne 224", () => {
  it("Tragic Arrogance : un jeton d'Aura parti avec son hôte sacrifié n'est pas sacrifié une seconde fois", () => {
    let g = toMain(newTestGame(2));
    const ids: Record<string, string> = {};
    const put = (player: string, name: string, card: ReturnType<typeof bear>) => ([g, ids[name]] = place(g, card, "battlefield", player, 0));
    put("p1", "c1", bear("Créature A"));
    put("p1", "ench", fakeCard("Enchantement A", { typeLine: "Enchantment" }));
    put("p2", "hote", bear("Hôte"));
    put("p2", "d2", bear("Créature D"));
    put("p2", "ench2", fakeCard("Enchantement B", { typeLine: "Enchantment" }));
    put("p2", "aura", fakeCard("Aura jeton", { typeLine: "Enchantment — Aura" }));
    g = { ...g, cards: { ...g.cards, [ids.aura!]: { ...g.cards[ids.aura!]!, isToken: true, attachedTo: ids.hote! } } };
    let spell: string;
    [g, spell] = place(g, real("Tragic Arrogance"), "hand", "p1", 0);
    for (const m of "WWWWW") g = act(g, "p1", { type: "adjustMana", mana: m as "W", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    let w = waiting(g);
    for (let i = 0; i < 8 && w; i++) {
      const options = w.cardChoice!.options;
      const want = options.includes(ids.c1!) ? [ids.c1!, ids.d2!] : options.includes(ids.ench!) ? [ids.ench!, ids.ench2!] : [options[0]!];
      g = act(g, "p1", { type: "chooseCards", cardId: w.instanceId, cardIds: want.filter((id) => options.includes(id)) });
      g = resolveAll(g);
      w = waiting(g);
    }
    expect(waiting(g)).toBeUndefined();
    expect(g.cards[ids.hote!]!.zone).not.toBe("battlefield");
    expect(g.cards[ids.d2!]!.zone).toBe("battlefield");
    expect(g.cards[ids.aura!]?.zone).not.toBe("battlefield");
  });

  it("un choix de remplacement posé à un joueur parti prend l'option recommandée au lieu de bloquer la partie", () => {
    let g = toMain(newTestGame(3));
    let big: string, small: string, mimeo: string;
    [g, big] = auCimetiere(g, "p2", bear("Géant"));
    [g, small] = auCimetiere(g, "p1", bear("Lutin"));
    [g, mimeo] = auCimetiere(g, "p3", realLarceny("The Mimeoplasm"));
    g = { ...g, players: { ...g.players, p3: { ...g.players.p3!, hasConceded: true } } };
    // Un effet fait revenir la carte d'un joueur parti : personne ne peut répondre à sa question, la recommandation est prise.
    [g] = place(g, fakeCard("Réanimation", { typeLine: "Sorcery", manaCost: "", oracleText: "Return target creature card from a graveyard to the battlefield." }), "hand", "p1", 0);
    const spell = g.players.p1!.zones.hand[0]!;
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: mimeo }] });
    g = resolveAll(g);
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[big]).toBeDefined();
    expect(g.cards[small]).toBeDefined();
  });
});
