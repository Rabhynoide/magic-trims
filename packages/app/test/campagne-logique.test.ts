import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { CarteCollection, DonneesBoosters } from "@magic-trims/core";
import { apercuEditions, carteOuverte, cleCarte, compteParEdition, comparerNumeros, couleursDe, editionsHorsBoosters, ensembleCollection, entreesEdition, filtrer, pourcentage, SANS_FILTRE, type InfosCarte } from "../src/renderer/src/campagne/logique";
import { messageErreur } from "../src/renderer/src/campagne/useCampagne";
import { envoyer, nouvelIdentifiant, operationEnAttente, reponseDefinitive, type Operation, type Stockage } from "../src/renderer/src/campagne/operations";

const donnees = JSON.parse(readFileSync(new URL("../../core/src/progression/donnees/editions.json", import.meta.url), "utf8")) as DonneesBoosters;
const edition = donnees.editions.find((e) => e.r.length > 200)!;
const carte = (edition: string, numero: string, nom = "x"): CarteCollection => ({ nom, edition, numero, depuis: 1 });

describe("collection par édition + numéro", () => {
  it("une même carte d'une autre édition ou d'une autre illustration est une carte de plus", () => {
    const s = ensembleCollection([carte("MKM", "10"), carte("mkm", "10"), carte("mkm", "300"), carte("c21", "10")]);
    expect(s.size).toBe(3);
    expect(s.has(cleCarte("mkm", "300"))).toBe(true);
  });

  it("compte les cartes possédées par édition", () => {
    const m = compteParEdition([carte("mkm", "1"), carte("mkm", "2"), carte("c21", "9")]);
    expect(m.get("mkm")).toBe(2);
    expect(m.get("c21")).toBe(1);
  });

  it("l'aperçu donne possédées / total sans les terrains de base, jamais plus que le total", () => {
    const lignes = apercuEditions(donnees, new Map([[edition.code, 3]]));
    const l = lignes.find((x) => x.code === edition.code)!;
    expect(l.possedees).toBe(3);
    expect(l.total).toBe(edition.r.split("").filter((r) => r !== "b").length);
    expect(apercuEditions(donnees, new Map([[edition.code, 99999]])).find((x) => x.code === edition.code)!.possedees).toBe(l.total);
    // plus récentes d'abord
    expect(lignes[0]!.date >= lignes[lignes.length - 1]!.date).toBe(true);
  });

  it("repère les éditions possédées sans booster (cartes de préconstruits)", () => {
    expect(editionsHorsBoosters(donnees, new Map([["zzz", 4], [edition.code, 1]]))).toEqual([{ code: "zzz", possedees: 4 }]);
  });

  it("le classeur marque les cartes possédées et ignore les terrains de base", () => {
    const premier = edition.c.find((_, i) => edition.r[i] !== "b")!;
    const entrees = entreesEdition(donnees, edition, new Set([cleCarte(edition.code, premier)]));
    expect(entrees.filter((e) => e.possedee)).toHaveLength(1);
    expect(entrees.some((e) => e.rarete === "b")).toBe(false);
    expect(entrees.length).toBe(edition.r.split("").filter((r) => r !== "b").length);
  });

  it("lit les couleurs et trie les numéros dans l'ordre naturel", () => {
    expect(couleursDe((1 | 16).toString(32))).toEqual(["W", "G"]);
    expect(couleursDe("0")).toEqual([]);
    expect(["10", "9", "100", "10a"].sort(comparerNumeros)).toEqual(["9", "10", "10a", "100"]);
  });

  it("le pourcentage ne dit 100 que si tout est là", () => {
    expect(pourcentage(0, 0)).toBe(0);
    expect(pourcentage(280, 281)).toBe(99);
    expect(pourcentage(281, 281)).toBe(100);
  });
});

describe("filtres du classeur", () => {
  const liste = [
    { nom: "Lightning Bolt", numero: "1", rarete: "c" as const, couleurs: ["R" as const], possedee: true },
    { nom: "Counterspell", numero: "2", rarete: "u" as const, couleurs: ["U" as const], possedee: false },
    { nom: "Sol Ring", numero: "3", rarete: "r" as const, couleurs: [], possedee: false },
    { nom: "Éowyn, Shieldmaiden", numero: "4", rarete: "m" as const, couleurs: ["W" as const, "R" as const], possedee: true },
  ];
  const nom = (e: { nom: string }) => e.nom;
  const infos = new Map<string, InfosCarte>([
    ["1", { typeLine: "Instant", peutEtreCommandant: false, geree: true }],
    ["2", { typeLine: "Instant", peutEtreCommandant: false, geree: false }],
    ["3", { typeLine: "Artifact", peutEtreCommandant: false, geree: true }],
    ["4", { typeLine: "Legendary Creature — Human", peutEtreCommandant: true, geree: true }],
  ]);
  const noms = (f: Partial<typeof SANS_FILTRE>, i: typeof infos | null = infos) => filtrer(liste, { ...SANS_FILTRE, ...f }, nom, i).map((e) => e.nom);

  it("filtre par possession, couleur, rareté et nom (sans accents)", () => {
    expect(noms({ possession: "manquantes" })).toEqual(["Counterspell", "Sol Ring"]);
    expect(noms({ possession: "possedees" })).toEqual(["Lightning Bolt", "Éowyn, Shieldmaiden"]);
    expect(noms({ couleurs: ["R"] })).toEqual(["Lightning Bolt", "Éowyn, Shieldmaiden"]);
    expect(noms({ couleurs: ["C"] })).toEqual(["Sol Ring"]);
    expect(noms({ raretes: ["m", "r"] })).toEqual(["Sol Ring", "Éowyn, Shieldmaiden"]);
    expect(noms({ recherche: "eowyn" })).toEqual(["Éowyn, Shieldmaiden"]);
  });

  it("filtre par type, commandant possible et prise en charge du moteur", () => {
    expect(noms({ type: "Instant" })).toEqual(["Lightning Bolt", "Counterspell"]);
    expect(noms({ commandants: true })).toEqual(["Éowyn, Shieldmaiden"]);
    expect(noms({ moteur: "non-geres" })).toEqual(["Counterspell"]);
    expect(noms({ moteur: "geres", type: "Artifact" })).toEqual(["Sol Ring"]);
  });

  it("sans les données de l'édition, un filtre avancé n'affiche rien plutôt que des erreurs", () => {
    expect(noms({ type: "Instant" }, null)).toEqual([]);
    expect(noms({}, null)).toHaveLength(4);
  });
});

function stockage(): Stockage & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}
const conn = { url: "http://x", token: "t" };
const resultat = { rejoue: false, type: "booster" as const, prix: 100, source: "mkm", cartes: [], piecesDoublons: 0, pieces: 5 };

describe("achats rejouables sans double débit", () => {
  it("garde la demande après une coupure et la renvoie avec le même identifiant", async () => {
    const s = stockage();
    const op: Operation = { opId: nouvelIdentifiant(), demande: { type: "booster" }, depuis: 1 };
    const vus: string[] = [];
    const r1 = await envoyer("c", conn, op, async (_c, o) => (vus.push(o.opId), { ok: false, error: "coupure", status: 0 }), s);
    expect(r1.ok).toBe(false);
    expect(operationEnAttente("c", s)?.opId).toBe(op.opId);
    const r2 = await envoyer("c", conn, operationEnAttente("c", s)!, async (_c, o) => (vus.push(o.opId), { ok: true, value: { ...resultat, rejoue: true } }), s);
    expect(r2.ok).toBe(true);
    expect(vus).toEqual([op.opId, op.opId]);
    expect(operationEnAttente("c", s)).toBeNull();
  });

  it("oublie la demande quand le serveur refuse pour de bon, la garde sur une erreur serveur", async () => {
    const s = stockage();
    const op: Operation = { opId: "a", demande: { type: "precon", preconId: "p" }, depuis: 1 };
    await envoyer("c", conn, op, async () => ({ ok: false, error: "pas assez de pièces", status: 422 }), s);
    expect(operationEnAttente("c", s)).toBeNull();
    await envoyer("c", conn, op, async () => ({ ok: false, error: "boum", status: 500 }), s);
    expect(operationEnAttente("c", s)?.opId).toBe("a");
    expect(reponseDefinitive({ ok: false, error: "", status: 503 })).toBe(false);
    expect(reponseDefinitive({ ok: false, error: "", status: 409 })).toBe(true);
  });

  it("deux comptes sur le même PC ne partagent pas leur demande en attente", async () => {
    const s = stockage();
    await envoyer("a", conn, { opId: "1", demande: { type: "booster" }, depuis: 1 }, async () => ({ ok: false, error: "", status: 0 }), s);
    expect(operationEnAttente("b", s)).toBeNull();
  });
});

describe("carte d'un booster ouvert", () => {
  const cartes = new Map([["dtk/10", { name: "Roast" }], ["m20/270", { name: "Mountain" }], ["dtk/256", { name: "Swamp" }], ["dtk/257", { name: "Swamp" }]]);

  it("retrouve la carte par son numéro, et un terrain de base (sans numéro) par son nom dans son édition", () => {
    expect(carteOuverte(cartes, { edition: "DTK", numero: "10", nom: "Roast" })).toBe(cartes.get("dtk/10"));
    expect(carteOuverte(cartes, { edition: "DTK", numero: "", nom: "Swamp" })).toBe(cartes.get("dtk/256"));
    expect(carteOuverte(cartes, { edition: "DTK", numero: "", nom: "Mountain" })).toBeUndefined();
    expect(carteOuverte(null, { edition: "DTK", numero: "", nom: "Swamp" })).toBeUndefined();
  });
});

describe("messages d'erreur du serveur du groupe", () => {
  it("dit que le serveur est trop ancien quand il ne connaît pas l'adresse, et garde les autres messages", () => {
    expect(messageErreur({ status: 404, error: "Adresse inconnue." })).toBe("Le serveur du groupe est trop ancien pour cette fonction : il doit être mis à jour.");
    expect(messageErreur({ status: 404, error: "Deck inconnu." })).toBe("Deck inconnu.");
  });
});
