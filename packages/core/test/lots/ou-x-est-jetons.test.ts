// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « ou-x-est-jetons » (cartes et lectures dans ou-x-est-jetons.json).
import lot from "./ou-x-est-jetons.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
