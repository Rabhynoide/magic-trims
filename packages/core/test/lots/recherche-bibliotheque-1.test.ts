// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « recherche-bibliotheque-1 » (cartes et lectures dans recherche-bibliotheque-1.json).
import lot from "./recherche-bibliotheque-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
