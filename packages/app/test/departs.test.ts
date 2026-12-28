import { describe, expect, it } from "vitest";
import { deckSupportPercent } from "@magic-trims/core";
import { PRECONS_DE_DEPART } from "../../central/src/progression-reglages.js";
import precons from "../src/renderer/src/data/precons.json";
import oracle from "../src/renderer/src/data/precon-oracle.json";
import { PRESENTATION_DEPARTS } from "../src/renderer/src/campagne/departs.js";
import { preconSupport } from "../src/renderer/src/precons.js";
import type { PreconOracle } from "../src/renderer/src/data/precon-types.js";

const nom = (ligne: string) => ligne.replace(/^\d+ (.*?) \([^)]*\).*$/, "$1");
const quantite = (ligne: string) => Number(ligne.split(" ")[0]);
const textes = (oracle as unknown as PreconOracle).cards;
const fiche = (n: string) => textes[n] ?? Object.entries(textes).find(([k]) => k.split(" // ")[0] === n)?.[1];

describe("présentation des decks de départ", () => {
  it("couvre les préconstruits de départ du serveur", () => {
    expect(Object.keys(PRESENTATION_DEPARTS).sort()).toEqual([...PRECONS_DE_DEPART].sort());
  });

  it.each(Object.entries(PRESENTATION_DEPARTS))("%s : cartes clés, créatures et support d'après la liste", (id, p) => {
    const precon = precons.decks.find((d) => d.id === id)!;
    const noms = [...precon.commanders, ...precon.cards].map((l) => nom(l).split(" // ")[0]);
    for (const c of p.cles) expect(noms).toContain(c);
    expect(new Set(p.cles).size).toBe(4);
    expect(p.cadrage).toHaveLength(precon.commanders.length);
    // La face avant seule dit si la carte est une créature dans la bibliothèque.
    const creatures = precon.cards.filter((l) => fiche(nom(l))?.t.split(" // ")[0]!.includes("Creature")).reduce((s, l) => s + quantite(l), 0);
    expect(creatures).toBe(p.creatures);
    expect(deckSupportPercent(preconSupport(precon as never, oracle as unknown as PreconOracle))).toBe(100);
  });
});
