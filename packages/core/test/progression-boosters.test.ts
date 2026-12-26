import { describe, expect, it } from "vitest";
import { creerRecherche, indexerBoosters, nomDansLigneDeDeck, tirerBooster, type DonneesBoosters } from "../src/progression/index.js";
import editions from "../src/progression/donnees/editions.json";
import precons from "../../app/src/renderer/src/data/precons.json";

/**
 * Boosters du mode Progression : données générées par `npm run boosters:donnees` (Scryfall + MTGJSON) et tirage à graine.
 */
const donnees = editions as unknown as DonneesBoosters;
const index = indexerBoosters(donnees);

function compte<T>(l: T[], f: (x: T) => string): Record<string, number> {
  const o: Record<string, number> = {};
  for (const x of l) o[f(x)] = (o[f(x)] ?? 0) + 1;
  return o;
}

describe("données de boosters", () => {
  it("couvre les éditions à boosters, sans les éditions écartées", () => {
    expect(donnees.editions.length).toBeGreaterThan(150);
    const codes = new Set(donnees.editions.map((e) => e.code));
    expect(codes.size).toBe(donnees.editions.length);
    for (const c of ["lea", "arn", "mir", "ktk", "m19", "mh2", "cmr", "mkm", "fdn", "eoe"]) expect(codes.has(c), c).toBe(true);
    for (const c of ["mb1", "mb2", "plst", "who", "jmp", "tsb"]) expect(codes.has(c), c).toBe(false);
    // Aucune édition dans le futur.
    expect(donnees.editions.every((e) => e.date <= donnees.genere)).toBe(true);
  });

  it("est cohérent : feuilles, indices et tailles", () => {
    for (const e of donnees.editions) {
      expect(e.r.length, e.code).toBe(e.n.length);
      expect(e.k.length, e.code).toBe(e.n.length);
      expect(e.variantes.length, e.code).toBeGreaterThan(0);
      for (const [poids, contenu] of e.variantes) {
        expect(poids, e.code).toBeGreaterThan(0);
        for (const [f, n] of Object.entries(contenu)) {
          expect(e.feuilles[f], `${e.code}/${f}`).toBeTruthy();
          expect(n).toBeGreaterThan(0);
        }
      }
      for (const [f, feuille] of Object.entries(e.feuilles)) {
        for (let i = 0; i < feuille.p.length; i += 2) {
          expect(feuille.p[i]!, `${e.code}/${f}`).toBeLessThan(e.n.length);
          expect(feuille.p[i + 1]!).toBeGreaterThan(0);
        }
      }
      for (const i of e.n) expect(donnees.noms[i], e.code).toBeTruthy();
    }
  });

  it("reste de taille raisonnable (livré dans l'appli et dans l'image du serveur)", () => {
    expect(JSON.stringify(editions).length).toBeLessThan(2_000_000);
  });
});

describe("tirage d'un booster", () => {
  it("est déterministe : même graine, même booster ; graines voisines, boosters différents", () => {
    const a = tirerBooster(index, "mkm", 42);
    expect(tirerBooster(index, "mkm", 42)).toEqual(a);
    const autres = [1, 2, 3, 4, 5].map((g) => JSON.stringify(tirerBooster(index, "mkm", g)));
    expect(new Set(autres).size).toBeGreaterThan(3);
  });

  it("refuse une édition inconnue", () => {
    expect(() => tirerBooster(index, "zzz", 1)).toThrow(/inconnue/);
  });

  it("donne la taille réelle de chaque produit, pour toutes les éditions, avec des cartes de l'édition", () => {
    for (const e of donnees.editions) {
      const tailles = new Set(e.variantes.map(([, c]) => Object.values(c).reduce((a, b) => a + b, 0)));
      const noms = new Set(e.n.map((i) => donnees.noms[i]));
      for (let g = 0; g < 40; g++) {
        const b = tirerBooster(index, e.code, g * 7919 + 1, { chanceExclusive: 0 });
        expect(tailles.has(b.cartes.length), `${e.code} : ${b.cartes.length} cartes`).toBe(true);
        for (const c of b.cartes) expect(noms.has(c.nom), `${e.code} : ${c.nom}`).toBe(true);
      }
    }
  });

  it("suit les formats vérifiés : Alpha 15 cartes (dont une rare), draft de Khans 15 (terrain, 10 communes, 3 peu communes, 1 rare), jeu de Karlov 14", () => {
    const alpha = tirerBooster(index, "lea", 5);
    expect(alpha.cartes.length).toBe(15);
    expect(alpha.cartes.filter((c) => c.rarete === "r").length).toBe(1);

    let conformes = 0;
    for (let g = 0; g < 400; g++) {
      const r = compte(tirerBooster(index, "ktk", g + 1).cartes, (c) => (c.rarete === "m" ? "r" : c.rarete));
      if (r.b === 1 && r.c === 10 && r.u === 3 && r.r === 1) conformes++;
    }
    // Le booster réel remplace une commune par une carte foil dans un cas sur quatre environ.
    expect(conformes).toBeGreaterThan(400 * 0.6);

    expect(tirerBooster(index, "mkm", 9).cartes.length).toBe(14);
  });

  it("tire des mythiques à peu près une fois sur huit dans l'emplacement rare, sans doublon dans un booster draft", () => {
    let rares = 0;
    let mythiques = 0;
    for (let g = 0; g < 3000; g++) {
      const b = tirerBooster(index, "m19", g + 1);
      for (const c of b.cartes) {
        if (c.rarete === "r") rares++;
        if (c.rarete === "m") mythiques++;
      }
      // Au plus un doublon par booster : la carte foil peut répéter une carte de l'emplacement des communes.
      const noms = b.cartes.map((c) => c.nom).filter((n) => !["Plains", "Island", "Swamp", "Mountain", "Forest"].includes(n));
      expect(noms.length - new Set(noms).size).toBeLessThanOrEqual(1);
    }
    const part = mythiques / (rares + mythiques);
    expect(part).toBeGreaterThan(0.09);
    expect(part).toBeLessThan(0.2);
  });

  it("garde les cartes bannies ou illégales en Commander", () => {
    const lotus = index.editionsDeLaCarte("Black Lotus");
    expect(lotus.map((x) => x.edition.code)).toContain("lea");
    const vus = new Set<string>();
    for (let g = 0; g < 3000 && !vus.has("Black Lotus"); g++) for (const c of tirerBooster(index, "lea", g + 1).cartes) vus.add(c.nom);
    expect(vus.has("Black Lotus")).toBe(true);
  });

  it("équilibre les couleurs des communes d'un booster draft de 10 communes", () => {
    const ed = index.edition("m19")!;
    const couleurDe = new Map<string, number>();
    ed.n.forEach((i, k) => couleurDe.set(donnees.noms[i]!, "0123456789abcdefghijklmnopqrstuv".indexOf(ed.k[k]!)));
    for (let g = 0; g < 200; g++) {
      const b = tirerBooster(index, "m19", g + 1);
      let c = 0;
      for (const carte of b.cartes) if (carte.rarete === "c") c |= couleurDe.get(carte.nom) ?? 0;
      expect(c & 31).toBe(31);
    }
  });
});

describe("cartes exclusives des préconstruits", () => {
  const exclusives = index.exclusivesDe("mkm");

  it("existent pour les éditions rattachées, et ne sortent dans aucun booster ordinaire", () => {
    expect(exclusives.length).toBeGreaterThan(10);
    for (const x of exclusives.slice(0, 20)) {
      expect(x.precon).toBe("mkc");
      expect(index.editionsDeLaCarte(x.nom), x.nom).toEqual([]);
    }
  });

  it("remplacent une carte avec la chance réglée (1 sur 6 au départ)", () => {
    const sans = tirerBooster(index, "mkm", 77, { chanceExclusive: 0 });
    expect(sans.cartes.some((c) => c.exclusivePrecon)).toBe(false);
    const avec = tirerBooster(index, "mkm", 77, { chanceExclusive: 1 });
    expect(avec.cartes.filter((c) => c.exclusivePrecon).length).toBe(1);
    expect(avec.cartes.length).toBe(sans.cartes.length);
    expect(avec.cartes.find((c) => c.exclusivePrecon)?.edition).toBe("mkc");

    let n = 0;
    const total = 6000;
    for (let g = 0; g < total; g++) if (tirerBooster(index, "mkm", g + 1).cartes.some((c) => c.exclusivePrecon)) n++;
    expect(n / total).toBeGreaterThan(0.13);
    expect(n / total).toBeLessThan(0.2);
  });

  it("ne changent rien aux éditions sans préconstruit rattaché", () => {
    expect(index.exclusivesDe("lea")).toEqual([]);
    expect(tirerBooster(index, "lea", 3, { chanceExclusive: 1 })).toEqual(tirerBooster(index, "lea", 3, { chanceExclusive: 0 }));
  });
});

describe("où trouver une carte", () => {
  const file = precons as { decks: { id: string; name: string; set: string; commanders: string[]; cards: string[] }[] };
  const recherche = creerRecherche(index, file.decks);

  it("lit le nom d'une ligne de deck", () => {
    expect(nomDansLigneDeDeck("1 Sol Ring (c21) 263")).toBe("Sol Ring");
    expect(nomDansLigneDeDeck("1 Jean-Luc Picard, Luminary (trc) 7")).toBe("Jean-Luc Picard, Luminary");
  });

  it("donne les éditions à boosters d'une carte, de la plus ancienne à la plus récente", () => {
    const r = recherche.ouTrouver("Lightning Bolt");
    const codes = r.editions.map((e) => e.code);
    expect(codes).toContain("lea");
    expect(r.editions.map((e) => e.date)).toEqual([...r.editions.map((e) => e.date)].sort());
  });

  it("retrouve les préconstruits d'une carte et dit qu'une exclusive vient d'une édition Commander rattachée", () => {
    const x = exclusives0();
    const r = recherche.ouTrouver(x.nom);
    expect(r.editions).toEqual([]);
    expect(r.precons.length).toBeGreaterThan(0);
    expect(r.exclusiveDe).toContainEqual({ editionBooster: "mkm", editionPrecon: "mkc", rarete: x.rarete });
  });

  it("retrouve une carte à deux faces par sa face avant", () => {
    const r = recherche.ouTrouver("Delver of Secrets");
    expect(r.editions.map((e) => e.code)).toContain("isd");
  });
});

function exclusives0() {
  // Une exclusive de Karlov qui figure bien dans un préconstruit du dépôt.
  const fichier = (precons as { decks: { set: string; commanders: string[]; cards: string[] }[] }).decks;
  const lignes = new Set(fichier.filter((d) => d.set === "MKC").flatMap((d) => [...d.commanders, ...d.cards].map(nomDansLigneDeDeck)));
  const x = index.exclusivesDe("mkm").find((e) => lignes.has(e.nom));
  if (!x) throw new Error("aucune exclusive de MKC dans les préconstruits");
  return x;
}

describe("numéros de collection", () => {
  it("chaque carte d'une édition a son numéro ; une illustration alternative est une entrée distincte ; les terrains de base restent une seule entrée", () => {
    for (const e of index.donnees.editions) {
      expect(e.c.length, e.code).toBe(e.n.length);
      e.n.forEach((_, i) => {
        if (e.r[i] === "b") expect(e.c[i], `${e.code} terrain`).toBe("");
      });
    }
    const dmr = index.edition("dmr")!;
    const nbParNom = new Map<number, number>();
    for (const n of dmr.n) nbParNom.set(n, (nbParNom.get(n) ?? 0) + 1);
    expect([...nbParNom.values()].some((v) => v >= 2)).toBe(true);
  });

  it("un booster tiré donne le numéro de chaque carte", () => {
    const b = tirerBooster(index, "mkm", 7);
    for (const c of b.cartes) if (c.rarete !== "b") expect(c.numero, c.nom).not.toBe("");
  });
});
