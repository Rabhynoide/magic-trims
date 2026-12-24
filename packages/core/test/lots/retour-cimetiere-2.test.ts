// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « retour-cimetiere-2 » (cartes et lectures dans retour-cimetiere-2.json).
import lot from "./retour-cimetiere-2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
