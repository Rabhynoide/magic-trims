// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « atraxa-planeswalker-1 » (cartes et lectures dans atraxa-planeswalker-1.json).
import lot from "./atraxa-planeswalker-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
