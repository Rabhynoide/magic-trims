// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « mana-depense-decomptes-1 » (cartes et lectures dans mana-depense-decomptes-1.json).
import lot from "./mana-depense-decomptes-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
