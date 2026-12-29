// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « couleurs-1 » (cartes et lectures dans couleurs-1.json).
import lot from "./couleurs-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
