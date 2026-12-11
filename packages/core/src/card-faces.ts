import type { CardData } from "./types.js";

/** Texte d'une face (nom, type, Oracle). */
export interface FaceText {
  name: string;
  typeLine: string;
  oracleText: string;
}

/**
 * Autre face d'une carte à deux faces (double face, adventure exclue : une seule `faces`
 * par carte à plusieurs faces imprimées) ; `null` si la carte n'a qu'une face.
 */
export function otherFaceIndex(data: CardData, faceIndex: number): number | null {
  const n = data.faces?.length ?? 0;
  if (n < 2) return null;
  return (faceIndex + 1) % n;
}

/**
 * Textes d'une face : l'anglais (Oracle, lu par le moteur) et la traduction dans la langue
 * du client. `translated` vaut `null` quand l'impression traduite n'a pas de texte
 * (issue #32) : l'interface retombe alors sur l'anglais seul.
 */
export function faceTexts(data: CardData, faceIndex: number): { english: FaceText; translated: FaceText | null } {
  const face = data.faces?.[faceIndex];
  const english: FaceText = {
    name: face ? face.name : data.name,
    typeLine: face ? face.typeLine : data.typeLine,
    oracleText: face ? face.oracleText : data.oracleText,
  };
  const l = data.localized;
  const lf = l?.faces?.[faceIndex];
  const oracle = lf ? lf.oracleText : l?.oracleText;
  if (!l || !oracle) return { english, translated: null };
  return {
    english,
    translated: {
      name: (lf ? lf.name : l.name) || english.name,
      typeLine: (lf ? lf.typeLine : l.typeLine) || english.typeLine,
      oracleText: oracle,
    },
  };
}
