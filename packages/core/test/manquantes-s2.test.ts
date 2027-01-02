// Comportement des effets du lot S2 des cartes manquantes (la lecture et la fumée sont dans `lots/manquantes-s2`).
import { describe, expect, it } from "vitest";
import { hasKeyword } from "../src/combat.js";
import { parseSpellEffects } from "../src/effects.js";
import { applySpellEffects } from "../src/reducer-effets.js";
import { castRestriction, noLoseAtZeroLife } from "../src/statics.js";
import type { CardData, CardInstance, GameState, Zone } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/manquantes-s2.json" with { type: "json" };

const donnee = (nom: string): CardData => {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((x) => x.carte.name === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const creature = (nom: string, force: number, endurance: number, extra: Partial<CardData> = {}): CardData =>
  fakeCard(nom, { typeLine: "Creature — Bear", power: String(force), toughness: String(endurance), manaValue: 2, ...extra });

/** Place une nouvelle carte dans une zone d'un joueur (la dernière carte de sa bibliothèque est renommée). */
function poser(g: GameState, joueur: string, data: CardData, zone: Zone = "battlefield"): string {
  const p = g.players[joueur]!;
  const id = p.zones.library.pop()!;
  const c = g.cards[id]!;
  g.cardData[c.cardId] = { ...data, id: c.cardId };
  c.zone = zone;
  (p.zones as unknown as Record<string, string[]>)[zone]!.push(id);
  return id;
}

type Cible = { kind: "card"; id: string } | { kind: "player"; id: string };
/** Résout les effets d'un texte comme un sort de `p1`. */
function resoudre(g: GameState, texte: string, cibles: Cible[] = [], nom = "~"): GameState {
  const lu = parseSpellEffects(texte, nom, { alternative: true });
  expect(lu.unknown).toEqual([]);
  const src: CardInstance = g.cards[g.players["p1"]!.zones.library.at(-1)!]!;
  applySpellEffects(g, src, lu.effects, cibles, cibles.map(() => true));
  return g;
}
const sort = (g: GameState, carte: string, cibles: Cible[] = []) => resoudre(g, donnee(carte).oracleText, cibles, carte);

describe("cartes manquantes, lot S2", () => {
  it("Command the Dreadhorde blesse du total des valeurs de mana et ramène les cartes sous ton contrôle", () => {
    const g = newTestGame(2);
    const a = poser(g, "p1", creature("A", 2, 2, { manaValue: 3 }), "graveyard");
    const b = poser(g, "p2", creature("B", 2, 2, { manaValue: 2 }), "graveyard");
    const vie = g.players["p1"]!.life;
    sort(g, "Command the Dreadhorde", [{ kind: "card", id: a }, { kind: "card", id: b }]);
    expect(g.players["p1"]!.life).toBe(vie - 5);
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[b]!.controllerId).toBe("p1");
  });

  it("Settle the Wreckage exile seulement les attaquants du joueur ciblé", () => {
    const g = newTestGame(2);
    const a = poser(g, "p2", creature("Attaquant", 2, 2));
    const r = poser(g, "p2", creature("Au repos", 2, 2));
    g.combat = { attackers: { [a]: "p1" }, blockers: {} } as unknown as GameState["combat"];
    sort(g, "Settle the Wreckage", [{ kind: "player", id: "p2" }]);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[r]!.zone).toBe("battlefield");
  });

  it("Olórin's Searing Light exile la plus grande force et, avec la maîtrise, blesse d'autant", () => {
    const g = newTestGame(2);
    const petit = poser(g, "p2", creature("Petit", 1, 1));
    const gros = poser(g, "p2", creature("Gros", 5, 5));
    for (const n of ["I", "J"]) poser(g, "p1", fakeCard(n, { typeLine: "Instant" }), "graveyard");
    const vie = g.players["p2"]!.life;
    sort(g, "Olórin's Searing Light");
    expect(g.cards[gros]!.zone).toBe("exile");
    expect(g.cards[petit]!.zone).toBe("battlefield");
    expect(g.players["p2"]!.life).toBe(vie - 5);
  });

  it("Suspend donne la suspension à la carte exilée", () => {
    const g = newTestGame(2);
    const c = poser(g, "p2", creature("Cible", 2, 2));
    sort(g, "Suspend", [{ kind: "card", id: c }]);
    const exilee = Object.values(g.cards).find((k) => g.cardData[k.cardId]?.name === "Cible")!;
    expect(exilee.zone).toBe("exile");
    expect(exilee.counters["time"]).toBe(2);
    expect(exilee.gainsSuspend).toBe(true);
  });

  it("Zoyowa's Justice mélange la cible dans la bibliothèque de son propriétaire", () => {
    const g = newTestGame(2);
    const c = poser(g, "p2", creature("Cible", 2, 2, { manaValue: 1 }));
    sort(g, "Zoyowa's Justice", [{ kind: "card", id: c }]);
    expect(Object.values(g.cards).filter((k) => g.cardData[k.cardId]?.name === "Cible" && k.zone === "battlefield")).toHaveLength(0);
  });

  it("Avatar's Wrath : « airbend » de toutes les créatures sauf celle choisie", () => {
    const g = newTestGame(2);
    const garde = poser(g, "p1", creature("Gardée", 2, 2));
    const autre = poser(g, "p2", creature("Autre", 2, 2));
    resoudre(g, "Choose up to one target creature, then airbend all other creatures.", [{ kind: "card", id: garde }]);
    expect(g.cards[garde]!.zone).toBe("battlefield");
    const exilee = Object.values(g.cards).find((k) => g.cardData[k.cardId]?.name === "Autre")!;
    expect(exilee.zone).toBe("exile");
    expect(exilee.castPermission).toBeTruthy();
    expect(g.cards[autre]?.zone ?? "exile").toBe("exile");
  });

  it("Sonic met un marqueur sur les créatures avec le flash ou la célérité seulement", () => {
    const g = newTestGame(2);
    const rapide = poser(g, "p1", creature("Rapide", 1, 1, { keywords: ["Haste"] }));
    const lente = poser(g, "p1", creature("Lente", 1, 1));
    resoudre(g, "Put a +1/+1 counter on each creature you control with flash or haste.");
    expect(g.cards[rapide]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[lente]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(hasKeyword(g, g.cards[rapide]!, "Haste")).toBe(true);
  });

  it("Phyrexian Censor limite les sorts non-Phyrexians de chaque joueur, pas les sorts Phyrexians", () => {
    const g = newTestGame(2);
    poser(g, "p1", donnee("Phyrexian Censor"));
    g.players["p2"]!.castHistory = { turn: g.turn.number, spells: [{ typeLine: "Instant" }] } as unknown as GameState["players"][string]["castHistory"];
    expect(castRestriction(g, "p2", "Instant", 1)).toContain("non-Phyrexian");
    expect(castRestriction(g, "p2", "Creature — Phyrexian Wizard", 1)).toBeNull();
  });

  it("Pact Weapon ne protège de la défaite à 0 PV que tant qu'elle est attachée", () => {
    const g = newTestGame(2);
    const arme = poser(g, "p1", donnee("Pact Weapon"));
    expect(noLoseAtZeroLife(g, "p1")).toBe(false);
    g.cards[arme]!.attachedTo = poser(g, "p1", creature("Porteur", 2, 2));
    expect(noLoseAtZeroLife(g, "p1")).toBe(true);
  });

  it("Rowan's Grim Search ne regarde le dessus que si le sort a été marchandé", () => {
    const g = newTestGame(2);
    const dessus = [...g.players["p1"]!.zones.library.slice(0, 4)];
    sort(g, "Rowan's Grim Search");
    // Sans marchandage : deux cartes piochées seulement, rien au cimetière.
    expect(g.players["p1"]!.zones.graveyard.filter((id) => dessus.includes(id))).toHaveLength(0);
  });
});
