// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « defense-partielle-1 » (cartes et lectures dans defense-partielle-1.json).
import lot from "./defense-partielle-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
