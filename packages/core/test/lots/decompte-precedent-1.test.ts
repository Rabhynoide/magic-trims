// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « decompte-precedent-1 » (cartes et lectures dans decompte-precedent-1.json).
import lot from "./decompte-precedent-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
