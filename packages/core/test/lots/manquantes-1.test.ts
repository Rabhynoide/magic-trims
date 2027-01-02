// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « manquantes-1 » (cartes et lectures dans manquantes-1.json).
import lot from "./manquantes-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
