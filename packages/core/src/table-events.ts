/**
 * Événements publics du journal que l'interface met en avant au centre de la table
 * (pile ou face, dé, résultat d'un vote). Lecture seule du texte déjà expurgé du journal :
 * rien ici ne dépend d'une information cachée.
 */
export interface TableEvent {
  kind: "coin" | "die" | "vote";
  /** Texte court affiché dans la bande centrale. */
  text: string;
  /** Pièce : issue ; dé : nombre de faces. */
  won?: boolean;
  sides?: number;
  value?: number;
}

export function tableEventFromLog(message: string): TableEvent | null {
  let m: RegExpExecArray | null;
  if ((m = /^(.+?) tire à pile ou face et (gagne|perd)\.$/.exec(message))) return { kind: "coin", won: m[2] === "gagne", text: `${m[1]} : pile ou face, ${m[2] === "gagne" ? "gagné" : "perdu"}` };
  if ((m = /^(.+?) lance une pièce pour .+ : (gagné|perdu)\.?$/.exec(message))) return { kind: "coin", won: m[2] === "gagné", text: `${m[1]} : pile ou face, ${m[2]}` };
  if ((m = /^(.+?) lance un d(\d+) : (\d+)\.$/.exec(message))) return { kind: "die", sides: Number(m[2]), value: Number(m[3]), text: `${m[1]} : d${m[2]} → ${m[3]}` };
  if ((m = /^Résultat du vote : (.+)\.$/.exec(message))) return { kind: "vote", text: `Vote : ${m[1]}` };
  return null;
}
