// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « prevention-statique-1 » (cartes et lectures dans prevention-statique-1.json).
import lot from "./prevention-statique-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
