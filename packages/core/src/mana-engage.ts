/**
 * Ce qui change quand un permanent est engagé pour du mana (106.12) : mana en plus (capacités de mana déclenchées, 605.1b)
 * et remplacements de ce qu'il produit (614.1a). Une seule lecture (`manaTapEffect`, `lireRemplacementMana`) pour les permanents
 * en jeu et pour les effets d'un tour (« Until end of turn, … », `GameState.manaTapEffects`).
 */
import type { ManaType } from "./mana.js";

/**
 * - Mirari's Wake, Zendikar Resurgent : « Whenever you tap a land for mana, add one mana of any type that land produced. » ;
 * - Mana Flare, Heartbeat of Spring : « Whenever a player taps a land for mana, that player adds one mana of any type that land produced. » ;
 * - Crypt Ghast : « Whenever you tap a Swamp for mana, add an additional {B}. » ; Vernal Bloom : « Whenever a Forest is tapped for mana, its controller … » ;
 * - Mana Reflection, Nyxbloom Ancient : « If you tap a permanent for mana, it produces twice (three times) as much of that mana instead. »
 */
export interface ManaTapEffect {
  /** « you » : seulement le contrôleur de la carte ; « player » : tout joueur. */
  who: "you" | "player";
  /** Ce qui est engagé : « permanent », « nonland », ou des mots de la ligne de types ; plusieurs choix séparés par « | », mots tous exigés séparés par des espaces (« Land Creature », « Mountain|Forest|Plains »). */
  source: string;
  /** Mana en plus : un du type produit, un mana donné, la couleur choisie par la source de l'effet, `n` mana en toute combinaison, un par permanent d'un sous-type, ou le total multiplié. */
  add: { kind: "sameType" } | { kind: "mana"; mana: ManaType } | { kind: "anyColor" } | { kind: "choisie" } | { kind: "combinaison"; n: number } | { kind: "parSousType"; mana: ManaType; sousType: string } | { kind: "multiply"; factor: number };
  /** Regal Behemoth : « … while you're the monarch » (seulement si le contrôleur de la source est le monarque). */
  monarch?: boolean;
  /** Forsaken Monument : « Whenever you tap a permanent for {C}, add an additional {C} » : seulement si le mana produit contient ce mana (Caged Sun : la couleur choisie). */
  produces?: ManaType | "choisie";
  /** Roxanne, Starfall Savant : « Whenever you tap an artifact token for mana » : seulement un jeton. */
  tokenOnly?: boolean;
  /** Market Festival : « Whenever enchanted land is tapped for mana » : seulement le permanent enchanté. */
  attache?: true;
  /** Extraplanar Lens : « a land with the same name as the exiled card » (607.2a). */
  nomExile?: true;
  /** Barbflare Gremlin : « if this creature is tapped » (603.4). */
  siEngagee?: true;
  /** Overabundance, Barbflare Gremlin : N blessures au joueur qui engage, par la source de l'effet ou par le terrain engagé. */
  blessures?: { n: number; par: "source" | "terrain" };
  /** Winter's Night : « That land doesn't untap during its controller's next untap step. » */
  resteEngage?: true;
}

/** « If a land is tapped for mana, it produces {B} instead of any other type and amount » : ce que produit le permanent engagé est remplacé. */
export interface ManaRemplace {
  who: "you" | "player";
  source: string;
  /** Le mana produit à la place : un type, une couleur au choix du joueur qui engage, ou la couleur choisie par la source. */
  par: ManaType | "choix" | "choisie";
  /** « and amount » : un seul mana. */
  unite?: true;
  /** Damping Sphere : seulement si le permanent est engagé pour deux manas ou plus. */
  deuxOuPlus?: true;
  /** Hall of Gemstone : « instead of any other color » : le mana incolore ne change pas. */
  couleurs?: true;
}

const MOT_TYPE: Record<string, string> = { land: "Land", creature: "Creature", artifact: "Artifact", permanent: "permanent", basic: "Basic", snow: "Snow", nonbasic: "nonbasic", legendary: "Legendary" };

/** « a land creature », « a Mountain, Forest, or Plains », « a snow land », « nonland permanent » → `ManaTapEffect.source`. */
function sourceDe(texte: string): string | null {
  const t = texte.trim().replace(/^(?:an? |each )/i, "");
  if (/^nonland permanent$/i.test(t)) return "nonland";
  const choix = t.split(/,? or |, /).map((c) => {
    const mots = c.trim().replace(/^an? /i, "").split(" ").map((w) => MOT_TYPE[w.toLowerCase()] ?? (/^[A-Z][a-z]+$/.test(w) ? w : ""));
    return mots.length <= 2 && mots.every(Boolean) ? mots.join(" ") : "";
  });
  return choix.every(Boolean) ? choix.join("|") : null;
}

const MANA_DE = "(?:one|an additional one|one additional) (?:additional )?mana of any type that (?:\\w+|artifact token) produced";
const NOMBRES: Record<string, number> = { two: 2, three: 3 };

export function manaTapEffect(line: string): ManaTapEffect | null {
  let text = line.trim();
  // Virtue of Strength, Mana Reflection : le total est multiplié.
  let m = /^If you tap an? (.+?) for mana, it produces (twice|three times) as much of that mana instead\.$/i.exec(text);
  if (m) {
    const source = sourceDe(m[1]!);
    return source ? { who: "you", source, add: { kind: "multiply", factor: m[2]!.toLowerCase() === "twice" ? 2 : 3 } } : null;
  }
  // Caged Sun : « Whenever a land's ability causes you to add one or more mana of the chosen color, add an additional one mana of that color. »
  if (/^Whenever a land's ability causes you to add one or more mana of the chosen color, add (?:an additional one|one additional) mana of that color\.$/i.test(text)) return { who: "you", source: "Land", add: { kind: "choisie" }, produces: "choisie" };
  const suite: Partial<ManaTapEffect> = {};
  text = text
    .replace(/ Then that land deals (\d+) damage to that player\.$/i, (_, n: string) => ((suite.blessures = { n: Number(n), par: "terrain" }), ""))
    .replace(/, and (?:this \w+|~) deals (\d+) damage to (?:the|that) player\.$/i, (_, n: string) => ((suite.blessures = { n: Number(n), par: "source" }), "."))
    .replace(/ That land doesn't untap during its controller's next untap step\.$/i, () => ((suite.resteEngage = true), ""))
    .replace(/^(Whenever [^,]+ for mana), if (?:this creature|~) is tapped,/i, (_, debut: string) => ((suite.siEngagee = true), `${debut},`))
    .replace(/^(Whenever [^,]+ for mana) while you're the monarch,/i, (_, debut: string) => ((suite.monarch = true), `${debut},`));
  const actif = /^Whenever (you|a player) taps? an? (.+?) for (mana|\{[WUBRGC]\}), (?:that player )?adds? (.+)\.$/i.exec(text);
  const passif = actif ? null : /^Whenever (an? .+?|enchanted land) is tapped for (mana|\{[WUBRGC]\}|mana of the chosen color), its controller adds (.+)\.$/i.exec(text);
  if (!actif && !passif) return null;
  const quoi = actif ? actif[2]! : passif![1]!;
  const pour = actif ? actif[3]! : passif![2]!;
  const ajout = actif ? actif[4]! : passif![3]!;
  const base: Omit<ManaTapEffect, "add" | "source"> & { source?: string } = { who: actif && /^you$/i.test(actif[1]!) ? "you" : "player", ...suite };
  if (/^enchanted land$/i.test(quoi)) Object.assign(base, { source: "Land", attache: true });
  else if (/^a land with the same name as the exiled card$/i.test(quoi)) Object.assign(base, { source: "Land", nomExile: true });
  else {
    const jeton = /^(.+) token$/i.exec(quoi);
    const source = sourceDe(jeton ? jeton[1]! : quoi);
    if (!source) return null;
    Object.assign(base, { source, ...(jeton ? { tokenOnly: true } : {}) });
  }
  if (/^\{/.test(pour)) base.produces = pour.charAt(1).toUpperCase() as ManaType;
  else if (/chosen/i.test(pour)) base.produces = "choisie";
  // Fertile Ground, Wild Growth : le bonus simple d'une Aura est déjà lu par la statique `auraManaBonus`, il ne doit pas compter deux fois.
  const effet = (add: ManaTapEffect["add"]) => (base.attache && (add.kind === "mana" || add.kind === "anyColor") ? null : ({ ...base, add } as ManaTapEffect));
  if (new RegExp(`^${MANA_DE}$`, "i").test(ajout)) return effet({ kind: "sameType" });
  if ((m = /^(?:(?:an|one) additional )?\{([WUBRGC])\}$/i.exec(ajout))) return effet({ kind: "mana", mana: m[1]!.toUpperCase() as ManaType });
  if (/^(?:an additional one|one additional|an additional|one) mana of any color$/i.test(ajout)) return effet({ kind: "anyColor" });
  if (/^(?:an additional one|one additional) mana of that color$/i.test(ajout) && base.produces === "choisie") return effet({ kind: "choisie" });
  // Dawn's Reflection : « an additional two mana in any combination of colors ».
  if ((m = /^an additional (two|three) mana in any combination of colors$/i.exec(ajout))) return effet({ kind: "combinaison", n: NOMBRES[m[1]!.toLowerCase()]! });
  // Elvish Guidance : « an additional {G} for each Elf on the battlefield ».
  if ((m = /^an additional \{([WUBRGC])\} for each ([A-Z][a-z]+) on the battlefield$/.exec(ajout))) return effet({ kind: "parSousType", mana: m[1] as ManaType, sousType: m[2]! });
  return null;
}

/** Les remplacements de mana d'une ligne (une ligne peut en porter un par type de terrain : Naked Singularity). Tableau vide : rien de tel. */
export function lireRemplacementMana(line: string): ManaRemplace[] {
  const text = line.trim().replace(/\.$/, "");
  const mana = (t: string): ManaRemplace["par"] | null => {
    const s = /^\{([WUBRGC])\}$/i.exec(t.trim());
    if (s) return s[1]!.toUpperCase() as ManaType;
    if (/^colorless mana$/i.test(t)) return "C";
    if (/^(?:one )?mana of a color of your choice$/i.test(t)) return "choix";
    return /^mana of the chosen color$/i.test(t) ? "choisie" : null;
  };
  // Naked Singularity, Reality Twist : « If tapped for mana, Plains produce {R}, Islands produce {G}, … instead of any other type ».
  let m = /^If tapped for mana, (.+) instead of any other type$/i.exec(text);
  if (m) {
    const paires = m[1]!.split(/,? and |, /).map((p) => /^(Plains|Islands|Swamps|Mountains|Forests) produce \{([WUBRGC])\}$/.exec(p.trim()));
    return paires.every((p) => p) ? paires.map((p) => ({ who: "player", source: p![1] === "Plains" ? "Plains" : p![1]!.slice(0, -1), par: p![2] as ManaType })) : [];
  }
  if (/^if a land is tapped for two or more mana, it produces \{C\} instead of any other type and amount$/i.test(text)) return [{ who: "player", source: "Land", par: "C", unite: true, deuxOuPlus: true }];
  m = /^lands tapped for mana produce mana of the chosen color instead of any other color$/i.exec(text);
  if (m) return [{ who: "player", source: "Land", par: "choisie", couleurs: true }];
  m = /^If (?:(you) tap|(a player) taps|) ?(an? .+?)( you control)?( is tapped)? for mana, (?:it|that \w+) produces (.+?) instead of any other type( and amount)?$/i.exec(text);
  if (!m || (!m[1] && !m[2] && !m[5])) return [];
  const source = sourceDe(m[3]!);
  const par = mana(m[6]!);
  return source && par ? [{ who: m[1] || m[4] ? "you" : "player", source, par, ...(m[7] ? { unite: true as const } : {}) }] : [];
}

/** Le permanent engagé (sa ligne de type) est-il concerné par cet effet ? */
export function manaTapSourceFits(effect: { source: string }, typeLine: string): boolean {
  if (effect.source === "permanent") return true;
  if (effect.source === "nonland") return !/\bLand\b/i.test(typeLine);
  return effect.source.split("|").some((mots) => mots.split(" ").every((mot) => (mot === "nonbasic" ? !/\bBasic\b/.test(typeLine) : new RegExp(`\\b${mot}\\b`, "i").test(typeLine))));
}
