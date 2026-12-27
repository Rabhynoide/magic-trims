// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « maitrise-eau-1 » (cartes et lectures dans maitrise-eau-1.json).
import lot from "./maitrise-eau-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
