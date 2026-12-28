// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « prochaine-fin-1 » (cartes et lectures dans prochaine-fin-1.json).
import lot from "./prochaine-fin-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
