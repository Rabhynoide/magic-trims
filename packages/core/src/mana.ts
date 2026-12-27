/**
 * Mana : réserve des joueurs et capacités de mana des cartes (règle 106).
 */

export const MANA_TYPES = ["W", "U", "B", "R", "G", "C"] as const;
export type ManaType = (typeof MANA_TYPES)[number];

/** Sorte de source dont vient un mana (« mana from a Treasure / an artifact / a creature / a Desert / a Cave was spent »). */
export const MANA_ORIGINS = ["treasure", "artifact", "creature", "desert", "cave"] as const;
export type ManaOrigin = (typeof MANA_ORIGINS)[number];
export type ManaPool = Record<ManaType, number>;

export const MANA_LABELS: Record<ManaType, string> = {
  W: "blanc",
  U: "bleu",
  B: "noir",
  R: "rouge",
  G: "vert",
  C: "incolore",
};

export function emptyPool(): ManaPool {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
}

export function isManaType(value: unknown): value is ManaType {
  return typeof value === "string" && (MANA_TYPES as readonly string[]).includes(value);
}

/** Écrit du mana sous forme de symboles : {G}{G}{C}. */
export function formatMana(mana: ManaType[]): string {
  return mana.map((m) => `{${m}}`).join("");
}

const BASIC_LAND_TYPES: Record<string, ManaType> = {
  Plains: "W",
  Island: "U",
  Swamp: "B",
  Mountain: "R",
  Forest: "G",
};

/**
 * Ce qu'une carte peut produire en s'engageant, sans autre coût : une liste
 * de choix, chacun étant le mana ajouté. Vide si le moteur ne reconnaît pas
 * de capacité de mana (le joueur ajoute alors son mana à la main).
 *
 * Exemples : Forêt → [[G]] ; Sol Ring → [[C, C]] ; Karplusan Forest →
 * [[C], [R], [G]] ; Command Tower → les cinq couleurs.
 */
export function manaOptions(typeLine: string, oracleText: string): ManaType[][] {
  return manaOptionsDetailed(typeLine, oracleText).map((o) => o.mana);
}

/** Restriction d'un mana : seulement pour les sorts (et capacités) d'un type de créature, ou du type choisi. */
export interface ManaRestriction {
  /** Un type de créature, ou « chosen » : le type choisi en arrivant. */
  subtype: string;
  /** Aussi pour activer les capacités de ces sources. */
  abilities: boolean;
  /** Aussi pour activer n'importe quelle capacité (Vibranium : « can't be spent to cast a nonartifact spell »). */
  anyAbility?: boolean;
  /** Elementalist's Palette : « Spend this mana only on costs that contain {X} » (sort ou capacité). */
  xCost?: boolean;
  /** Ashling, Rimebound : « Spend this mana only to cast spells with mana value 4 or greater ». */
  minMv?: number;
}

/** Un choix de mana : le mana produit, sa restriction, et l'effet de la capacité sur son contrôleur (605.3 : il s'applique à l'activation). */
export interface ManaOption {
  mana: ManaType[];
  only?: ManaRestriction;
  /** « ~ deals N damage to you » : blessures infligées au contrôleur (Ancient Tomb, terrains de douleur). */
  damage?: number;
  /** « Pay N life » (coût) ou « You lose N life » : points de vie payés ou perdus (terrains de l'Horizon). */
  life?: number;
  /** Mogg Hollows, Thalakos Lowlands : « This land doesn't untap during your next untap step » (502.3). */
  noUntapNext?: boolean;
  /** Raucous Audience : « If you control a creature with power 4 or greater, add {G}{G} instead » : remplace `mana` si la condition est vraie à l'activation. */
  insteadIfPower?: { minPower: number; mana: ManaType[] };
  /** Ugin's Labyrinth : « If a card is exiled with this land, add {C}{C} instead » (607.2a) : remplace `mana` si une carte est exilée avec la source (empreinte), jugé à l'activation. */
  insteadIfExiled?: ManaType[];
  /** Tainted Isle, Tainted Field : « Activate only if you control a Swamp » (602.5b) : le texte de la condition, jugé à l'activation par le moteur (`parseStaticCondition`) ; sans elle, ce choix n'est pas proposé. */
  activateIf?: string;
  /** Yuna, Grand Summoner : « When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it » (capacité retardée créée à l'activation, 603.7). */
  nextCast?: { types: string[]; text: string };
}

/**
 * Les choix de mana d'une carte, avec leur restriction (Primal Beyond, Smokebraider, Secluded Courtyard).
 * `commanderColors` : les couleurs de l'identité des commandants du contrôleur (903.4, Command Tower, Arcane Signet) ;
 * sans partie (fiche de deck), les cinq couleurs.
 */
export function manaOptionsDetailed(typeLine: string, oracleText: string, commanderColors?: readonly ManaType[]): ManaOption[] {
  const options: ManaOption[] = [];
  let only: ManaRestriction | undefined;
  // Effet supplémentaire de la capacité de mana (Ancient Tomb, terrains de douleur) : blessures à son contrôleur, PV payés ou perdus.
  let damage = 0;
  let life = 0;
  let noUntapNext = false;
  let insteadIfPower: ManaOption["insteadIfPower"];
  let insteadIfExiled: ManaType[] | undefined;
  let activateIf: string | undefined;
  let nextCast: ManaOption["nextCast"];
  const add = (mana: ManaType[]) => {
    if (mana.length > 0 && !options.some((o) => o.mana.join() === mana.join() && !!o.only === !!only && (o.damage ?? 0) === damage && (o.life ?? 0) === life && !!o.noUntapNext === noUntapNext && o.insteadIfPower?.mana.join() === insteadIfPower?.mana.join() && o.insteadIfExiled?.join() === insteadIfExiled?.join() && o.activateIf === activateIf)) {
      options.push({ mana, ...(only ? { only } : {}), ...(damage > 0 ? { damage } : {}), ...(life > 0 ? { life } : {}), ...(noUntapNext ? { noUntapNext } : {}), ...(insteadIfPower ? { insteadIfPower } : {}), ...(insteadIfExiled ? { insteadIfExiled } : {}), ...(activateIf ? { activateIf } : {}), ...(nextCast ? { nextCast } : {}) });
    }
  };

  // Types de terrain de base : capacité intrinsèque (règle 305.6).
  const subtypes = typeLine.split("—")[1] ?? "";
  for (const [type, mana] of Object.entries(BASIC_LAND_TYPES)) {
    if (new RegExp(`\\b${type}\\b`).test(subtypes)) add([mana]);
  }
  if (/\bWastes\b/.test(typeLine) && /\bBasic\b/.test(typeLine)) add(["C"]);

  for (const raw of oracleText.split("\n")) {
    let line = raw.replace(/^\(|\)$/g, "").trim();
    // Vitesse maximale (702.179f) : « Max speed — {T}: Add {R}{R}. » ne s'active qu'à la vitesse 4.
    const maxSpeed = /^Max speed\s*[—–-]\s*/i.exec(line);
    if (maxSpeed) line = line.slice(maxSpeed[0].length);
    // Mot de capacité sans effet de jeu (Glistening Sphere : « Corrupted — {T}: Add … Activate only if … ») : la condition est lue après.
    const abilityWord = !maxSpeed ? /^(?:Corrupted|Grand Summon|Metalcraft|Ferocious)\s*[—–-]\s*(?=\{T\})/.exec(line) : null;
    if (abilityWord) line = line.slice(abilityWord[0].length);
    const match = /^\{T\}(?:, Pay (\d+) life)?: Add ([^.]+)\./.exec(line);
    if (!match) continue;
    const effect = match[2]!.trim();
    const rest = line.slice(match[0].length);
    const hurt = /(?:^|\s)[^.]*? deals (\d+) damage to you\./i.exec(rest);
    const lost = /\bYou lose (\d+) life\./i.exec(rest);
    damage = hurt ? Number(hurt[1]) : 0;
    life = (match[1] ? Number(match[1]) : 0) + (lost ? Number(lost[1]) : 0);
    noUntapNext = /\b(?:this land|~) doesn't untap during your next untap step\b/i.test(rest);
    only = manaRestriction(line);
    const next = /\bWhen you next cast an? (creature|artifact|enchantment|instant|sorcery|planeswalker) spell this turn, ([^.]+)\./i.exec(rest);
    nextCast = next ? { types: [next[1]!.toLowerCase()], text: `Whenever you cast a${/^[aeiou]/i.test(next[1]!) ? "n" : ""} ${next[1]!.toLowerCase()} spell, ${next[2]!}.` } : undefined;
    activateIf = maxSpeed ? "your speed is 4" : /(?:^|\.)\s*Activate only if ([^.]+?)\.?\s*$/i.exec(rest)?.[1];
    const instead = /If you control an? creature with power (\d+) or greater, add ((?:\{[WUBRGC]\})+) instead\./i.exec(rest);
    insteadIfPower = instead ? { minPower: Number(instead[1]), mana: [...instead[2]!.matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1] as ManaType) } : undefined;
    const insteadEx = /If a card is exiled with (?:this \w+|~|it), add ((?:\{[WUBRGC]\})+) instead\./i.exec(rest);
    insteadIfExiled = insteadEx ? [...insteadEx[1]!.matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1] as ManaType) : undefined;
    // Relic of Sauron : « Add two mana in any combination of {U}, {B}, and/or {R}. » : chaque combinaison (multiensemble) de ces couleurs.
    const combo = /^(two|three) mana in any combination of ((?:\{[WUBRG]\}(?:,? and\/or |, | and\/or )?)+)$/i.exec(effect);
    if (combo) {
      const allowed = [...new Set([...combo[2]!.matchAll(/\{([WUBRG])\}/g)].map((x) => x[1] as ManaType))];
      const n = NUMBER_WORDS[combo[1]!.toLowerCase()]!;
      const build = (from: number, acc: ManaType[]): void => {
        if (acc.length === n) return void add([...acc]);
        for (let i = from; i < allowed.length; i++) build(i, [...acc, allowed[i]!]);
      };
      build(0, []);
      continue;
    }
    if (/^two mana in any combination of colors$/i.test(effect)) {
      const colors = ["W", "U", "B", "R", "G"] as const;
      colors.forEach((a, i) => colors.slice(i).forEach((b) => add([a, b])));
      continue;
    }
    // « any color that a land … could produce » (Exotic Orchard, Reflecting Pool, 106.7) : dépend de la partie, calculé par le moteur.
    if (/^one mana of any (?:color|type) that a (?:land|Gate) (?:you control|an opponent controls) could produce$/i.test(effect)) continue;
    // « any color among legendary permanents you control » (Plaza of Heroes, Mox Amber, The Grey Havens) : dépend des objets en jeu, calculé par le moteur.
    if (/^one mana of any color among legendary (?:permanents|creatures and planeswalkers) you control$|^one mana of any color among legendary creature cards in your graveyard$/i.test(effect)) continue;
    // Command Tower : les couleurs de l'identité des commandants (903.4) ; aucune s'il n'y en a pas (903.4f).
    if (/^one mana of any color in your commanders?'(?:s)? color identity$/i.test(effect)) {
      for (const m of commanderColors ?? (["W", "U", "B", "R", "G"] as const)) add([m]);
      continue;
    }
    if (/^one mana of any color\b/i.test(effect)) {
      for (const m of ["W", "U", "B", "R", "G"] as const) add([m]);
      continue;
    }
    // « three mana of any one color » (Somberwald Sage) : n fois la même couleur.
    const same = /^(two|three|four|five) mana of any one color$/i.exec(effect);
    if (same) {
      const n = NUMBER_WORDS[same[1]!.toLowerCase()]!;
      for (const m of ["W", "U", "B", "R", "G"] as const) add(Array<ManaType>(n).fill(m));
      continue;
    }
    // « {R} or {G} », « {W}, {U}, or {B} » : un choix par groupe de symboles.
    for (const part of effect.split(/,? or |, /)) {
      const symbols = [...part.matchAll(/\{([WUBRGC])\}/g)].map((m) => m[1] as ManaType);
      if (symbols.length > 0 && /^(\{[WUBRGC]\})+$/.test(part.trim())) add(symbols);
    }
  }
  return options;
}

const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5 };

/**
 * Capacité de mana donnée à d'autres permanents : « Lands you control have
 * "{T}: Add one mana of any color." » (Chromatic Lantern), « Enchanted land
 * has "…" » (Abundant Growth), « Creatures you control have "…" ».
 */
interface GrantedManaAbility {
  /** « enchanted » : le permanent enchanté ; sinon un type de carte (Land, Creature…) parmi les permanents du contrôleur. */
  to: "enchanted" | "Land" | "Creature" | "Artifact" | "permanent";
  /** La capacité donnée, telle quelle (« {T}: Add one mana of any color. »). */
  ability: string;
}

export function grantedManaAbility(line: string): GrantedManaAbility | null {
  const m =
    /^(Lands|Creatures|Artifacts|Permanents) you control have "(\{T\}: Add [^"]+)"\.?$/i.exec(line.trim()) ??
    /^(Enchanted) (?:land|creature|artifact|permanent) has "(\{T\}: Add [^"]+)"\.?$/i.exec(line.trim());
  if (!m) return null;
  const ability = m[2]!;
  if (manaOptions("", ability).length === 0) return null;
  const word = m[1]!.toLowerCase();
  const to = word === "enchanted" ? "enchanted" : word === "permanents" ? "permanent" : ((word.charAt(0).toUpperCase() + word.slice(1, -1)) as "Land" | "Creature" | "Artifact");
  return { to, ability };
}

/**
 * Ce qui se passe quand on engage un permanent pour du mana (capacités de
 * mana déclenchées et remplacements, règle 605.1b et 106.12) :
 * - Mirari's Wake, Zendikar Resurgent : « Whenever you tap a land for mana,
 *   add one mana of any type that land produced. » ;
 * - Mana Flare, Heartbeat of Spring : « Whenever a player taps a land for
 *   mana, that player adds one mana of any type that land produced. » ;
 * - Crypt Ghast : « Whenever you tap a Swamp for mana, add an additional {B}. » ;
 * - Mana Reflection, Nyxbloom Ancient : « If you tap a permanent for mana, it
 *   produces twice (three times) as much of that mana instead. »
 */
export interface ManaTapEffect {
  /** « you » : seulement le contrôleur de la carte ; « player » : tout joueur. */
  who: "you" | "player";
  /** Ce qui est engagé : un type de carte (Land, Creature), « permanent », ou un sous-type (Swamp). */
  source: string;
  /** Mana en plus : un du type produit, un mana donné, ou le total multiplié. */
  add: { kind: "sameType" } | { kind: "mana"; mana: ManaType } | { kind: "anyColor" } | { kind: "multiply"; factor: number };
  /** Regal Behemoth : « … while you're the monarch » (seulement si le contrôleur de la source est le monarque). */
  monarch?: boolean;
  /** Forsaken Monument : « Whenever you tap a permanent for {C}, add an additional {C} » : seulement si le mana produit contient ce mana. */
  produces?: ManaType;
  /** Roxanne, Starfall Savant : « Whenever you tap an artifact token for mana » : seulement un jeton. */
  tokenOnly?: boolean;
}

export function manaTapEffect(line: string): ManaTapEffect | null {
  const text = line.trim();
  const source = (word: string) => {
    const w = word.toLowerCase();
    return w === "land" || w === "creature" || w === "artifact" ? w.charAt(0).toUpperCase() + w.slice(1) : w === "permanent" ? "permanent" : w === "nonland permanent" ? "nonland" : word;
  };
  // Kinnan, Bonder Prodigy : « Whenever you tap a nonland permanent for mana, add one mana of any type that permanent produced. »
  let m = /^Whenever (you|a player) taps? an? (\w+|nonland permanent) for mana, (?:that player )?adds? (?:one|an additional one) (?:additional )?mana of any type that \w+ produced\.$/i.exec(text);
  if (m) return { who: m[1]!.toLowerCase() === "you" ? "you" : "player", source: source(m[2]!), add: { kind: "sameType" } };
  // Roxanne, Starfall Savant : « Whenever you tap an artifact token for mana, add one mana of any type that artifact token produced. »
  m = /^Whenever (you|a player) taps? an? (artifact) token for mana, (?:that player )?adds? (?:one|an additional one) (?:additional )?mana of any type that artifact token produced\.$/i.exec(text);
  if (m) return { who: m[1]!.toLowerCase() === "you" ? "you" : "player", source: "Artifact", add: { kind: "sameType" }, tokenOnly: true };
  // Forsaken Monument : « Whenever you tap a permanent for {C}, add an additional {C}. »
  m = /^Whenever (you|a player) taps? an? (\w+|nonland permanent) for \{([WUBRGC])\}, (?:that player )?adds? (?:an|one) additional \{([WUBRGC])\}\.$/i.exec(text);
  if (m) return { who: m[1]!.toLowerCase() === "you" ? "you" : "player", source: source(m[2]!), add: { kind: "mana", mana: m[4] as ManaType }, produces: m[3] as ManaType };
  m = /^Whenever (you|a player) taps? an? (\w+) for mana, (?:that player )?adds? (?:an|one) additional \{([WUBRGC])\}\.$/i.exec(text);
  if (m) return { who: m[1]!.toLowerCase() === "you" ? "you" : "player", source: source(m[2]!), add: { kind: "mana", mana: m[3] as ManaType } };
  // Regal Behemoth : « Whenever you tap a land for mana while you're the monarch, add an additional one mana of any color. » (le joueur choisit la couleur).
  m = /^Whenever (you|a player) taps? an? (\w+) for mana(?: while you're the monarch)?, (?:that player )?adds? (?:an additional one|one additional|an additional|one) mana of any color\.$/i.exec(text);
  if (m) return { who: m[1]!.toLowerCase() === "you" ? "you" : "player", source: source(m[2]!), add: { kind: "anyColor" }, ...(/while you're the monarch/i.test(text) ? { monarch: true } : {}) };
  m = /^If you tap an? (\w+) for mana, it produces (twice|three times) as much of that mana instead\.$/i.exec(text);
  if (m) return { who: "you", source: source(m[1]!), add: { kind: "multiply", factor: m[2]!.toLowerCase() === "twice" ? 2 : 3 } };
  return null;
}

/** Le permanent engagé (sa ligne de type) est-il concerné par cet effet ? */
export function manaTapSourceFits(effect: ManaTapEffect, typeLine: string): boolean {
  if (effect.source === "permanent") return true;
  if (effect.source === "nonland") return !/\bLand\b/i.test(typeLine);
  return new RegExp(`\\b${effect.source}\\b`, "i").test(typeLine);
}

const CARD_TYPE_FR: Record<string, string> = { Artifact: "artefact", Creature: "créature", Enchantment: "enchantement", Land: "terrain", Planeswalker: "planeswalker", Instant: "éphémère", Sorcery: "rituel" };

/**
 * Libellé français de la restriction d'un mana, pour le journal et la réserve : ce que le mana permet vraiment de payer.
 * Vibranium (« can't be spent to cast a nonartifact spell ») : « sorts d'artefact ou capacités ».
 */
export function manaRestrictionLabel(r: { subtype: string; abilities?: boolean; anyAbility?: boolean; xCost?: boolean; minMv?: number }): string {
  if (r.xCost) return "coûts avec {X}";
  if (r.minMv !== undefined) return `sorts de valeur de mana ${r.minMv} ou plus`;
  const fr = CARD_TYPE_FR[r.subtype];
  const kind = !r.subtype ? "du type choisi" : fr ? (/^[aeéiou]/.test(fr) ? `d'${fr}` : `de ${fr}`) : `de type ${r.subtype}`;
  if (r.anyAbility) return `sorts ${kind} ou capacités`;
  return r.abilities ? `sorts et capacités ${kind}` : `sorts ${kind}`;
}

/** « Spend this mana only to cast an Elemental spell or activate an ability of an Elemental. » */
function manaRestriction(line: string): ManaRestriction | undefined {
  // « This mana can't be spent to cast a nonartifact spell » (jeton Vibranium) : les sorts d'artefact, et toute capacité.
  const not = /This mana can't be spent to cast (?:a |an )?non(\w+) spells?/i.exec(line);
  if (not) return { subtype: not[1]!.charAt(0).toUpperCase() + not[1]!.slice(1).toLowerCase(), abilities: true, anyAbility: true };
  // Nexos : « Spend this mana only on costs that contain {X}. » (sorts et capacités).
  if (/Spend this mana only on costs that contain \{X\}/i.test(line)) return { subtype: "", abilities: true, anyAbility: true, xCost: true };
  const m = /Spend this mana only to cast (?:an? )?(?:creature spells? of the chosen type|(\w+) spells?)( or activate (?:an )?abilit(?:y|ies) of)?/i.exec(line);
  if (!m) return undefined;
  return { subtype: m[1] ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : "chosen", abilities: !!m[2] };
}

/** Un symbole d'un coût de mana. */
export type CostSymbol =
  | { kind: "color"; mana: ManaType }
  | { kind: "generic"; amount: number }
  | { kind: "x" }
  /** {S} (107.4h) : du mana produit par une source neige (« snow source »). */
  | { kind: "snow" }
  /** Hybride : {G/W}. */
  | { kind: "hybrid"; options: ManaType[] }
  /** Hybride à deux génériques : {2/W}. */
  | { kind: "twoOrColor"; mana: ManaType }
  /** Phyrexian : {G/P}, la couleur ou 2 points de vie. */
  | { kind: "phyrexian"; mana: ManaType; /** Hybride phyrexian {G/U/P} (107.4f) : une des couleurs ou 2 points de vie. */ options?: ManaType[] };

/** Lit un coût comme « {2}{G}{G} », « {X}{R} », « {G/W}{U/P} ». {S} = mana d'une source neige ; les autres symboles inconnus comptent comme génériques. */
export function parseManaCost(cost: string): CostSymbol[] {
  const symbols: CostSymbol[] = [];
  for (const [, raw] of cost.matchAll(/\{([^}]+)\}/g)) {
    const s = raw!.toUpperCase();
    if (/^\d+$/.test(s)) {
      if (Number(s) > 0) symbols.push({ kind: "generic", amount: Number(s) });
    } else if (s === "X") symbols.push({ kind: "x" });
    else if (s === "S") symbols.push({ kind: "snow" });
    else if (isManaType(s)) symbols.push({ kind: "color", mana: s });
    else if (/^[WUBRG]\/[WUBRG]\/P$/.test(s)) symbols.push({ kind: "phyrexian", mana: s[0] as ManaType, options: [s[0] as ManaType, s[2] as ManaType] });
    else if (/^[WUBRG]\/P$/.test(s) || /^P\/[WUBRG]$/.test(s)) symbols.push({ kind: "phyrexian", mana: s.replace(/\/?P\/?/, "") as ManaType });
    else if (/^2\/[WUBRG]$/.test(s)) symbols.push({ kind: "twoOrColor", mana: s[2] as ManaType });
    else if (/^[WUBRGC]\/[WUBRGC]$/.test(s)) symbols.push({ kind: "hybrid", options: [s[0] as ManaType, s[2] as ManaType] });
    else symbols.push({ kind: "generic", amount: 1 });
  }
  return symbols;
}

/** Ce qui manque pour payer : une couleur précise, l'une de plusieurs, ou du mana quelconque. */
export type ManaNeed = { kind: "color"; options: ManaType[] } | { kind: "any" } | { kind: "snow" };

type PaymentResult =
  | { ok: true; pool: ManaPool; spent: ManaType[]; life: number; /** Mana de source neige dépensé (une couleur par mana ; {S} spent). */ snowSpent: ManaType[] }
  | { ok: false; need: ManaNeed };

/**
 * Paie un coût avec une réserve (sans la modifier). Les symboles colorés
 * passent d'abord, puis les hybrides, puis le générique avec ce qui reste
 * (l'incolore en premier, puis la couleur la plus abondante).
 */
export function payFromPool(pool: ManaPool, cost: CostSymbol[], x = 0, extraGeneric = 0, snow?: ManaPool, /** Draugr Necromancer : le mana de source neige se dépense comme s'il était de n'importe quelle couleur. */ snowAnyColor = false): PaymentResult {
  const left: ManaPool = { ...pool };
  const spent: ManaType[] = [];
  const snowSpent: ManaType[] = [];
  // Mana de source neige restant dans la réserve (jamais plus que le mana de cette couleur).
  const snowLeft: ManaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const m of MANA_TYPES) snowLeft[m] = Math.min(snow?.[m] ?? 0, left[m]);
  let life = 0;
  // Le mana qui ne vient pas d'une source neige part d'abord : le mana neige reste pour les {S}.
  const take = (m: ManaType) => {
    if (left[m] <= snowLeft[m]) {
      snowLeft[m] -= 1;
      snowSpent.push(m);
    }
    left[m] -= 1;
    spent.push(m);
  };
  for (const s of cost) {
    if (s.kind !== "color") continue;
    if (left[s.mana] < 1) {
      // Draugr Necromancer : un mana de source neige de n'importe quel type paie ce symbole coloré.
      const other = snowAnyColor ? MANA_TYPES.find((t) => snowLeft[t] > 0) : undefined;
      if (!other) return { ok: false, need: { kind: "color", options: [s.mana] } };
      snowLeft[other] -= 1;
      left[other] -= 1;
      spent.push(other);
      snowSpent.push(other);
      continue;
    }
    take(s.mana);
  }
  for (const s of cost) {
    if (s.kind === "hybrid") {
      const best = [...s.options].sort((a, b) => left[b] - left[a])[0]!;
      if (left[best] < 1) {
        const other = snowAnyColor ? MANA_TYPES.find((t) => snowLeft[t] > 0) : undefined;
        if (!other) return { ok: false, need: { kind: "color", options: s.options } };
        take(other);
        continue;
      }
      take(best);
    } else if (s.kind === "phyrexian") {
      const best = [...(s.options ?? [s.mana])].sort((a, b) => left[b] - left[a])[0]!;
      if (left[best] > 0) take(best);
      else life += 2;
    }
  }
  // {S} : un mana de source neige (107.4h), de préférence incolore.
  for (const s of cost) {
    if (s.kind !== "snow") continue;
    const m = (["C", ...MANA_TYPES.filter((t) => t !== "C").sort((a, b) => snowLeft[b] - snowLeft[a])] as ManaType[]).find((t) => snowLeft[t] > 0);
    if (!m) return { ok: false, need: { kind: "snow" } };
    snowLeft[m] -= 1;
    left[m] -= 1;
    spent.push(m);
    snowSpent.push(m);
  }
  // {X}{X} (Numa) : chaque symbole {X} vaut X ; sans symbole {X}, X n'est pas du mana (Immoral Bargain : « sacrifice X creatures », 107.3a).
  let generic = x * cost.filter((s) => s.kind === "x").length + extraGeneric;
  for (const s of cost) {
    if (s.kind === "generic") generic += s.amount;
    // {2/W} : la couleur si on l'a, sinon deux génériques.
    if (s.kind === "twoOrColor") {
      if (left[s.mana] > 0) take(s.mana);
      else generic += 2;
    }
  }
  for (let i = 0; i < generic; i++) {
    const order = ["C", ...[...MANA_TYPES].filter((t) => t !== "C").sort((a, b) => left[b] - left[a])] as ManaType[];
    const m = order.find((t) => left[t] > snowLeft[t]) ?? order.find((t) => left[t] > 0);
    if (!m) return { ok: false, need: { kind: "any" } };
    take(m);
  }
  return { ok: true, pool: left, spent, life, snowSpent };
}

/** Le coût contient-il {X} ? */
export function hasX(cost: string): boolean {
  return /\{X\}/i.test(cost);
}

/** « for each {G}{G} spent to cast ~ » : combien de fois ces symboles sont couverts par le mana dépensé (107.4 ; chaque mana ne compte qu'une fois). */
export function symbolesDepenses(depense: string | undefined, symboles: string): number {
  const besoin: Record<string, number> = {};
  for (const s of symboles) besoin[s] = (besoin[s] ?? 0) + 1;
  const a: Record<string, number> = {};
  for (const s of depense ?? "") a[s] = (a[s] ?? 0) + 1;
  return Math.min(...Object.entries(besoin).map(([s, n]) => Math.floor((a[s] ?? 0) / n)));
}
