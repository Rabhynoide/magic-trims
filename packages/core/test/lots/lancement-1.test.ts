// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « lancement-1 » (cartes et lectures dans lancement-1.json).
import lot from "./lancement-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
