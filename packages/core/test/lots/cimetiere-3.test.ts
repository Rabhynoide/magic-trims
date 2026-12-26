// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « cimetiere-3 » (cartes et lectures dans cimetiere-3.json).
import lot from "./cimetiere-3.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
