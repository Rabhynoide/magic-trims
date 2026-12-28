// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « tant-que-permanent-1 » (cartes et lectures dans tant-que-permanent-1.json).
import lot from "./tant-que-permanent-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
