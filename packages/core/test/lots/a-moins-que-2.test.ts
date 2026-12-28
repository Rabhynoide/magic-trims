// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « a-moins-que-2 » (cartes et lectures dans a-moins-que-2.json).
import lot from "./a-moins-que-2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
