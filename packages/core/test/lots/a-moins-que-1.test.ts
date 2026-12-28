// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « a-moins-que-1 » (cartes et lectures dans a-moins-que-1.json).
import lot from "./a-moins-que-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
