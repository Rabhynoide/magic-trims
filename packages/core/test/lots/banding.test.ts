// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « banding » (cartes et lectures dans banding.json).
import lot from "./banding.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
