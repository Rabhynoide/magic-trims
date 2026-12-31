// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « precons-lot3-1 » (cartes et lectures dans precons-lot3-1.json).
import lot from "./precons-lot3-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
