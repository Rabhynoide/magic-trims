// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « bonus-conferes-1 » (cartes et lectures dans bonus-conferes-1.json).
import lot from "./bonus-conferes-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
