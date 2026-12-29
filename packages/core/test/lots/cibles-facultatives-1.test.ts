// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « cibles-facultatives-1 » (cartes et lectures dans cibles-facultatives-1.json).
import lot from "./cibles-facultatives-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
