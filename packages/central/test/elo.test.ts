import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { indexerBoosters, niveauConseille, type DonneesBoosters, type PreconPourRecherche } from "@magic-trims/core";
import { attendu, calculerElo, ecartElo, type ParticipantElo } from "../src/elo.js";
import { ProgressionStore, type DonneesProgression } from "../src/progression.js";
import { CentralStore, } from "../src/store.js";
import { nodeSql } from "../src/server.js";
import { ELO, PRECONS_DE_DEPART } from "../src/progression-reglages.js";

const h = (id: string, elo: number, gagnant: boolean, parties = 20): ParticipantElo => ({ id, elo, parties, gagnant, bot: false });
const b = (id: string, elo: number, gagnant = false): ParticipantElo => ({ id, elo, parties: 0, gagnant, bot: true });

describe("calcul de l'Elo", () => {
  it("à deux joueurs égaux : ±K/2", () => {
    const r = calculerElo([h("a", 1000, true), h("b", 1000, false)]);
    expect(r.get("a")).toBe(1010);
    expect(r.get("b")).toBe(990);
  });
  it("un débutant qui bat un joueur fort gagne plus (K provisoire 40)", () => {
    const r = calculerElo([h("fort", 1400, false), h("nouveau", 1000, true, 0)]);
    expect(r.get("nouveau")! - 1000).toBeGreaterThan(30);
    expect(r.get("fort")!).toBeGreaterThan(1380);
  });
  it("à quatre : le vainqueur a battu les trois autres, les pertes se partagent", () => {
    const r = calculerElo([h("a", 1000, true), h("b", 1000, false), h("c", 1000, false), h("d", 1000, false)]);
    expect(r.get("a")).toBe(1010); // 3 duels × 0,5 × K 20 ÷ 3 adversaires
    expect(r.get("b")).toBe(997); // 1 duel × 0,5 × 20 ÷ 3 : la somme reste proche de zéro
  });
  it("sans vainqueur, ou entre équipiers seulement : rien ne change", () => {
    expect(calculerElo([h("a", 1000, false), h("b", 1100, false)]).get("a")).toBe(1000);
    expect(calculerElo([h("a", 1000, true), h("b", 1100, true)]).get("b")).toBe(1100);
  });
  it("un bot a un Elo fixe : il ne figure pas dans les résultats mais compte comme adversaire", () => {
    const r = calculerElo([h("a", 1000, true), b("bot", 1400)]);
    expect(r.has("bot")).toBe(false);
    expect(r.get("a")! - 1000).toBeGreaterThan(10);
  });
  it("jamais sous le plancher", () => {
    expect(calculerElo([h("a", ELO.plancher, false, 0), h("b", 2000, true)]).get("a")).toBe(ELO.plancher);
  });
  it("attendu est symétrique", () => {
    expect(attendu(1000, 1000)).toBeCloseTo(0.5);
    expect(attendu(1200, 1000) + attendu(1000, 1200)).toBeCloseTo(1);
  });
  it("écart de victoire : moyenne des humains battus, sans bots ni équipiers", () => {
    const tous = [h("a", 1000, true), h("e", 1900, true), h("x", 1200, false), h("y", 1400, false), b("bot", 2500)];
    expect(ecartElo(tous[0]!, tous)).toBe(300);
    expect(ecartElo(h("seul", 1000, true), [h("seul", 1000, true), b("bot", 2000)])).toBe(0);
  });
  it("niveau de bot conseillé : le plus proche", () => {
    const n = ELO.niveauxBot;
    expect(niveauConseille(1000, n)).toBe("moyen");
    expect(niveauConseille(700, n)).toBe("facile");
    expect(niveauConseille(1085, n)).toBe("difficile");
    expect(niveauConseille(3000, n)).toBe("expert");
  });
});

const lire = (chemin: string) => JSON.parse(readFileSync(new URL(chemin, import.meta.url), "utf8"));
const donnees: DonneesProgression = {
  index: indexerBoosters(lire("../../core/src/progression/donnees/editions.json") as DonneesBoosters),
  precons: (lire("../../app/src/renderer/src/data/precons.json").decks as PreconPourRecherche[]).map((d) => ({ id: d.id, name: d.name, set: d.set, commanders: d.commanders, cards: d.cards })),
};
let n = 0;
function table(...comptes: string[]): ProgressionStore {
  const prog = new CentralStore(nodeSql(":memory:")).enableProgression(donnees);
  for (const c of comptes) prog.choisirDepart(c, `op-${++n}`, PRECONS_DE_DEPART[0]!);
  return prog;
}

describe("Elo dans les gains de partie", () => {
  it("démarre à 1000 et se met à jour une seule fois par partie", () => {
    const prog = table("a", "b");
    expect(prog.etat("a").elo).toEqual({ elo: 1000, parties: 0, victoires: 0, provisoire: true });
    const partie = { id: "g1", joueurs: [{ discordId: "a", issue: "victoire" as const }, { discordId: "b", issue: "defaite" as const }] };
    const [ga, gb] = prog.verserGains(partie);
    expect(ga!.elo).toEqual({ avant: 1000, apres: 1020, provisoire: true });
    expect(gb!.elo!.apres).toBe(980);
    const rejoue = prog.verserGains(partie);
    expect(rejoue[0]).toMatchObject({ deja: true, pieces: 0, elo: { avant: 1000, apres: 1020 } });
    expect(prog.etat("a").elo).toMatchObject({ elo: 1020, parties: 1, victoires: 1 });
    expect(prog.etat("b").elo).toMatchObject({ elo: 980, parties: 1, victoires: 0 });
  });
  it("le bonus de victoire dépend de l'écart d'Elo d'avant la partie", () => {
    const prog = table("fort", "debutant");
    // Le « fort » monte à plus de 1200 en gagnant des parties (K 40 puis 20) : on triche en réglant la base.
    (prog as unknown as { sql: { run(q: string, ...a: unknown[]): void } }).sql.run("INSERT INTO prog_elo (discord_id, elo, parties, victoires) VALUES (?, ?, ?, ?)", "fort", 1350, 30, 20);
    const [d, f] = prog.verserGains({ id: "g2", joueurs: [{ discordId: "debutant", issue: "victoire" }, { discordId: "fort", issue: "defaite" }] });
    expect(d!.pieces).toBe(500);
    expect(f!.pieces).toBe(100);
    expect(prog.etat("debutant").pieces).toBe(500);
    const [f2, d2] = prog.verserGains({ id: "g3", joueurs: [{ discordId: "fort", issue: "victoire" }, { discordId: "debutant", issue: "defaite" }] });
    expect(f2!.pieces).toBe(300); // battre plus faible : tarif de base, jamais de malus
    expect(d2!.pieces).toBe(100);
  });
  it("un abandon est une défaite d'Elo, sans pièce", () => {
    const prog = table("a", "b");
    const [ga, gb] = prog.verserGains({ id: "g4", joueurs: [{ discordId: "a", issue: "abandon" }, { discordId: "b", issue: "victoire" }] });
    expect(ga).toMatchObject({ pieces: 0, elo: { apres: 980 } });
    expect(gb!.elo!.apres).toBe(1020);
  });
  it("contre des bots : l'Elo du niveau compte, un bot vainqueur bat l'humain", () => {
    const prog = table("a");
    const [g] = prog.verserGains({ id: "g5", joueurs: [{ discordId: "a", issue: "defaite" }], bots: ["expert"], botsVainqueurs: ["expert"] });
    expect(g!.elo!.apres).toBeLessThan(1000);
    expect(g!.elo!.apres).toBeGreaterThan(970); // battu par un peu plus fort : perte modérée
    const [v] = prog.verserGains({ id: "g6", joueurs: [{ discordId: "a", issue: "victoire" }], bots: ["facile", "expert"] });
    expect(v!.elo!.apres).toBeGreaterThan(g!.elo!.apres);
  });
  it("sans vainqueur, l'Elo ne bouge pas mais la partie est comptée", () => {
    const prog = table("a", "b");
    prog.verserGains({ id: "g7", joueurs: [{ discordId: "a", issue: "defaite" }, { discordId: "b", issue: "defaite" }] });
    expect(prog.etat("a").elo).toMatchObject({ elo: 1000, parties: 1 });
  });
  it("devient définitif après 10 parties", () => {
    const prog = table("a", "b");
    for (let i = 0; i < ELO.partiesProvisoires; i++) prog.verserGains({ id: `p${i}`, joueurs: [{ discordId: "a", issue: i % 2 ? "victoire" : "defaite" }, { discordId: "b", issue: i % 2 ? "defaite" : "victoire" }] });
    expect(prog.etat("a").elo.provisoire).toBe(false);
  });
  it("classement du groupe : trié par Elo, seulement les joueurs ayant joué (et moi)", () => {
    const prog = table("a", "b", "c");
    prog.verserGains({ id: "g8", joueurs: [{ discordId: "b", issue: "victoire" }, { discordId: "a", issue: "defaite" }] });
    const l = prog.classement([{ discordId: "a", nom: "Alice" }, { discordId: "b", nom: "Bob" }, { discordId: "c", nom: "Cléo" }, { discordId: "z", nom: "Sans compte" }], "c");
    expect(l.map((x) => x.nom)).toEqual(["Bob", "Cléo", "Alice"]);
    expect(l.find((x) => x.nom === "Cléo")).toMatchObject({ moi: true, parties: 0 });
  });
});
