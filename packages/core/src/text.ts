/** Outils de lecture du texte Oracle, sans dépendance au reste du moteur. */

/**
 * Remplace la carte elle-même par « ~ » : son nom (complet, d'une face, ou
 * court pour un légendaire comme « Vito ») et « this creature », « this
 * artifact »… du texte Oracle moderne. Retire aussi le texte de rappel.
 */
export function selfToTilde(oracleText: string, cardName: string): string {
  // « Rhys the Exiled » s'appelle « Rhys » dans son texte, comme « Vito, Thorn of the Dusk Rose » s'appelle « Vito ».
  const shortThe = /^([A-Z][A-Za-z']{2,}) the [A-Z]/.exec(cardName)?.[1];
  const names = [cardName, ...cardName.split(" // "), cardName.split(",")[0]!, ...(shortThe ? [shortThe] : [])].filter(Boolean);
  let text = oracleText.replace(/\([^)]*\)/g, "");
  for (const n of names) text = text.split(n).join("~");
  return text.replace(/\bthis (creature|artifact|enchantment|permanent|land|card|planeswalker|spell|Equipment|Aura|Saga|Vehicle|Class)\b/gi, "~");
}

/** Les lignes du texte, sans texte de rappel ni lignes vides. */
/** Les modes (« • … ») rejoignent la ligne « Choose one — » qui les annonce. */
export function joinModes(oracleText: string): string {
  // Tables de dé (706.2) : « 1—9 | … » se rattache à la ligne qui lance le dé.
  return oracleText.replace(/\n\s*•/g, " •").replace(/\n(?=\d+(?:\s*[—–-]\s*\d+)? \| )/g, " ");
}

export function oracleLines(oracleText: string): string[] {
  return joinModes(oracleText)
    .split("\n")
    .map((raw) => raw.replace(/\([^)]*\)/g, "").trim())
    .filter(Boolean);
}

/** Une carte de Classe : ses lignes « {1}{U}: Level 2 » séparent les niveaux. */
export function isClassText(oracleText: string): boolean {
  return /^(?:\{[^}]+\})+: Level \d+$/m.test(oracleText.replace(/\([^)]*\)/g, ""));
}

/**
 * Le texte d'une Classe à ce niveau : les capacités des niveaux atteints, et la ligne qui monte au niveau suivant
 * (les niveaux plus hauts sont cachés tant qu'on ne les a pas gagnés).
 */
export function classLevelText(oracleText: string, level: number): string {
  const out: string[] = [];
  let current = 1;
  for (const line of oracleLines(oracleText)) {
    const m = /^(?:\{[^}]+\})+: Level (\d+)$/.exec(line);
    if (m) {
      current = parseInt(m[1]!, 10);
      if (current === level + 1) out.push(line);
      continue;
    }
    if (current <= level) out.push(line);
  }
  return out.join("\n");
}

export const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** Mots-clés de capacités (noms anglais) en minuscules, séparés par « , » ou « and ». */
export function keywordList(text: string): string[] {
  return text
    .split(/,\s*and\s+|,\s*|\s+and\s+/)
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Vines of Vastwood : « can't be the target of spells or abilities your opponents control this turn » (« your » : le lanceur).
 * Pseudo-mot-clé suivi du joueur dont les adversaires ne peuvent pas cibler (`OPPONENT_UNTARGETABLE + "p1"`).
 */
export const OPPONENT_UNTARGETABLE = "untargetable by opponents of ";

/** Pseudo-mot-clé donné par un équipement, une aura ou un effet : « can't be blocked ». */
export const CANT_BE_BLOCKED = "can't be blocked";
/** Détenir (701.35) : marque donnée jusqu'au prochain tour du joueur qui détient ; ne peut ni attaquer, ni bloquer, ni activer de capacité. */
export const DETAINED = "detained";

/**
 * Pseudo-mots-clés d'obligation de blocage (509.1c), donnés par une aura, un équipement ou un effet jusqu'à la fin du tour :
 * « All creatures able to block ~ do so » (Lure), « ~ must be blocked if able », « ~ blocks each combat if able ».
 */
export const ALL_MUST_BLOCK = "all creatures able to block this creature do so";
export const MUST_BE_BLOCKED = "must be blocked if able";
export const BLOCKS_EACH_COMBAT = "blocks each combat if able";
/** Obligation d'attaque (508.1d) : « ~ attacks each combat if able ». */
export const ATTACKS_EACH_COMBAT = "attacks each combat if able";
