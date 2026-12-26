import { describe, expect, it } from "vitest";
import { fusionnerMesure, genererMesure, lireDecksCsv, lireMesureActuelle } from "../../../scripts/bots/taux-victoire-logique.mjs";
import { MESURE_BENCHMARK, tauxVictoireMesure } from "../src/deck/mesure-benchmark.js";

const CSV = '﻿"deck";"parties";"victoires";"taux de victoire %";"tours moyens"\r\n"Blame Game";40;16;40;40,8\r\n"Delina (Bahdin)";40;7;17,5;40,1\r\n"Fynn; \"\"v1\"\"";20;5;25;35\r\n';
const CFG = { joueurs: 4, moteur: "41", date: "2026-12-11T07:57:29.711Z" };

describe("taux de victoire mesurés en benchmark (liste des decks)", () => {
  it("lit decks.csv tel que l'écrit le benchmark (BOM, guillemets, virgule décimale)", () => {
    expect(lireDecksCsv(CSV)).toEqual([
      { deck: "Blame Game", parties: 40, taux: 40 },
      { deck: "Delina (Bahdin)", parties: 40, taux: 17.5 },
      { deck: 'Fynn; "v1"', parties: 20, taux: 25 },
    ]);
  });

  it("remplace la mesure des decks joués et garde celle des autres", () => {
    const avant = genererMesure({ "Blame Game": { taux: 45, parties: 40, date: "2026-12-08", moteur: 4 }, "Elven Empire": { taux: 50, parties: 40, date: "2026-12-08", moteur: 4 } });
    const m = lireMesureActuelle(fusionnerMesure(avant, CSV, CFG).texte!);
    expect(m["Blame Game"]).toEqual({ taux: 40, parties: 40, date: "2026-12-11", moteur: 41 });
    expect(m["Elven Empire"]).toEqual({ taux: 50, parties: 40, date: "2026-12-08", moteur: 4 });
    expect(m['Fynn; "v1"']?.taux).toBe(25);
  });

  it("ignore un benchmark qui n'est pas à 4 joueurs", () => {
    const r = fusionnerMesure("avant", CSV, { ...CFG, joueurs: 2 });
    expect(r.texte).toBeUndefined();
    expect(r.message).toMatch(/non mis à jour/);
  });

  it("le fichier embarqué est celui que génère le script", () => {
    expect(Object.keys(MESURE_BENCHMARK.decks).length).toBeGreaterThan(0);
    expect(lireMesureActuelle(genererMesure(MESURE_BENCHMARK.decks))).toEqual(MESURE_BENCHMARK.decks);
    expect(tauxVictoireMesure("Deck inconnu")).toBeNull();
  });
});
