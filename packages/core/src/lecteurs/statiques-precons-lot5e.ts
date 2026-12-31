/** Préconstruits, partie 5e : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot5d.ts`). */
import { parseCount } from "../statics-filtres.js";
import { parseCopyExceptHook, type StaticAbility } from "../statics-types.js";
import { NUMBER_WORDS } from "../text.js";

const SOI = "(?:~|this (?:creature|permanent|aura|enchantment|artifact))";

export function lireStatiquePreconsLot5e(ligne: string): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Hooded Hydra, Bubble Smuggler : pendant qu'elle se retourne (614.1e), avant les capacités « when ~ is turned face up ».
  if ((m = new RegExp(`^as ${SOI} is turned face up, put (\\w+) (\\+1/\\+1) counters? on it$`, "i").exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    return n > 0 ? [{ kind: "enSeRetournant", marqueurs: { sorte: m[2]!, n } }] : null;
  }
  // Crowd-Control Warden : en arrivant (614.1c) ou en se retournant.
  if ((m = new RegExp(`^as ${SOI} enters or is turned face up, put X (\\+1/\\+1) counters on it, where X is (?:the number of )?(.+)$`, "i").exec(l))) {
    const par = parseCount(m[2]!);
    return par && [{ kind: "entersWithCounters", counter: m[1]!, count: 1, per: par }, { kind: "enSeRetournant", marqueurs: { sorte: m[1]!, n: 1, par } }];
  }
  // Gift of Doom : sans cibler (303.4j) ; laissée sans hôte, l'Aura va au cimetière (704.5m).
  if (new RegExp(`^as ${SOI} is turned face up, you may attach it to a creature$`, "i").test(l)) return [{ kind: "enSeRetournant", attacher: true }];
  // Vesuvan Shapeshifter : le même choix en arrivant et en se retournant ; la copie dure jusqu'à ce qu'il soit retourné face cachée.
  if ((m = new RegExp(`^as ${SOI} enters or is turned face up, you may choose another creature on the battlefield\\. If you do, until ${SOI} is turned face down, it becomes a copy of that creature(?:, except (.+))?$`, "i").exec(l))) {
    const except = m[1] ? parseCopyExceptHook(m[1]) : undefined;
    return except === null ? null : [{ kind: "enterAsCopy", yours: false, keepOthers: false, jusquaFaceCachee: true, ...(except ? { except } : {}) }];
  }
  // Clara Oswald, The Prismatic Piper, Faceless One : la couleur choisie avant la partie (`couleur-du-commandant.ts`, 903.4b).
  if (/^(?:[A-Z][^—]* — )?if ~ is your commander, choose a color before the game begins\. ~ is the chosen color$/i.test(l)) return [{ kind: "couleurDuCommandant" }];
  return null;
}
