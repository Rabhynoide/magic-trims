// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « fin-de-tour-si-1 » (cartes et lectures dans fin-de-tour-si-1.json).
import lot from "./fin-de-tour-si-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
