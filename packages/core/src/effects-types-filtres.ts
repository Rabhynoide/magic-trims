import type { LienDeBlocage } from "./face-a-face.js";
import { thresholdOf } from "./effects-filters.js";


export interface GraveyardFilter {
  /** Abiding Grace : « with mana value 1 » : au moins cette valeur (avec `maxManaValue`, la valeur exacte). */
  minManaValue?: number;
  /** Au moins un de ces types (vide : n'importe quelle carte). */
  types: string[];
  maxManaValue?: number;
  /** « your graveyard », « a graveyard » ou « an opponent's graveyard » (Scavenging Ooze : carte appartenant à un adversaire). */
  /** `event` : Skullsnatcher, « from that player\'s graveyard » (le joueur de l\'événement : le joueur blessé). */
  /** `defending` : Rakshasa Debaser, « from defending player's graveyard » (le joueur que la source attaque). */
  whose: "you" | "any" | "opponent" | "defending" | "event";
  /** Gyrus : « with lesser power » : force imprimée inférieure à celle de la source (la dernière connue si elle est partie, 608.2h). */
  forceSousLaSource?: true;
  /** « another target creature card » : pas la source de la capacité. */
  another?: boolean;
  /** « target Elemental card » : un type de créature. */
  subtype?: string;
  /** « legendary card » (Kethis). */
  legendary?: boolean;
  /** « snow permanent card » (Jorn) : supertype neige. */
  snow?: boolean;
  /** « nonlegendary creature card », « multicolored card », « monocolored », « colorless » (couleurs de la carte). */
  notLegendary?: boolean;
  multicolored?: boolean;
  monocolored?: boolean;
  colorless?: boolean;
  /** « creature card with power 4 or greater » : force imprimée (carte dans un cimetière). */
  minPower?: number;
  maxPower?: number;
  minToughness?: number;
  maxToughness?: number;
  /** Winter Soldier : « mana value less than or equal to ~'s power » (la force de la source de la capacité). */
  maxManaValueSelfPower?: boolean;
  /** Puca's Covenant : valeur de mana au plus égale au nombre de marqueurs de la créature morte (l'objet de l'événement, 608.2h) ; pas elle-même (« another »). */
  maxManaValueEventCounters?: boolean;
  /** Scrap Trawler : « with lesser mana value » : valeur de mana inférieure à celle de l'objet de l'événement (dernière information connue). */
  lesserThanEvent?: boolean;
  /** Harness the Storm : « with the same name as that spell » (201.2a : le sort de l'événement). */
  memeNomQueLeSort?: true;
  /** Gale : « of the other type » : un éphémère si le sort de l'événement est un rituel, un rituel si c'est un éphémère. */
  autreTypeQueLeSort?: true;
  /** Liliana, Defiant Necromancer : « with mana value X » (le X payé pour la capacité, 107.3m). */
  manaValueX?: boolean;
  /** Stir the Grave : « with mana value X or less » ; Fiendish Panda : « less than or equal to ~'s power » (évalué au ciblage et à la résolution). */
  threshold?: FilterThreshold;
  /** Night Nurse : « that was put there from anywhere this turn » (arrivée dans le cimetière ce tour-ci). */
  putThisTurn?: boolean;
  /** Moira, Urborg Haunt : « that was put there from the battlefield this turn » (la carte est morte ou a été sacrifiée ce tour-ci). */
  fromBattlefieldThisTurn?: boolean;
  /** Geth's Summons : le propriétaire du cimetière a au moins ce nombre de marqueurs poison. */
  ownerPoison?: number;
  /** Ghost of Ramirez DePietro : « that was discarded or put there from a library this turn ». */
  discardedOrMilledThisTurn?: boolean;
  /** The Master, Transcendent : « that was milled this turn » (meulée ce tour-ci, 701.17). */
  milledThisTurn?: boolean;
  /** « permanent card » / « nonland permanent card » : seulement pour le libellé (les types sont déjà développés). */
  permanent?: "any" | "nonland";
  /** « noncreature, nonland card » (Warden of the Eye) : aucun de ces types. */
  notTypes?: string[];
  /** « Aura or Equipment card » (Brotherhood Outcast) : au moins un de ces sous-types. */
  subtypes?: string[];
  /** From the Rubble : « creature card of the chosen type » (le type de créature choisi par la source en arrivant). */
  ofChosenType?: boolean;
  /** Desdemona : « that's an artifact or that has mana value 3 or less » (l'un ou l'autre). */
  typeOrMaxMv?: { type: string; maxManaValue: number };
  /** Elena, Turk Recruit : « historic card » (700.6 : artefact, légendaire ou Saga). */
  historic?: boolean;
  /** Elena, Turk Recruit : « non-Assassin » : aucun de ces sous-types. */
  notSubtypes?: string[];
  /** Call to the Netherworld : « black creature card » : au moins une de ces couleurs (lettres W U B R G). */
  colors?: string[];
  /** Groundskeeper : « basic land card » (supertype Basic). */
  basic?: boolean;
  /** Extirpate : « card other than a basic land card ». */
  saufTerrainDeBase?: true;
  /** Groffskithur : « card named ~ » (`~` : le nom de la source, 201.2). */
  named?: string;
  /** Staff of Eden : « card not named X ». */
  sansNom?: string;
  /** Harness the Storm : « card with the same name as that spell » (l'objet de l'événement). */
  nomEvenement?: true;
  /** Echoing Return : « target creature card and all other cards with the same name » : la carte ciblée (numéro) et celles qui portent son nom. */
  memeNom?: { cible: number };
  /** Otrimi : « card with mutate », Niko : « with foretell », Spellpyre Phoenix : « with a cycling ability » (mot-clé imprimé, en minuscules ; « cycling » compte aussi les cyclages de type, 702.29e). */
  withKeyword?: string;
  /** Edgewall Inn : « card that has an Adventure » (715). */
  adventure?: boolean;
  /** Ruxa : « creature card with no abilities » (texte de règles vide, 113.1). */
  noAbilities?: boolean;
  /** « artifact creature card » : tous ces types en plus de `types` (la carte a les deux). */
  alsoTypes?: string[];
  /**
   * « Spirit, instant, or sorcery card », « Dragon creature card or Ugin planeswalker card », « creature or Spacecraft card » :
   * la carte doit correspondre à l'une de ces descriptions (types, sous-types, couleurs, légendaire…), en plus du reste du filtre.
   */
  anyOf?: GraveyardFilter[];
}


/** « force ≤ X », « valeur de mana ≤ une quantité ». */
export function libelleSeuil(t: FilterThreshold): string {
  return `${{ manaValue: "valeur de mana", power: "force", toughness: "endurance" }[t.stat]} ${{ le: "≤", lt: "<", ge: "≥", gt: ">", eq: "=" }[t.cmp]} ${t.amount === "X" ? "X" : typeof t.amount === "object" && "q" in t.amount && "objet" in t.amount.q && t.amount.q.objet.ref === "army" ? "celle de l'Armée amassée" : "une quantité"}`;
}

/** « carte de créature (valeur de mana 3 ou moins) de ton cimetière ». */
export function graveyardLabel(f: GraveyardFilter): string {
  const FR: Record<string, string> = { creature: "créature", artifact: "artefact", enchantment: "enchantement", land: "terrain", planeswalker: "planeswalker", instant: "éphémère", sorcery: "rituel", vehicle: "Véhicule" };
  const kind = (k: GraveyardFilter) => `${k.notSubtypes ? `non-${k.notSubtypes.join(", non-")} ` : ""}${k.legendary ? "légendaire " : ""}${[...k.types, ...(k.alsoTypes ?? [])].map((t) => FR[t] ?? t).join(" ")}${k.subtype ? ` ${k.subtype}` : ""}`.trim();
  const type = f.anyOf ? ` (${f.anyOf.map(kind).join(" / ")})` : f.alsoTypes ? ` de ${[...f.types, ...f.alsoTypes].map((t) => FR[t] ?? t).join(" et de ")}` : f.subtype ? (f.types.length === 1 ? ` de ${FR[f.types[0]!] ?? f.types[0]} ${f.subtype}` : ` ${f.subtype}`) : f.subtypes ? ` ${f.subtypes.join(" ou ")}` : f.permanent ? ` de permanent${f.permanent === "nonland" ? " non-terrain" : ""}` : f.types.length > 0 ? ` de ${f.types.map((t) => FR[t] ?? t).join(" ou ")}` : "";
  const mv = f.maxManaValue !== undefined ? ` (valeur de mana ${f.maxManaValue} ou moins)` : f.manaValueX ? " (valeur de mana X)" : f.lesserThanEvent ? " (valeur de mana inférieure)" : f.threshold ? ` (${libelleSeuil(f.threshold)})` : "";
  const not = f.notTypes && f.notTypes.length > 0 ? ` non-${f.notTypes.map((t) => FR[t] ?? t).join(" ni ")}` : "";
  return `carte${f.historic ? " historique" : ""}${f.notSubtypes ? ` non-${f.notSubtypes.join(", non-")}` : ""}${f.legendary ? " légendaire" : ""}${f.snow ? " de neige" : ""}${f.basic ? " de base" : ""}${type}${f.colors ? ` ${f.colors.map((c) => ({ W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" })[c] ?? c).join(" ou ")}` : ""}${f.withKeyword ? ` avec ${f.withKeyword}` : ""}${f.noAbilities ? " sans capacité" : ""}${f.adventure ? " avec une Aventure" : ""}${f.ofChosenType ? " du type choisi" : ""}${not}${mv} ${f.whose === "you" ? "de ton cimetière" : f.whose === "opponent" ? "du cimetière d'un adversaire" : f.whose === "defending" ? "du cimetière du joueur défenseur" : f.whose === "event" ? "du cimetière du joueur concerné" : "d'un cimetière"}${f.milledThisTurn ? " meulée ce tour" : ""}`;
}


/** « another target creature card with mana value 3 or less from your graveyard » ; `null` si non compris. */
export function parseGraveyardTarget(text: string): GraveyardFilter | null {
  let m: RegExpExecArray | null;
  // Extirpate, Groffskithur : « target card other than a basic land card », « target card named X » (201.2).
  if ((m = /^(.+? card) other than a basic land card( (?:from|in) .+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[2]!}`);
    return inner ? { ...inner, saufTerrainDeBase: true } : null;
  }
  if ((m = /^(.+? card) named (~|[A-Z][^"]*?)( (?:from|in) (?:a|your|an opponent's) graveyard)$/.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[3]!}`);
    return inner && !inner.named ? { ...inner, named: m[2]! } : null;
  }
  if ((m = /^(.+? card) not named (~|[A-Z][^"]*?)( (?:from|in) (?:a|your|an opponent's) graveyard)$/.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[3]!}`);
    return inner ? { ...inner, sansNom: m[2]! } : null;
  }
  if ((m = /^(.+? card) with the same name as that spell( (?:from|in) .+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[2]!}`);
    return inner ? { ...inner, nomEvenement: true } : null;
  }
  // « target blue or red creature card » : l'une ou l'autre couleur.
  if ((m = /^((?:another )?target )((?:white|blue|black|red|green)(?:(?:, |,? or )(?:white|blue|black|red|green))+) (.+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[3]!}`);
    const letter: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    return inner && !inner.colors ? { ...inner, colors: m[2]!.toLowerCase().split(/,? or |, /).map((c) => letter[c]!) } : null;
  }
  // Call to the Netherworld : « target black creature card », Nucklavee : « target red sorcery card » (couleur de la carte).
  if ((m = /^((?:another )?target )(white|blue|black|red|green) (.+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[3]!}`);
    const letter: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    return inner && !inner.colors ? { ...inner, colors: [letter[m[2]!.toLowerCase()]!] } : null;
  }
  // Groundskeeper : « target basic land card ».
  if ((m = /^((?:another )?target )basic (land card .+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTargetBase(`${m[1]!}${m[2]!}`);
    return inner ? { ...inner, basic: true } : null;
  }
  // Charred Graverobber : « target outlaw card » (Assassin, Mercenary, Pirate, Rogue, Warlock : 700.17).
  if ((m = /^((?:another )?target )outlaw (card .+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTargetBase(`${m[1]!}${m[2]!}`);
    return inner ? { ...inner, subtypes: ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"] } : null;
  }
  // Otrimi : « target creature card with mutate », Spellpyre Phoenix : « … with a cycling ability », Ruxa : « … with no abilities ».
  if ((m = /^(.+? card) with (no abilities|a cycling ability|cycling abilities|a kicker ability|awaken|infect|foretell|mutate|flashback|cycling|escape|unearth|disturb|encore|embalm|eternalize)( (?:from|in) .+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[3]!}`);
    if (!inner || inner.withKeyword || inner.noAbilities) return null;
    const kw = m[2]!.toLowerCase();
    return kw === "no abilities" ? { ...inner, noAbilities: true } : { ...inner, withKeyword: /cycling abilit/.test(kw) ? "cycling" : kw === "a kicker ability" ? "kicker" : kw };
  }
  // Edgewall Inn : « target card that has an Adventure from your graveyard ».
  if ((m = /^(.+? card) that has an Adventure( (?:from|in) .+)$/i.exec(text.trim()))) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[2]!}`);
    return inner ? { ...inner, adventure: true } : null;
  }
  // Stir the Grave : « with mana value X or less » ; Fiendish Panda : « with mana value less than or equal to ~'s power » : seuil variable.
  if ((m = /^(.+? card) (with (mana value|power|toughness) (?:X( or less| or greater)?|(?:less|greater) than .+?|equal to .+?))( (?:from|in) (?:your|a|an opponent's|defending player's|that player's) graveyard)$/i.exec(text.trim())) && !parseGraveyardTargetBase(text)) {
    const inner = parseGraveyardTarget(`${m[1]!}${m[5]!}`);
    const threshold = /^with (?:mana value|power|toughness) X\b/i.test(m[2]!)
      ? { stat: m[3]!.toLowerCase() === "mana value" ? ("manaValue" as const) : (m[3]!.toLowerCase() as "power" | "toughness"), cmp: !m[4] ? ("eq" as const) : /less/i.test(m[4]) ? ("le" as const) : ("ge" as const), amount: "X" as const }
      : thresholdOf(m[2]!, m[2]!.toLowerCase());
    return inner && !inner.threshold && threshold ? { ...inner, threshold } : null;
  }
  // Elena, Turk Recruit : « target non-Assassin historic card from your graveyard » (700.6 ; sous-type exclu).
  const hist = /^(another )?target (?:non-([A-Z][a-z]+) )?historic card ((?:from|in) (?:your|a) graveyard)$/.exec(text.trim());
  if (hist) {
    const inner = parseGraveyardTargetBase(`${hist[1] ?? ""}target card ${hist[3]!}`);
    return inner ? { ...inner, historic: true, ...(hist[2] ? { notSubtypes: [hist[2]] } : {}) } : null;
  }
  // From the Rubble : « target creature card of the chosen type from your graveyard » : le type choisi se lit sur la source à la résolution.
  if (/ card of the chosen type (?:from|in) /.test(text)) {
    const inner = parseGraveyardTargetBase(text.replace(" card of the chosen type", " card"));
    return inner ? { ...inner, ofChosenType: true } : null;
  }
  return parseGraveyardTargetBase(text) ?? parseGraveyardKinds(text);
}

const TYPES_CARTE = "creature|artifact|enchantment|land|planeswalker|instant|sorcery|permanent|battle";

/** Une description sans « card » : « non-Human creature », « Dragon creature », « enchantment creature », « legendary », « Ugin planeswalker ». */
function parseKind(desc: string): GraveyardFilter | null {
  const f: GraveyardFilter = { types: [], whose: "any" };
  const subs: string[] = [];
  for (const w of desc.trim().split(/\s+/)) {
    let m: RegExpExecArray | null;
    if ((m = /^non-([A-Z][a-z]+)$/.exec(w))) (f.notSubtypes ??= []).push(m[1]!);
    else if (/^nonlegendary$/i.test(w)) f.notLegendary = true;
    else if (/^legendary$/i.test(w)) f.legendary = true;
    else if (new RegExp(`^(?:${TYPES_CARTE})$`).test(w)) {
      if (w === "permanent") {
        if (f.types.length > 0) return null;
        f.types = [...PERMANENT_TYPES];
        f.permanent = "any";
      } else if (f.types.length === 0) f.types.push(w);
      else (f.alsoTypes ??= []).push(w);
    } else if (/^[A-Z][a-z]+$/.test(w)) subs.push(w);
    else return null;
  }
  if (subs.length > 1) return null;
  if (subs[0]) f.subtype = subs[0];
  if (f.alsoTypes && f.types.length !== 1) return null;
  if (f.types.length === 0 && !f.subtype && !f.notSubtypes && !f.legendary && !f.notLegendary) return null;
  return f;
}

/**
 * Une description de carte que le filtre de base ne lit pas : « artifact creature card » (deux types à la fois), « non-Human creature card »,
 * « Dragon creature card or Ugin planeswalker card », « Plant, Treefolk, or land card », « creature or Spacecraft card with mana value 5 or less ».
 * La description est lue morceau par morceau (`parseKind`), le reste de la phrase (valeur de mana, cimetière) par le filtre de base.
 */
function parseGraveyardKinds(text: string): GraveyardFilter | null {
  const m = /^((?:another )?target )(.+?) cards?((?: with .+?)? (?:from|in) (?:your|a|an opponent's|defending player's|that player's) graveyard.*)$/i.exec(text.trim());
  if (!m || /^(?:target )?$/.test(m[2]!)) return null;
  const rest = parseGraveyardTargetBase(`${m[1]!}card${m[3]!}`) ?? parseGraveyardTarget(`${m[1]!}card${m[3]!}`);
  if (!rest) return null;
  // « Dragon creature card or Ugin planeswalker card » : le mot « card » se répète entre les descriptions.
  const alts = m[2]!.replace(/ cards?(?=,? or |,|$)/gi, "").split(/,? (?:and\/)?or |, /).map(parseKind);
  if (alts.some((a) => !a) || alts.length === 0) return null;
  const kinds = alts as GraveyardFilter[];
  if (kinds.length === 1) {
    const k = kinds[0]!;
    if (rest.types.length > 0 || rest.subtype || rest.notSubtypes || rest.alsoTypes) return null;
    const { whose: _, ...kind } = k;
    return { ...rest, ...kind };
  }
  if (rest.types.length > 0 || rest.anyOf) return null;
  return { ...rest, anyOf: kinds };
}


function parseGraveyardTargetBase(text: string): GraveyardFilter | null {
  // Soulshift : « target Spirit card with mana value 3 or less from your graveyard ».
  // Admiral Brass, Unsinkable : « target Pirate creature card from your graveyard » (sous-type et type de carte à la fois).
  const sub = /^(another )?target ([A-Z][a-z]+(?: or [A-Z][a-z]+)*)( creature| artifact| permanent)? card(?: with mana value (\d+) or less)? from (your|a) graveyard$/.exec(text.trim());
  if (sub && !sub[2]!.split(" or ").some((w) => /^(Creature|Artifact|Enchantment|Land|Planeswalker|Instant|Sorcery|Permanent)$/.test(w))) {
    const names = sub[2]!.split(" or ");
    // Bladewing the Risen : « Dragon permanent card » = un sous-type, parmi les cartes de permanent.
    const isPermanent = sub[3]?.trim() === "permanent";
    return { types: isPermanent ? [...PERMANENT_TYPES] : sub[3] ? [sub[3].trim()] : [], ...(isPermanent ? { permanent: "any" as const } : {}), ...(names.length > 1 ? { subtypes: names } : { subtype: names[0]! }), whose: sub[5]!.toLowerCase() === "your" ? "you" : "any", ...(sub[1] ? { another: true } : {}), ...(sub[4] ? { maxManaValue: parseInt(sub[4], 10) } : {}) };
  }
  // Loyal Retainers : « legendary creature card » ; Ancestral Communion : « permanent card » ; Conduit of Worlds : « nonland permanent card in your graveyard ».
  const T = "creature|artifact|enchantment|land|planeswalker|instant|sorcery|permanent|vehicle";
  // « instant, sorcery, or creature card » → « instant or sorcery or creature card » ; « noncreature, nonland card » : types exclus.
  const notTypes: string[] = [];
  text = text
    .replace(new RegExp(`\\b(${T})(?:, or|,| and/or) (?=(?:${T})\\b)`, "gi"), "$1 or ")
    // Invasion of Tolvada : « nonbattle permanent card ».
    .replace(/\bnon(creature|artifact|enchantment|planeswalker|battle)(?:,|,? and)? /gi, (_, t: string) => (notTypes.push(t.toLowerCase()), ""));
  const m = new RegExp(`^(another )?target (legendary |nonlegendary |multicolored |monocolored |colorless |snow )?(nonland )?((?:${T})(?: or (?:${T}))* )?card(?: with mana value (\\d+) or (?:less|greater)| with mana value less than or equal to (~'s power)| with mana value (X)| with lesser mana value)?(?: with (power|toughness) (\\d+) or (greater|less))? (?:from|in) (your|a|an opponent's|defending player's|that player's) graveyard( that was put there from anywhere this turn| that was put there this turn| that was discarded or put there from a library this turn| that was milled this turn| that was put there from the battlefield this turn)?$`, "i").exec(text.trim());
  if (!m) return null;
  let types = (m[4] ?? "").trim().toLowerCase().split(/ or /).filter(Boolean);
  const permanent = types.includes("permanent");
  if (permanent) types = [...new Set(types.flatMap((t) => (t === "permanent" ? PERMANENT_TYPES : [t])))];
  if (m[3]) types = types.filter((t) => t !== "land");
  if (m[3] && types.length === 0) notTypes.push("land");
  return {
    types,
    ...(notTypes.length > 0 ? { notTypes } : {}),
    // Oracle of Tragedy : « with mana value 3 or greater ».
    ...(m[5] ? (new RegExp(`with mana value ${m[5]} or greater`, "i").test(text) ? { threshold: { stat: "manaValue" as const, cmp: "ge" as const, amount: parseInt(m[5], 10) } } : { maxManaValue: parseInt(m[5], 10) }) : {}),
    ...(m[6] ? { maxManaValueSelfPower: true } : {}),
    ...(m[12] && /put there (?:from anywhere )?this turn/.test(m[12]) ? { putThisTurn: true } : {}),
    ...(m[12] && /discarded/.test(m[12]) ? { discardedOrMilledThisTurn: true } : {}),
    ...(m[12] && /milled/.test(m[12]) ? { milledThisTurn: true } : {}),
    ...(m[12] && /from the battlefield/.test(m[12]) ? { fromBattlefieldThisTurn: true } : {}),
    whose: m[11]!.toLowerCase() === "your" ? "you" : m[11]!.toLowerCase() === "a" ? "any" : /^defending/i.test(m[11]!) ? "defending" : /^that/i.test(m[11]!) ? "event" : "opponent",
    ...(m[1] ? { another: true } : {}),
    ...(m[2] ? { [{ legendary: "legendary", nonlegendary: "notLegendary", multicolored: "multicolored", monocolored: "monocolored", colorless: "colorless", snow: "snow" }[m[2].trim().toLowerCase()]!]: true } : {}),
    ...(m[7] ? { manaValueX: true } : {}),
    ...(/ with lesser mana value /i.test(text) ? { lesserThanEvent: true } : {}),
    ...(m[8] ? { [`${m[10] === "greater" ? "min" : "max"}${m[8]!.toLowerCase() === "power" ? "Power" : "Toughness"}`]: parseInt(m[9]!, 10) } : {}),
    ...(permanent ? { permanent: m[3] ? "nonland" : "any" } : {}),
  } as GraveyardFilter;
}


export const PERMANENT_TYPES = ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"];


export interface PermanentFilter {
  /** Au moins un de ces types (vide : n'importe quel permanent). */
  types: string[];
  /** Aucun de ces types. */
  notTypes: string[];
  /** Midnight Arsonist : « without mana abilities » (605.1a). */
  sansCapaciteDeMana?: true;
  /** Tous ces types en plus (« artifact creature » : types [artifact], alsoTypes [creature]). */
  alsoTypes?: string[];
  /** `notYou` : « you don't control » (coéquipiers compris) ; `opponent` : « an opponent controls » (pas un coéquipier, 102.3). */
  controller?: "you" | "notYou" | "opponent";
  /** Triumph of Gerrard : « with the greatest power » : aucune créature de son contrôleur n'a plus de force. */
  plusForte?: true;
  /** The Apprentice's Folly : « that doesn't have the same name as a token you control ». */
  nomSansJeton?: true;
  /** « your Ring-bearer » : le porteur de l'Anneau de son contrôleur (701.54e). */
  ringBearer?: true;
  /** Coveted Falcon : « permanent you own but don't control » (le propriétaire est le lanceur). */
  owner?: "you" | "notYou" | /** « an opponent owns », « an opponent's graveyard » : pas un coéquipier (102.3). */ "opponent";
  /** `attackingOrBlocking` : « target attacking or blocking creature » (Eiganjo, Seat of the Empire). */
  /** Templar Knight : « untapped attacking creatures » : dégagé, en plus de `state`. */
  degage?: true;
  state?: "attacking" | "blocking" | "attackingOrBlocking" | "tapped" | "untapped" | "unblocked" | "blocked" | /** Alarum, Ruthless Instincts : « nonattacking creature ». */ "notAttacking";
  /** « with total power and toughness 5 or less » (Cut Down). */
  maxTotalPT?: number;
  /** Un sous-type (« Enchant Forest »). */
  subtype?: string;
  /** L'un de ces sous-types (« Equip Shaman, Warlock, or Wizard »). */
  anySubtype?: string[];
  /** « non-Elf creature » : pas de ce sous-type (Ruthless Winnower). */
  notSubtype?: string;
  /** Whelming Wave : « except for Krakens, Leviathans, Octopuses, and Serpents » (aucun de ces sous-types). */
  notSubtypes?: string[];
  /** « legendary creature » : seulement les permanents légendaires. */
  legendary?: boolean;
  /** « artifact creatures and/or Vehicles » (Mechtitan Core) : un permanent qui correspond, ou un Véhicule (en plus du filtre). */
  orVehicle?: boolean;
  /** « nonblack » : aucune de ces couleurs. */
  notColors?: string[];
  /** « green creature » (Natural Order) : au moins une de ces couleurs. */
  colors?: string[];
  /** « with mana value 4 or greater » (W'Kabi), « … 3 or less ». */
  minManaValue?: number;
  /** Anticausal Vestige : « mana value less than or equal to the number of lands you control » (compté à la résolution). */
  maxManaValueLands?: boolean;
  /**
   * Seuil variable : « with mana value less than or equal to that spell's mana value » (Hammerhead Tyrant), « with power greater than the number
   * of cards in your hand » (Nightmare Unmaking), « toughness X or less, where X is … » (Scourge of Fleets). La quantité est évaluée à la
   * résolution (et au ciblage pour une cible, 601.2c / 608.2b), puis ramenée aux bornes `min…` / `max…`.
   */
  threshold?: FilterThreshold;
  maxManaValue?: number;
  /** Kinetic Ooze : « with mana value X or less » (`max`) ; Entrancing Melody : « with mana value X » (`eq`) : le X du sort ou de la capacité (vérifié pour une cible). */
  manaValueX?: "max" | "eq";
  /** « creature with power 4 or greater » (Ornery Dilophosaur). */
  minPower?: number;
  maxPower?: number;
  /** Mentor (702.134a) : « with lesser power » : force inférieure à celle de la source (vérifié pour une cible). */
  lesserPowerThanSource?: boolean;
  /** The Master, Mesmerist : « with power less than or equal to ~'s power » (force de la source, au moment de cibler et de résoudre). */
  powerAtMostSource?: boolean;
  /** « with toughness 4 or greater » (Valorous Stance). */
  minToughness?: number;
  maxToughness?: number;
  /** « creature with flying » (Jagged-Scar Archers) : a ce mot-clé (en minuscules). */
  withKeyword?: string;
  /** « creature without flying » (Thunder Dragon) : n'a pas ce mot-clé (en minuscules). */
  withoutKeyword?: string;
  /** « without first strike, double strike, or vigilance » : aucun de ces mots-clés. */
  withoutAnyKeyword?: string[];
  /** « creature with flying or reach » : a l'un de ces mots-clés (en minuscules). */
  withAnyKeyword?: string[];
  /** « creature with flying and haste » : a tous ces mots-clés (en minuscules). */
  withAllKeywords?: string[];
  /** « multicolored permanent » (700.6 : au moins deux couleurs), « monocolored » (exactement une), « colorless » (aucune). */
  multicolored?: boolean;
  monocolored?: boolean;
  colorless?: boolean;
  /** « permanent that's one or more colors » (Ugin) : au moins une couleur (105.2). */
  colored?: boolean;
  /** « historic permanent » (700.6) : artefact, légendaire ou Saga. */
  historic?: boolean;
  /** Desynchronization : « permanent that's not historic » (700.6). */
  notHistoric?: boolean;
  /** « basic land » : supertype « Basic ». */
  basic?: boolean;
  /** « snow land », « snow permanent » : supertype « Snow » (205.4a) ; « nonsnow creature » passe par `notTypes: ["snow"]`. */
  snow?: boolean;
  /** « nontoken Elf » : seulement les cartes ; `token` : seulement les jetons. */
  nontoken?: boolean;
  token?: boolean;
  /** Tombstone Stairwell : « tokens created with this enchantment » : les jetons créés par la source (`CardInstance.createdBy`), résolus en `ids` à l'exécution (`resoudreTypes`). */
  createdWithSource?: true;
  /** The Wasp : « creature defending player controls » : contrôlée par le joueur que la source attaque. */
  defendingPlayer?: boolean;
  /** Modifiée (700.9) : a un marqueur, est équipée, ou est enchantée par une Aura de son contrôleur (Iron Man, Araña). */
  modified?: boolean;
  /** « that was dealt damage this turn » (Fatal Blow, Stingblade Assassin) : a reçu des blessures ce tour (`CardInstance.lastDamagedTurn`). */
  damagedThisTurn?: boolean;
  /** Avenging Arrow, Restore the Peace : « that dealt damage this turn » : ce permanent a infligé des blessures ce tour, à n'importe quoi. */
  aBlesseCeTour?: true;
  /** Topple, Wretched Banquet : « with the greatest power among creatures on the battlefield » (à égalité, toutes conviennent). */
  extreme?: { quoi: "power" | "toughness"; sens: "max" | "min" };
  /** Embrasement : « that didn't enter this turn », « that isn't all colors », « that was activated this turn » (planeswalker). */
  pasCeTour?: true;
  /** Cut Short : une capacité de ce permanent a été activée ce tour (`CardInstance.activeeCeTour`). */
  activeCeTour?: true;
  toutesCouleurs?: boolean;
  /** Extinction Event, Desecrate Reality : « with an odd mana value » (zéro est pair, 107.1). */
  parite?: { quoi: "manaValue" | "power"; impair: boolean };
  /** Admiral Beckett Brass : « controlled by a player who was dealt combat damage by three or more Pirates this turn » (`PlayerState.combatDamagedBy`). */
  controllerCombatDamagedBy?: { subtype: string; min: number };
  /** Joyful Stormsculptor : « each battle they protect » : une bataille dont le protecteur est un adversaire (310.8). */
  protegeeParAdversaire?: true;
  /** Forge of Heroes : « target commander that entered this turn » (un commandant ; arrivé sur le champ de bataille ce tour) ; `false` : « noncommander » (pas un commandant). */
  commander?: boolean;
  enteredThisTurn?: boolean;
  /** « … under your control this turn » : arrivé sous le contrôle de celui qui le contrôle (pas volé depuis). */
  enteredUnder?: boolean;
  /** The Fifth Doctor : « creature you control that didn't attack or enter this turn » (ni déclarée attaquante, 508.1, ni arrivée ce tour). */
  quietThisTurn?: boolean;
  /** Kratos, Angel's Trumpet, Season of the Witch : « that didn't attack this turn » (jamais déclarée attaquante ce tour, 508.1). */
  pasAttaqueCeTour?: true;
  /** Master of the Veil, Weaver of Lies : « with a morph ability » (702.37, mégamue comprise). */
  mue?: true;
  /** « creatures that attacked this turn » (Waves of Aggression) : déclarées attaquantes ce tour (`attackedTurn`). */
  attackedThisTurn?: boolean;
  /** The Curse of Fenric : « creature named Fenric » (nom actuel, après les couches). */
  named?: string;
  /** Winnow : « if another permanent with the same name is on the battlefield » : un autre permanent porte son nom (201.2). */
  nomPartage?: true;
  /** Yenna : « that doesn't have the same name as another permanent you control » (201.2, face cachée : aucun nom). */
  nomUniqueChezToi?: true;
  /** Barroom Brawl : « the opponent to your left controls » : l'adversaire en jeu le plus proche à gauche. */
  chezAdversaireDeGauche?: true;
  /** Clever Conjurer : « permanent not named ~ » (`~` : le nom de la source). */
  sansNom?: string;
  /**
   * Maelstrom Pulse, Echoing Truth : « target X and all other Ys with the same name as that X » : la cible, et les permanents du filtre qui portent son nom
   * (201.2, face cachée : aucun nom, 708.2) ; `memeControleur` : « that player controls ». Résolu en `ids` par `resoudreTypes`.
   */
  memeNom?: { cible: number | "source"; memeControleur?: true };
  /** Nelly Borca, Hot Pursuit : « suspected creatures », « goaded creature », « goaded and/or suspected creatures » (701.15, 701.60). */
  status?: "goaded" | "suspected" | "goadedOrSuspected";
  /** Winds of Rath : « creatures that aren't enchanted » (`false`) : aucune Aura attachée. */
  enchanted?: boolean;
  /** « Enchant creature with another Aura attached to it » : une Aura est attachée (l'Aura elle-même est écartée par les actions basées sur l'état). */
  avecAura?: boolean;
  /** Cloud, Ex-SOLDIER : « equipped attacking creature you control » (au moins un Équipement attaché). */
  equipped?: boolean;
  /** Soul Snare, Stalking Leonin : « creature that's attacking you (or a planeswalker you control) » (du point de vue du contrôleur de l'effet). */
  attackingYou?: "you" | "youOrPlaneswalker" | "opponent";
  /** Otherworldly Escort : « creature that dealt damage to you this turn » (`CardInstance.dealtDamageTo`). */
  dealtDamageToYou?: boolean;
  /** Witch-king of Angmar : « that dealt combat damage to you this turn » (`"toi"`) ; Indulge : « … to a player this turn ». */
  blesseAuCombat?: "toi" | "joueur" | { joueur: string };
  /** Aragorn, Hornburg Hero : « a renowned creature » (702.112b). */
  renommee?: true;
  /** Kaust, Eyes of the Glade : « that was turned face up this turn ». */
  retourneeCeTour?: true;
  /** Kassandra, Eagle Bearer : « with a legendary Equipment attached to it ». */
  equipementLegendaire?: true;
  /** « with no counters on them » (Damning Verdict) : `none` ; « with a counter on it » : `any`. */
  counters?: "none" | "any";
  /** Hauntwoods Shrieker : « target face-down permanent » (`true`) ; Whisperwood Elemental : « face-up » (`false`). */
  faceDown?: boolean;
  /** « without a +1/+1 counter on it » (Wave Goodbye) : pas de marqueur de ce genre. */
  withoutCounter?: string;
  /** « with a +1/+1 counter on it » : au moins un marqueur de ce genre. */
  withCounter?: string;
  /** « that aren't of the chosen type » (Raise the Palisade) : exclut / exige le type choisi à la résolution. */
  chosenType?: "is" | "isNot";
  /** « of the chosen color » (Pentarch Paladin, Wash Out) : la couleur choisie par la source (`CardInstance.chosenType`), résolue en `colors` par `resoudreTypes` ; sinon rien ne convient. */
  couleurChoisie?: true;
  /** Radiance : la cible de ce rang et les autres objets qui partagent une couleur avec elle, résolus en `anyOf` par `resoudreTypes` ; sinon rien ne convient. Une cible incolore est seule (105.2c). */
  couleurPartagee?: number;
  /**
   * « that shares a creature type with … » : l'objet de comparaison (la source, l'objet de l'événement, la créature sacrifiée, le permanent
   * enchanté ou équipé par la source, la cible de ce rang). `compris` : cet objet lui-même convient toujours (« enchanted creature and other creatures … »).
   */
  partage?: { avec: "source" | "event" | "sacrifiee" | "hote" | number; compris?: true };
  /** `chosenType` et `partage` une fois résolus (`resoudreTypes`) : au moins un des types de `parmi` (« * » : tous les types), aucun de `sauf`, ou l'objet `ouId`. */
  typesResolus?: { parmi?: string[]; sauf?: string[]; ouId?: string };
  /** Lien de blocage (« blocking or blocked by ~ », « that blocked this turn ») : résolu en `ids` par `resoudreTypes` ; sinon rien ne convient. Voir `face-a-face.ts`. */
  face?: LienDeBlocage;
  /**
   * « that creature », « both creatures » d'un déclencheur (`lecteurs/face-a-face.ts`) : l'objet de l'événement, la source ; `choisis` : les permanents
   * retenus par `choisirPermanents` plus tôt dans la même résolution (`lecteurs/permanents-choisis.ts`) ; `blesses` : « dealt damage this way », ceux que la source
   * vient de blesser ; résolu en `ids`.
   */
  objets?: ("event" | "source" | "choisis" | "blesses" | /** Betrothed of Fire : « Sacrifice enchanted creature » (coût) : le permanent auquel la source est attachée. */ "hote" | /** « those creatures » : le lot de l'événement (« one or more creatures attack »). */ "lot" | /** « creature that saddled / crewed it this turn » (702.171c, 702.122d). */ "selleurs" | "equipage")[];
  /** « attacking that player », « attacking your opponents and/or planeswalkers they control » (508.1b) ; résolu en `ids`. */
  attaque?: import("./defenseur.js").CibleDAttaque;
  /** Kjeldoran Pride : « other than enchanted creature » : pas l'hôte de la source ; résolu en `saufIds`. */
  saufHote?: true;
  /** Aucun de ces objets (`saufHote` résolu). */
  saufIds?: string[];
  /** Killian : « enchanted by an Aura you control » : au moins une des Auras attachées est contrôlée par le joueur qui regarde. */
  enchantedByYou?: true;
  /** Treefolk Mystic : « all Auras attached to that creature » : attaché à l'objet de l'événement ; résolu en `ids`. */
  attacheA?: "event" | "source";
  /** Devout Harpist, Savaen Elves, Crown of the Ages : « Aura attached to a creature / a land [you control] » : attaché à un permanent de ce filtre. */
  attacheAUn?: PermanentFilter;
  /** Seulement ces objets (`face`, `objets`, `attacheA` résolus). */
  ids?: string[];
  /**
   * Union de filtres aux adjectifs différents : « enchantment, tapped artifact, or tapped creature » (Nahiri, the Harbinger),
   * « legendary creature and planeswalker you control » (Mobilized District). Le permanent correspond à l'un d'eux ;
   * `types` est l'union de leurs types, le contrôleur du filtre parent s'applique à chacun.
   */
  anyOf?: PermanentFilter[];
  /** Symmetry Matrix : « with power equal to its toughness » ; Fecund Greenshell : « with toughness greater than its power » ; Ms. Marvel : « with power greater than its base power » (208.4). */
  /** Dwarven Lightsmith : « your team controls » : le joueur ou un coéquipier. */
  equipe?: true;
  rapportForce?: "egale" | "inegale" | "enduranceSup" | "plusQueBase";
  /** Rapid Augmenter : « with base power 1 » (208.4b). */
  basePower?: number;
  /** Avec `basePower` : « with base power and toughness 2/2 ». */
  baseToughness?: number;
}


/** Condition entre les deux permanents échangés, vérifiée à la résolution. */
export type ExchangeRelation = "differentPlayers" | "sharePermanentType" | "shareCardType" | "lesserManaValue" | /** Spawnbroker : la force de la seconde est au plus celle de la première. */ "lesserPower" | /** Legerdemain, Gauntlets of Chaos : « that shares one of those types with it » : un de ces types en commun. */ { types: string[] };


export interface SpellFilter {
  types: string[];
  notTypes: string[];
  /** Spell Queller : « spell with mana value 4 or less » (valeur de mana sur la pile, X compris, 202.3e). */
  maxManaValue?: number;
  /** Spell Blast : « target spell with mana value X » ; Spellstutter Sprite : « X or less, where X is … ». */
  threshold?: FilterThreshold;
  /** Tale's End : « legendary spell ». */
  legendary?: boolean;
  /** Consign to Memory : « colorless spell ». */
  colorless?: boolean;
  /** Null Elemental Blast : « multicolored spell » (deux couleurs ou plus). */
  multicolored?: boolean;
  /** « monocolored spell » (une seule couleur). */
  monocolored?: boolean;
  /** Red Elemental Blast : « blue spell », « red or green spell » : au moins une de ces couleurs (105.2). */
  colors?: string[];
  /** « nonblue spell » : aucune de ces couleurs. */
  notColors?: string[];
  /** Lithoform Engine : « target instant or sorcery spell you control ». */
  youControl?: boolean;
  /** Frontline Medic : « target spell with {X} in its mana cost ». */
  avecX?: true;
  /** Smirking Spelljacker : « target spell an opponent controls » (le contrôleur du sort est un adversaire du contrôleur de la capacité). */
  opponentControls?: boolean;
  /** Errant, Street Artist : « target spell you control that wasn't cast » (une copie de sort, 707.10). */
  pasLance?: true;
  /** Laquatus's Disdain : « target spell cast from a graveyard » (le sort a été lancé depuis un cimetière). */
  fromGraveyard?: boolean;
  /** Wash Away : « target spell that wasn't cast from its owner's hand » (une copie n'a pas été lancée : elle convient). */
  pasDeLaMain?: true;
  /** Declaration of Naught : « spell with the chosen name » (le nom choisi par la source, `chosenType`). */
  nomChoisi?: true;
  /** « spell named X ». */
  named?: string;
  /** Mindreaver : « spell with the same name as a card exiled with ~ » (607.2a). */
  nomExile?: true;
  /** Nullify, Hisoka's Defiance : « creature or Aura spell », « Spirit or Arcane spell » : au moins un de ces sous-types (ou un des `types`, s'il y en a). */
  sousTypes?: string[];
  /** Ertai's Trickery : « if it was kicked » : un coût de kick a été payé (702.33d). */
  kicke?: true;
  /** Faerie Trickery : « non-Faerie spell ». */
  sansSousType?: string;
}

/** Seuil variable d'un filtre : caractéristique, comparaison, quantité (`PermanentFilter.threshold`). */
export interface FilterThreshold {
  stat: "manaValue" | "power" | "toughness";
  cmp: "le" | "lt" | "ge" | "gt" | "eq";
  amount: import("./effects-types-quantites.js").Amount;
}
