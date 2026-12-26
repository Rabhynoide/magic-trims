// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « cimetiere-autre-joueur-2 » (cartes et lectures dans cimetiere-autre-joueur-2.json).
import lot from "./cimetiere-autre-joueur-2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
