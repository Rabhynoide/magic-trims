/**
 * Ordre des lecteurs de phrase de `parseSpellEffects` : chaque phrase est proposée aux lecteurs dans cet ordre,
 * le premier qui renvoie `true` la consomme. Un motif plus spécifique doit rester AVANT un motif général :
 * ne pas réordonner sans mesure sur tout le bulk (`node scripts/photo-moteur/mesure.mjs`).
 */
import { lireManaAjout } from "./mana-ajout.js";
import { lireIncontrableSi, lireInterdictions } from "./interdictions.js";
import type { Lecteur } from "./contexte.js";
import { lireTete } from "./tete.js";
import { lireEarthbend } from "./earthbend.js";
import { lireVotesDesSalles } from "./votes-des-salles.js";
import { lireManaSuites } from "./mana-suites.js";
import { lireNomExil } from "./nom-exil.js";
import { lireCompteursReflexes } from "./compteurs-reflexes.js";
import { lireConditions } from "./conditions.js";
import { lireCoutAlternatif } from "./cout-alternatif.js";
import { lireDefausseDivers } from "./defausse-divers.js";
import { lireRecherche } from "./recherche.js";
import { lireChoixTable } from "./choix-table.js";
import { lireRevelationRedirection } from "./revelation-redirection.js";
import { lirePileRemplacements } from "./pile-remplacements.js";
import { lireRetardesLancer } from "./retardes-lancer.js";
import { lireDessus } from "./dessus.js";
import { lireRegardMelange } from "./regard-melange.js";
import { lireSuspensionRevelation } from "./suspension-revelation.js";
import { lireAnimation } from "./animation.js";
import { lireForceEnduranceBase } from "./force-endurance-base.js";
import { lireCopies } from "./copies.js";
import { lirePreventionFinTour } from "./prevention-fin-tour.js";
import { lireBlessuresAuLieu, lirePreventionBlessures } from "./prevention-blessures.js";
import { lirePlafondMarqueurs } from "./plafond-marqueurs.js";
import { lireCoutsCibles } from "./couts-cibles.js";
import { lireCimetiereBibliotheque } from "./cimetiere-bibliotheque.js";
import { lireCombatControle } from "./combat-controle.js";
import { lireCopiesSorts } from "./copies-sorts.js";
import { lireDegats } from "./degats.js";
import { lireJetonsMarqueurs } from "./jetons-marqueurs.js";
import { lireJetonsCopies, lireNombreSelonSousType } from "./jetons-copies.js";
import { lireDevientCopie } from "./devient-copie.js";
import { lirePermissionExil } from "./permission-exil.js";
import { lireKicker } from "./kicker.js";
import { lireManaDepense } from "./mana-depense.js";
import { lireLancerGratuit } from "./lancer-gratuit.js";
import { lireCiblesEnNombre } from "./cibles-en-nombre.js";
import { lireFaceAFace } from "./face-a-face.js";
import { lirePermanentsChoisis } from "./permanents-choisis.js";
import { lireControle } from "./controle.js";
import { lireEnPlus } from "./en-plus.js";
import { lireCibleDuJoueur, lireTantQue } from "./tant-que.js";
import { lireJusquAuTour } from "./jusqu-au-tour.js";
import { lireInterdictionsSuite, lireObligationsEtRegeneration } from "./interdictions-suite.js";
import { lireRetraitMarqueurs } from "./retrait-marqueurs.js";
import { lireRemplacementsDuTour } from "./remplacements-du-tour.js";
import { lireSauts } from "./sauts.js";
import { lireImblocables } from "./imblocables.js";
import { lireRestrictionsSuite } from "./restrictions-suite.js";
import { lireTypeAuChoix, lireTypesCreature } from "./types-creature.js";
import { lireContresortsDernierRecours } from "./contresorts-dernier-recours.js";

/** Relit la phrase réécrite par tous les autres lecteurs. */
const autresLecteurs = () => LECTEURS.filter((l) => l !== lireTypes && l !== lireAuChoix);
/** Dernier recours (`effects.ts`) : la phrase entière, que ni les lecteurs, ni les synonymes, ni le découpage n'ont lue. */
export const lireFace: Lecteur = lireFaceAFace(() => LECTEURS);
const lireTypes: Lecteur = lireTypesCreature(autresLecteurs);
const lirePlus: Lecteur = lireEnPlus(() => LECTEURS.filter((l) => l !== lirePlus));
const lireDurees: Lecteur = lireTantQue(() => LECTEURS.filter((l) => l !== lireDurees));
const lireJusquA: Lecteur = lireJusquAuTour(() => LECTEURS.filter((l) => l !== lireJusquA));
const lirePrises: Lecteur = lireControle(() => LECTEURS.filter((l) => l !== lirePrises));
const lireChoisis: Lecteur = lirePermanentsChoisis(() => LECTEURS.filter((l) => l !== lireChoisis));
const lireCibleJoueur: Lecteur = lireCibleDuJoueur(() => LECTEURS.filter((l) => l !== lireCibleJoueur));
const lireAuChoix: Lecteur = lireTypeAuChoix(autresLecteurs);

export const LECTEURS: Lecteur[] = [
  lireImblocables,
  lireIncontrableSi,
  lireAuChoix,
  lireKicker,
  lireManaDepense,
  lireBlessuresAuLieu,
  lireDessus,
  lireNombreSelonSousType,
  lireTete,
  lireObligationsEtRegeneration,
  lireEarthbend,
  lireVotesDesSalles,
  lireManaSuites,
  lireCompteursReflexes,
  lireConditions,
  lireInterdictions,
  lireCoutAlternatif,
  lireNomExil,
  lireDefausseDivers,
  lireRecherche,
  lireChoixTable,
  lireRevelationRedirection,
  lirePileRemplacements,
  lireRetardesLancer,
  lireRegardMelange,
  lireSuspensionRevelation,
  lireAnimation,
  lireForceEnduranceBase,
  lireCopies,
  lireCopiesSorts,
  lirePreventionFinTour,
  lirePreventionBlessures,
  lireCoutsCibles,
  lireCimetiereBibliotheque,
  lireCombatControle,
  lireDegats,
  lireJetonsMarqueurs,
  lireJetonsCopies,
  lireDevientCopie,
  lirePermissionExil,
  lireLancerGratuit,
  lirePlafondMarqueurs,
  lireTypes,
  lireChoisis,
  lireCiblesEnNombre,
  lireRestrictionsSuite,
  lireSauts,
  lireRetraitMarqueurs,
  lireInterdictionsSuite,
  lirePlus,
  lireDurees,
  lireJusquA,
  lirePrises,
  lireCibleJoueur,
  lireRemplacementsDuTour,
  lireManaAjout,
  lireContresortsDernierRecours,
];
