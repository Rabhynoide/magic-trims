import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Texte Oracle exact (Scryfall, 2026-12-11). */
const TEXTES = {
  "Word of Blasting": "Destroy target Wall. It can't be regenerated. Word of Blasting deals damage equal to that Wall's mana value to the Wall's controller.",
  "Parallectric Feedback": "Parallectric Feedback deals damage to target spell's controller equal to that spell's mana value.",
  "Venom Blast": "Target creature you control gets +1/+1 until end of turn. It deals damage equal to its power to up to one other target creature.",
  "Mutiny": "Target creature an opponent controls deals damage equal to its power to another target creature that player controls.",
  "Goblin Tinkerer": "{R}, {T}: Destroy target artifact. That artifact deals damage equal to its mana value to this creature.",
  "Abyssal Hunter": "{B}, {T}: Tap target creature. This creature deals damage equal to its power to that creature.",
  "Creature Bond": "When enchanted creature dies, this Aura deals damage equal to that creature's toughness to the creature's controller.",
  "Jack of Hearts, Volatile Hero": "When Jack of Hearts dies, he deals damage equal to his power to each creature.",
  "Streetwise Negotiator": "This creature assigns combat damage equal to its toughness rather than its power.",
  "Gauntlets of Light": "Enchanted creature gets +0/+2 and assigns combat damage equal to its toughness rather than its power.",
  "Plagon, Lord of the Beach": "{W/U}: Target creature you control assigns combat damage equal to its toughness rather than its power this turn.",
  "Rashida Scalebane": "{T}: Destroy target attacking or blocking Dragon. It can't be regenerated. You gain life equal to its power.",
} as const;

describe("Quantité d'un objet de l'événement ou désigné : lecture", () => {
  const typeLine = (n: string) => (n === "Gauntlets of Light" ? "Enchantment — Aura" : n === "Parallectric Feedback" || n === "Venom Blast" || n === "Mutiny" || n === "Word of Blasting" ? "Instant" : "Creature");
  for (const [nom, texte] of Object.entries(TEXTES)) {
    it(`${nom} : toutes les phrases sont lues`, () => {
      const niveau = cardSupport({ name: nom, typeLine: typeLine(nom), oracleText: texte } as never).level;
      // Mutiny (« that player controls ») reste à lire : seule la morsure d'un adversaire est vérifiée plus bas.
      expect(niveau).toBe(nom === "Mutiny" ? "manual" : "full");
    });
  }

  it("la morsure d'une créature adverse et « up to one other target » se lisent comme une morsure", () => {
    const e = parseSpellEffects("Target creature an opponent controls deals damage equal to its power to up to one other target creature.", "X");
    expect(e.unknown).toEqual([]);
    expect(e.effects[0]).toMatchObject({ type: "bite" });
    expect(e.targets[1]).toMatchObject({ upTo: true });
  });

  it("« to that creature's controller » vise le contrôleur de la cible (damageControllerOf)", () => {
    const e = parseSpellEffects(TEXTES["Word of Blasting"], "Word of Blasting");
    expect(e.effects.at(-1)).toMatchObject({ type: "damageControllerOf", of: 0, amount: { q: { manaValueOf: 0 } } });
  });

  it("Goblin Tinkerer : biteSelf sur la valeur de mana ; Form of the Dinosaur : à vous", () => {
    expect(parseSpellEffects("Destroy target artifact. That artifact deals damage equal to its mana value to this creature.", "Goblin Tinkerer").effects.at(-1)).toMatchObject({ type: "biteSelf", stat: "manaValue" });
    expect(parseSpellEffects("This enchantment deals 15 damage to target creature an opponent controls. That creature deals damage equal to its power to you.", "Form of the Dinosaur").effects.at(-1)).toMatchObject({ type: "biteSelf", toYou: true });
  });
});

describe("Quantité d'un objet désigné : exécution", () => {
  const mur = (nom: string, valeur: number) => fakeCard(nom, { typeLine: "Creature — Wall", power: "0", toughness: "4", manaValue: valeur });
  function poser(g: GameState, joueur: string, carte: CardData): [GameState, string] {
    g = structuredClone(g);
    const id = g.players[joueur]!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...carte, id: g.cards[id]!.cardId };
    g = act(g, joueur, { type: "moveCard", cardId: id, to: "battlefield", force: true });
    delete g.cards[id]!.summoningSick;
    return [g, id];
  }

  it("Word of Blasting : détruit le mur et blesse son contrôleur à hauteur de sa valeur de mana", () => {
    let g = newTestGame(2);
    let cible: string;
    [g, cible] = poser(g, "p2", mur("Mur adverse", 3));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Word of Blasting", { typeLine: "Instant", oracleText: TEXTES["Word of Blasting"], manaCost: "{1}{R}" }), id: g.cards[id]!.cardId };
    g.players.p1!.manaPool.R = 2;
    const avant = g.players.p2!.life;
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: cible }] });
    for (let i = 0; i < 10 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[cible]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(avant - 3);
  });
});
