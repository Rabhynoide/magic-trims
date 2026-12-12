/**
 * Événements publics du journal que l'interface met en avant au centre de la table
 * (pile ou face, dé, résultat d'un vote). Lecture seule du texte déjà expurgé du journal :
 * rien ici ne dépend d'une information cachée.
 */
export interface TableEvent {
  kind: "coin" | "die" | "planar" | "vote";
  /** Texte court affiché dans la bande centrale. */
  text: string;
  /** Dé planaire : face obtenue. */
  face?: "planeswalk" | "chaos" | "blank";
  /** Pièce : issue ; dé : nombre de faces. */
  won?: boolean;
  sides?: number;
  /** Dé : résultat naturel (le dernier dé s'il y en a plusieurs). */
  value?: number;
  /** Dé : tous les résultats naturels, dans l'ordre du journal (plusieurs dés lancés d'un coup). */
  values?: number[];
  /** Dé : résultat final quand un modificateur s'ajoute au résultat naturel (706.2), sinon absent. */
  total?: number;
}

export function tableEventFromLog(message: string): TableEvent | null {
  let m: RegExpExecArray | null;
  if ((m = /^(.+?) tire à pile ou face et (gagne|perd)\.$/.exec(message))) return { kind: "coin", won: m[2] === "gagne", text: `${m[1]} : pile ou face, ${m[2] === "gagne" ? "gagné" : "perdu"}` };
  if ((m = /^(.+?) lance une pièce pour .+ : (gagné|perdu)\.?$/.exec(message))) return { kind: "coin", won: m[2] === "gagné", text: `${m[1]} : pile ou face, ${m[2]}` };
  // Dé planaire : « Alice lance le dé planaire (coût : {1}) : planeswalk ! » / « : chaos (Plan) ! » / « : rien. »
  if ((m = /^(.+?) lance le dé planaire(?: \(coût : \{\d+\}\))? : (planeswalk|chaos|rien)/.exec(message))) {
    const face = m[2] === "planeswalk" ? "planeswalk" : m[2] === "chaos" ? "chaos" : "blank";
    const label = face === "planeswalk" ? "planeswalk !" : face === "chaos" ? "chaos !" : "face vierge";
    return { kind: "planar", face, text: `${m[1]} : dé planaire → ${label}` };
  }
  // Un dé : « Alice lance un d20 : 13. », avec dé ignoré « (13, 4 : plus faible ignoré) » et modificateur « + 3 = 16 ».
  if ((m = /^(.+?) lance un d(\d+) : (\d+)(?: \([^)]*\))?(?: \+ \d+ = (\d+))?\.$/.exec(message))) {
    const total = m[4] !== undefined ? Number(m[4]) : undefined;
    return { kind: "die", sides: Number(m[2]), value: Number(m[3]), values: [Number(m[3])], ...(total !== undefined ? { total } : {}), text: `${m[1]} : d${m[2]} → ${total ?? m[3]}` };
  }
  // Plusieurs dés : « Alice lance 3 d6 : 2, 5, 6. »
  if ((m = /^(.+?) lance (\d+) d(\d+) : ([\d, ]+)\.$/.exec(message))) {
    const values = m[4]!.split(",").map((v) => Number(v.trim()));
    return { kind: "die", sides: Number(m[3]), value: values[values.length - 1]!, values, text: `${m[1]} : ${m[2]} d${m[3]} → ${values.join(", ")}` };
  }
  // Action « lancer un dé » de la barre : « Alice lance un dé à 20 faces : 13. »
  if ((m = /^(.+?) lance un dé à (\d+) faces : (\d+)\.$/.exec(message))) return { kind: "die", sides: Number(m[2]), value: Number(m[3]), values: [Number(m[3])], text: `${m[1]} : d${m[2]} → ${m[3]}` };
  if ((m = /^Résultat du vote : (.+)\.$/.exec(message))) return { kind: "vote", text: `Vote : ${m[1]}` };
  return null;
}
