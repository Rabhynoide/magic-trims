// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « auras-enchantees-1 » (cartes et lectures dans auras-enchantees-1.json).
import lot from "./auras-enchantees-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
