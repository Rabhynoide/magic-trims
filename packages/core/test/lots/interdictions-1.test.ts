// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « interdictions-1 » (cartes et lectures dans interdictions-1.json).
import lot from "./interdictions-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
