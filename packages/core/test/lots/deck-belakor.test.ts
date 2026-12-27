// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « deck-belakor » (cartes et lectures dans deck-belakor.json).
import lot from "./deck-belakor.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
