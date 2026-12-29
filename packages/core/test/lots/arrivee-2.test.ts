// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « arrivee-2 » (cartes et lectures dans arrivee-2.json).
import lot from "./arrivee-2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
