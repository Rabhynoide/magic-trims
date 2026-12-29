// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « equipements-1 » (cartes et lectures dans equipements-1.json).
import lot from "./equipements-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
