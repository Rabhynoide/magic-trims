// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « objets-resolution-1 » (cartes et lectures dans objets-resolution-1.json).
import lot from "./objets-resolution-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
