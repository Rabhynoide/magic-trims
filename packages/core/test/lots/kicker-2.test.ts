// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « kicker-2 » (cartes et lectures dans kicker-2.json).
import lot from "./kicker-2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
