// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « lancer-gratuit-3 » (cartes et lectures dans lancer-gratuit-3.json).
import lot from "./lancer-gratuit-3.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
