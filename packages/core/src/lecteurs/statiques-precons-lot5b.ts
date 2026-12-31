/** Préconstruits, partie 5b : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot5a.ts`). */
import type { StaticAbility } from "../statics-types.js";
import { NUMBER_WORDS } from "../text.js";

const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? parseInt(mot, 10);

export function lireStatiquePreconsLot5b(ligne: string): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if ((m = /^as (?:~|this [a-z]+) enters, (choose left or right|secretly choose an opponent|choose two colors)$/i.exec(l)))
    return [{ kind: "choixDArrivee", choix: /left/i.test(m[1]!) ? "sens" : /opponent/i.test(m[1]!) ? "adversaireSecret" : "deuxCouleurs" }];
  // Pramikon : comme Mystic Barrier, avec le sens choisi en arrivant.
  if (/^each player may attack only the nearest opponent in the chosen direction and planeswalkers controlled by that opponent$/i.test(l)) return [{ kind: "attaqueDansLaDirection" }];
  // Seal of the Guildpact : « for each of the chosen colors it is ».
  if ((m = /^each spell you cast costs \{(\d+)\} less to cast for each of the chosen colors it is$/i.exec(l))) return [{ kind: "moinsCherParCouleurChoisie", montant: parseInt(m[1]!, 10) }];
  // Henzie : le blitz donné (702.152a) coûte le coût de mana du sort ; il coûte moins par lancement d'un commandant depuis la zone de commandement.
  if ((m = /^each creature spell you cast with mana value (\w+) or greater has blitz\. the blitz cost is equal to its mana cost$/i.exec(l)) && nombre(m[1]!)) return [{ kind: "donneBlitz", minMv: nombre(m[1]!) }];
  if ((m = /^blitz costs you pay cost \{(\d+)\} less for each time you've cast your commander from the command zone this game$/i.exec(l))) return [{ kind: "blitzMoinsCher", montant: parseInt(m[1]!, 10) }];
  return null;
}
