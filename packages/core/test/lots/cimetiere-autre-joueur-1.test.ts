// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « cimetiere-autre-joueur-1 » (cartes et lectures dans cimetiere-autre-joueur-1.json).
import lot from "./cimetiere-autre-joueur-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
