// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « remplacements-instead » (cartes et lectures dans remplacements-instead.json).
import lot from "./remplacements-instead.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
