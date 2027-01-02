// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « manquantes-o1 » (cartes et lectures dans manquantes-o1.json).
import lot from "./manquantes-o1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
