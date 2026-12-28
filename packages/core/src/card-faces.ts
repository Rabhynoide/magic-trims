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

/** « flip it », « flip ~ », « flip this creature » ou « return it to the battlefield flipped », mais pas « flip a coin ». */
const RE_BASCULE = /\bflip (?!a\b|two\b|three\b|coins?\b|that many\b|X\b)|\bbattlefield flipped\b/;
const bascules = new WeakMap<object, boolean>();

/**
 * Carte à bascule de Kamigawa (710) : les deux moitiés sont sur la même face, la seconde sans coût de mana. Scryfall donne deux faces, comme pour une
 * carte à double face ; seul le texte de la première dit qu'elle bascule au lieu de se transformer.
 */
export function estABascule(data: CardData | undefined): boolean {
  if (!data?.faces || data.faces.length !== 2) return false;
  let r = bascules.get(data);
  if (r === undefined) bascules.set(data, (r = data.faces[1]!.manaCost === "" && !/\btransform/i.test(data.faces[0]!.oracleText) && RE_BASCULE.test(data.faces[0]!.oracleText)));
  return r;
}

/** Carte à double face qui peut se transformer (701.27, 712.14a) : une face arrière sans coût de mana, et pas une carte à bascule. */
export const estTransformable = (data: CardData | undefined): boolean => data?.faces?.length === 2 && data.faces[1]!.manaCost === "" && !estABascule(data);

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
