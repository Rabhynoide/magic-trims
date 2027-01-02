// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « manquantes-s2 » (cartes et lectures dans manquantes-s2.json).
import lot from "./manquantes-s2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
