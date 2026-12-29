// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « jetons-attaquants-1 » (cartes et lectures dans jetons-attaquants-1.json).
import lot from "./jetons-attaquants-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
