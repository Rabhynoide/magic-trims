// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « mots-cles-restants-1 » (cartes et lectures dans mots-cles-restants-1.json).
import lot from "./mots-cles-restants-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
