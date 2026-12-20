// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « faldorn-simples-1 » (cartes et lectures dans faldorn-simples-1.json).
import lot from "./faldorn-simples-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
