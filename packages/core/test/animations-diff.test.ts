import { describe, expect, it } from "vitest";
import { diffSnapshots, type AnimSnapshot } from "../../app/src/renderer/src/animations-diff.js";

const base = (): AnimSnapshot => ({
  gameId: "g",
  viewerId: "a",
  life: { a: 40, b: 40 },
  hand: { a: 7, b: 7 },
  library: { a: 60, b: 60 },
  cards: new Map(),
  stack: [],
  winners: null,
});

describe("animations de la table : différences entre deux vues", () => {
  it("n'anime rien au premier affichage ni quand la partie change", () => {
    expect(diffSnapshots(null, base())).toEqual([]);
    expect(diffSnapshots({ ...base(), gameId: "x" }, base())).toEqual([]);
  });

  it("pioche : bibliothèque -1 et main +1 (un adversaire : seulement un dos, aucune identité)", () => {
    const next = { ...base(), hand: { a: 7, b: 8 }, library: { a: 60, b: 59 } };
    expect(diffSnapshots(base(), next)).toEqual([{ kind: "draw", playerId: "b", count: 1 }]);
  });

  it("une carte de la bibliothèque mise au cimetière n'est pas une pioche", () => {
    const next = { ...base(), library: { a: 59, b: 60 } };
    expect(diffSnapshots(base(), next)).toEqual([]);
  });

  it("dégâts et gain de PV, secousse à partir de 5", () => {
    const next = { ...base(), life: { a: 33, b: 42 } };
    expect(diffSnapshots(base(), next)).toEqual([
      { kind: "damage", target: { player: "a" }, amount: 7, heal: false, big: true },
      { kind: "damage", target: { player: "b" }, amount: 2, heal: true, big: false },
    ]);
  });

  it("mort, exil, entrée en jeu et sort qui résout", () => {
    const prev = { ...base(), stack: ["s"], cards: new Map([["m", { zone: "battlefield", owner: "a", damage: 0 }], ["x", { zone: "battlefield", owner: "b", damage: 0 }], ["s", { zone: "stack", owner: "a", damage: 0 }]]) };
    const next = { ...base(), cards: new Map([["m", { zone: "graveyard", owner: "a", damage: 0 }], ["x", { zone: "exile", owner: "b", damage: 0 }], ["s", { zone: "battlefield", owner: "a", damage: 0 }]]) };
    const kinds = diffSnapshots(prev, next).map((e) => JSON.stringify(e));
    expect(kinds).toContain('{"kind":"enter","cardId":"s"}');
    expect(kinds).toContain('{"kind":"leave","cardId":"m","to":"graveyard","owner":"a"}');
    expect(kinds).toContain('{"kind":"leave","cardId":"x","to":"exile","owner":"b"}');
    expect(kinds).toContain('{"kind":"resolve","cardId":"s","to":"battlefield"}');
  });

  it("fin de partie : victoire, défaite, égalité", () => {
    expect(diffSnapshots(base(), { ...base(), winners: ["a"] })).toEqual([{ kind: "end", result: "victory" }]);
    expect(diffSnapshots(base(), { ...base(), winners: ["b"] })).toEqual([{ kind: "end", result: "defeat" }]);
    expect(diffSnapshots(base(), { ...base(), winners: [] })).toEqual([{ kind: "end", result: "draw" }]);
  });
});
