// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « votes-des-salles-1 » (cartes et lectures dans votes-des-salles-1.json).
import lot from "./votes-des-salles-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
