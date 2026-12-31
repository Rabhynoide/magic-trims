// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « precons-bibliotheque-1 » (cartes et lectures dans precons-bibliotheque-1.json).
import lot from "./precons-bibliotheque-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
