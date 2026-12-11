import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { genererMesure, lireDecksCsv, lireMesureActuelle, majTauxVictoire } from "../../../scripts/bots/taux-victoire.mts";
import { MESURE_CAMPAGNE, tauxVictoireMesure } from "../src/deck/mesure-campagne.js";

const CSV = '﻿"deck";"parties";"victoires";"taux de victoire %";"tours moyens"\r\n"Blame Game";40;16;40;40,8\r\n"Delina (Bahdin)";40;7;17,5;40,1\r\n"Fynn; \"\"v1\"\"";20;5;25;35\r\n';

function dossierCampagne(joueurs: number): string {
  const d = mkdtempSync(join(tmpdir(), "taux-"));
  writeFileSync(join(d, "decks.csv"), CSV);
  writeFileSync(join(d, "campagne.json"), JSON.stringify({ joueurs, moteur: "41", date: "2026-12-11T07:57:29.711Z" }));
  return d;
}

describe("taux de victoire mesurés en campagne (liste des decks)", () => {
  it("lit decks.csv tel que l'écrit la campagne (BOM, guillemets, virgule décimale)", () => {
    expect(lireDecksCsv(CSV)).toEqual([
      { deck: "Blame Game", parties: 40, taux: 40 },
      { deck: "Delina (Bahdin)", parties: 40, taux: 17.5 },
      { deck: 'Fynn; "v1"', parties: 20, taux: 25 },
    ]);
  });

  it("remplace la mesure des decks joués et garde celle des autres", () => {
    const fichier = join(mkdtempSync(join(tmpdir(), "mesure-")), "mesure-campagne.ts");
    writeFileSync(fichier, genererMesure({ "Blame Game": { taux: 45, parties: 40, date: "2026-12-08", moteur: 4 }, "Elven Empire": { taux: 50, parties: 40, date: "2026-12-08", moteur: 4 } }));
    majTauxVictoire(dossierCampagne(4), fichier);
    const m = lireMesureActuelle(readFileSync(fichier, "utf8"));
    expect(m["Blame Game"]).toEqual({ taux: 40, parties: 40, date: "2026-12-11", moteur: 41 });
    expect(m["Elven Empire"]).toEqual({ taux: 50, parties: 40, date: "2026-12-08", moteur: 4 });
    expect(m['Fynn; "v1"']?.taux).toBe(25);
  });

  it("ignore une campagne qui n'est pas à 4 joueurs", () => {
    const fichier = join(mkdtempSync(join(tmpdir(), "mesure-")), "mesure-campagne.ts");
    writeFileSync(fichier, "avant");
    expect(majTauxVictoire(dossierCampagne(2), fichier)).toMatch(/non mis à jour/);
    expect(readFileSync(fichier, "utf8")).toBe("avant");
  });

  it("le fichier embarqué est celui que génère le script", () => {
    const actuel = readFileSync(new URL("../src/deck/mesure-campagne.ts", import.meta.url), "utf8");
    expect(genererMesure(lireMesureActuelle(actuel))).toBe(actuel);
    expect(Object.keys(MESURE_CAMPAGNE.decks).length).toBeGreaterThan(0);
    expect(tauxVictoireMesure("Deck inconnu")).toBeNull();
  });
});
