// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « retour-cimetiere-attache-1 » (cartes et lectures dans retour-cimetiere-attache-1.json).
import lot from "./retour-cimetiere-attache-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
