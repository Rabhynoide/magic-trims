/** Préconstruits, partie 5c : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot5b.ts`). */
import type { StaticAbility } from "../statics-types.js";
import { lireMotsClesDesSorts } from "./mots-cles-des-sorts.js";

export function lireStatiquePreconsLot5c(ligne: string, lire: (l: string) => StaticAbility | null): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Wort, the Raidmother : « each red or green instant or sorcery spell you cast has conspire » : une couleur et un type de chaque liste.
  if ((m = /^each (white|blue|black|red|green) or (white|blue|black|red|green) (instant|sorcery|creature|artifact|enchantment) or (instant|sorcery|creature|artifact|enchantment) (spell you cast has [a-z]+)$/i.exec(l))) {
    const [type, autreType, suite] = [m[3]!.toLowerCase(), m[4]!.toLowerCase(), m[5]!];
    const dons = [m[1]!, m[2]!].flatMap((couleur) => lireMotsClesDesSorts(`Each ${couleur.toLowerCase()} ${type} ${suite}`, lire) ?? []);
    const [base, autre] = dons;
    if (base?.kind !== "grantSpellKeyword" || autre?.kind !== "grantSpellKeyword" || base.classes?.length !== 1 || autre.classes?.length !== 1) return null;
    return [{ ...base, classes: [{ ...base.classes[0]!, colors: [...(base.classes[0]!.colors ?? []), ...(autre.classes[0]!.colors ?? [])], types: [type, autreType] }] }];
  }
  // Coram : un terrain et un sort par tour, chacun de son côté, depuis n'importe quel cimetière.
  if (/^during each of your turns, you may play a land and cast a spell from among cards in graveyards that were put there from libraries this turn$/i.test(l))
    return [{ kind: "permissionDeJouer", zone: "cimetiere", terrains: [{}], sorts: [{}], quand: "unParTonTour", arrivee: "bibliotheque", tousLesCimetieres: true, parSorte: true }];
  // Professor Hojo : la toute première de ces activations du tour, même faite avant son arrivée.
  if ((m = /^the first activated ability you activate during your turn that targets a creature you control costs \{(\d+)\} less to activate$/i.exec(l)))
    return [{ kind: "abilityCostMod", amount: parseInt(m[1]!, 10), activator: "you", turn: "yours", targeting: { filter: { types: ["creature"], notTypes: [], controller: "you" } }, premiereSurMaCreature: true }];
  return null;
}
