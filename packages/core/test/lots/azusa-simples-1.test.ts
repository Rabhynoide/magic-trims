// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « azusa-simples-1 » (cartes et lectures dans azusa-simples-1.json).
import lot from "./azusa-simples-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
