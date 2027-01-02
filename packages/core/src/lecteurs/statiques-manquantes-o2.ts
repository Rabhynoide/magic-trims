/** Cartes Commander manquantes, lot O2 (copies) : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`). */
import type { StaticAbility } from "../statics-types.js";
import { NUMBER_WORDS } from "../text.js";

type Lire = (ligne: string) => StaticAbility | null;

export function lireStatiqueManquantesO2(ligne: string, _lire: Lire): StaticAbility[] | null {
  const l = ligne.trim().replace(/ \([^)]*\)/g, "").replace(/^Imprint — /, "").replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Dynaheir, Invoker Adept.
  if (/^you may activate abilities of other creatures you control as though those creatures had haste$/i.test(l)) return [{ kind: "abilitiesAsHaste", autres: true }];
  // Dermotaxi (614.1c : l'exil fait partie de l'arrivée ; la carte reste liée, 607.2a).
  if (/^as ~ enters, exile a creature card from a graveyard$/i.test(l)) return [{ kind: "enArrivant", action: { a: "exilerDuCimetiere", types: ["Creature"], tous: true } }];
  // Mimeoplasm, Revered One.
  if ((m = /^as ~ enters, exile up to X creature cards from your graveyard\. It enters with (\w+) \+1\/\+1 counters on it for each creature card exiled this way$/i.exec(l)) && NUMBER_WORDS[m[1]!.toLowerCase()]) {
    return [{ kind: "enArrivant", action: { a: "exilerDuCimetiere", types: ["Creature"], jusquaX: { marqueurs: NUMBER_WORDS[m[1]!.toLowerCase()]! } } }];
  }
  // Metamorphic Alteration.
  if (/^as ~ enters, choose a creature$/i.test(l)) return [{ kind: "enArrivant", action: { a: "choisirModele" } }];
  if (/^enchanted creature is a copy of the chosen creature$/i.test(l)) return [{ kind: "hoteCopieChoisie" }];
  // Dinosaur Headdress : le choix est fait par `hoteCopieChoisie`, à chaque attachement ; la première ligne n'a pas d'effet à elle seule.
  if (/^as ~ becomes attached to a creature, choose an exiled creature card used to craft ~$|^equipped creature is a copy of the last chosen card$/i.test(l)) return [{ kind: "hoteCopieChoisie", enAttachant: true }];
  // Vesuvan Doppelganger.
  if ((m = /^you may have ~ enter as a copy of any creature on the battlefield, except it doesn't copy that creature's color and it has "(.+)"$/i.exec(l))) {
    return [{ kind: "enterAsCopy", yours: false, keepOthers: false, except: { abilities: [m[1]!.replace(/~/g, "this creature")] }, extra: { couleurDeSoi: true } }];
  }
  // The Fourteenth Doctor.
  if ((m = /^you may have ~ enter as a copy of an? ([A-Z][a-z]+) card in your graveyard that was put there from your library this turn\. If you do, it gains haste until end of turn$/i.exec(l))) {
    return [{ kind: "enterAsCopy", yours: false, keepOthers: false, cimetiere: { type: m[1]!, own: true, deBibliotheque: true }, extra: { celerite: true } }];
  }
  return null;
}
