// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « cimetiere-seuil-1 » (cartes et lectures dans cimetiere-seuil-1.json).
import lot from "./cimetiere-seuil-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
