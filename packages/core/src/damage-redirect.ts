// Effets de redirection de blessures (614.9) : « All damage that would be dealt to you is dealt to enchanted creature instead » (Pariah),
// « The next 1 damage that would be dealt to this creature this turn is dealt to target creature you control instead » (en-Kor),
// « The next time a source of your choice would deal damage to you this turn, that damage is dealt to this creature instead » (Beacon of Destiny).
// Lecture seule ici (pas d'import du moteur, pour éviter les cycles : les filtres et les cibles sont passés en paramètre) ; l'application est
// dans `routeDamage` (`reducer.ts`), avant la file des remplacements et préventions de `modifyDamage`.

import type { ChosenSource, PermanentFilter, TargetSpec } from "./effects-types.js";

/** Les blessures concernées : celles destinées à ces joueurs ou permanents (une seule clause suffit). Absent : tout destinataire. */
export interface RedirectVictims {
  you?: boolean;
  /** Le permanent qui porte l'effet (« this creature », « ~ », « it »). */
  self?: boolean;
  /** « enchanted / equipped creature » : le permanent auquel la source est attachée. */
  attached?: boolean;
  /** « permanents you control » (« other » : la destination n'est jamais redirigée vers elle-même). */
  permanents?: boolean;
  /** « creatures you control ». */
  creatures?: boolean;
  /** Soltari Guerrillas : « to an opponent ». */
  opponents?: boolean;
  /** Numéro de cible (dans `targets` de la lecture, renuméroté par l'appelant). */
  target?: number;
}

/** La source des blessures concernées. Absent : toute source. */
export interface RedirectBy {
  /** 609.7 : « a source of your choice ». */
  chosen?: ChosenSource;
  target?: number;
  self?: boolean;
  /** « by artifacts », « by unblocked creatures » : un permanent qui correspond au filtre. */
  filter?: PermanentFilter;
  /** « an instant or sorcery spell » : un sort de l'un de ces types. */
  spellTypes?: string[];
  /** Harsh Judgment : « of the chosen color » : la couleur choisie par le permanent qui porte l'effet. */
  chosenColor?: boolean;
}

/** Où vont les blessures. */
export interface RedirectDest {
  self?: boolean;
  attached?: boolean;
  you?: boolean;
  target?: number;
  /** « its controller » / « that source's controller » : le contrôleur de la source des blessures. */
  sourceController?: boolean;
  /** Treacherous Link : « its controller » = le contrôleur de la créature enchantée (le destinataire initial). */
  victimController?: boolean;
  /** Shield Dancer : « that creature deals that damage to itself » : la source elle-même. */
  source?: boolean;
}

export interface DamageRedirectSpec {
  /** 615.7 (même fonctionnement) : « the next N damage » ; « X » payé. */
  next?: number | "X";
  /** 615.8 : « the next time » : la prochaine blessure seulement, quelle que soit sa quantité. */
  once?: boolean;
  combat?: boolean;
  to?: RedirectVictims;
  by?: RedirectBy;
  dest: RedirectDest;
}

interface RedirectDeps {
  filter: (text: string) => PermanentFilter | null;
  /** Spécification d'une cible (« target creature you control », « any target ») ; `null` : les cibles ne sont pas permises (statiques). */
  target: ((text: string) => TargetSpec | null) | null;
}

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const SELF = "(?:~|this creature|it)";

/** 609.7 : « a source of your choice », « a red source of your choice », « a black or red source… », « an artifact source… », « a creature of your choice ». */
export function chosenSourceOf(text: string): ChosenSource | null {
  // Story Circle, Prismatic Circle : « a source of your choice of the chosen color » ; Circle of Solace : « a creature of the chosen type ».
  if (/^a source of your choice of the chosen color$/i.test(text)) return { chosen: "color" };
  if (/^a creature of the chosen type$/i.test(text)) return { types: ["Creature"], chosen: "type" };
  const mm = /^an? (?:((?:white|blue|black|red|green|artifact|land)(?: or (?:white|blue|black|red|green|artifact|land))?) )?(source|creature) of your choice$/i.exec(text);
  if (!mm) return null;
  const words = mm[1] ? mm[1].toLowerCase().split(" or ") : [];
  const COLOR: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  const colors = words.filter((w) => COLOR[w]).map((w) => COLOR[w]!);
  const types = [...words.filter((w) => !COLOR[w]).map((w) => w.charAt(0).toUpperCase() + w.slice(1)), ...(/^creature$/i.test(mm[2]!) ? ["Creature"] : [])];
  // « a red or artifact source » (mélange couleur / type) : non lu.
  if (colors.length > 0 && words.length !== colors.length) return null;
  return { ...(colors.length ? { colors } : {}), ...(types.length ? { types } : {}) };
}

/**
 * Lit une redirection. `turn` : l'effet dure jusqu'à la fin du tour (sort ou capacité résolus) ; sinon c'est une capacité statique.
 * `targets` : les cibles à déclarer, dans l'ordre du texte (les numéros `target` des champs renvoient à cette liste).
 */
export function parseDamageRedirect(sentence: string, deps: RedirectDeps): { spec: DamageRedirectSpec; turn: boolean; targets: TargetSpec[] } | null {
  const s = sentence.trim().replace(/\.$/, "");
  const targets: TargetSpec[] = [];
  const addTarget = (text: string, distinct = false): number | null => {
    if (!deps.target) return null;
    const t = text.toLowerCase();
    const spec: TargetSpec | null =
      t === "target creature, planeswalker, or player" ? { label: "créature, planeswalker ou joueur", player: true, permanent: { types: ["creature", "planeswalker"], notTypes: [] } } : deps.target(t);
    if (!spec) return null;
    targets.push(distinct ? { ...spec, distinct: true } : spec);
    return targets.length - 1;
  };
  const victims = (text: string): RedirectVictims | null => {
    const t = text.trim().toLowerCase();
    if (t === "you") return { you: true };
    if (t === "an opponent") return { opponents: true };
    if (new RegExp(`^${SELF}$`, "i").test(t)) return { self: true };
    if (/^(?:enchanted|equipped) creature$/.test(t)) return { attached: true };
    if (/^you and(?:\/or)? (?:other )?permanents you control$/.test(t)) return { you: true, permanents: true };
    if (/^you and(?:\/or)? creatures you control$/.test(t)) return { you: true, creatures: true };
    if (new RegExp(`^${SELF} and/or you$`, "i").test(t)) return { self: true, you: true };
    if (/^target /.test(t)) {
      const k = addTarget(t);
      return k === null ? null : { target: k };
    }
    return null;
  };
  const bySource = (text: string): RedirectBy | null => {
    const t = text.trim().toLowerCase();
    const chosen = chosenSourceOf(t);
    if (chosen) return { chosen };
    if (new RegExp(`^${SELF}$`, "i").test(t)) return { self: true };
    if (t === "unblocked creatures") return { filter: { types: ["creature"], notTypes: [], state: "unblocked" } };
    if (/^an instant or sorcery spell$/.test(t)) return { spellTypes: ["Instant", "Sorcery"] };
    if (/^target (?:attacking|unblocked) creature$/.test(t)) {
      const k = t === "target unblocked creature" && deps.target ? (targets.push({ label: "créature attaquante non bloquée", permanent: { types: ["creature"], notTypes: [], state: "unblocked" } }), targets.length - 1) : addTarget(t);
      return k === null ? null : { target: k };
    }
    if (/^(?:artifacts|creatures)$/.test(t)) {
      const f = deps.filter(t);
      return f ? { filter: f } : null;
    }
    return null;
  };
  // La destination se lit en dernier (ordre des cibles dans le texte).
  const dest = (text: string, ctx: { by?: RedirectBy; to?: RedirectVictims }): RedirectDest | null => {
    const t = text.trim().toLowerCase();
    if (new RegExp(`^(?:~|this creature)$`, "i").test(t)) return { self: true };
    if (/^(?:enchanted|equipped) creature$/.test(t)) return { attached: true };
    if (t === "you") return { you: true };
    if (t === "that source's controller") return { sourceController: true };
    if (t === "its controller") {
      if (ctx.by && (ctx.by.target !== undefined || ctx.by.chosen || ctx.by.spellTypes)) return { sourceController: true };
      if (ctx.to?.attached && !ctx.by) return { victimController: true };
      return null;
    }
    const another = /^another (target .+)$/.exec(t);
    if (another) {
      // 115.3 : les deux mots « target » désignent des objets différents.
      const first = ctx.to?.target ?? ctx.by?.target;
      if (first === undefined) return null;
      targets[first] = { ...targets[first]!, distinct: true };
      const k = addTarget(another[1]!, true);
      return k === null ? null : { target: k };
    }
    if (/^(?:target .+|any target)$/.test(t) && !/opponent's choice/.test(t)) {
      const k = addTarget(t);
      return k === null ? null : { target: k };
    }
    return null;
  };
  const amount = (word: string | undefined): number | "X" | undefined => {
    if (!word) return undefined;
    if (/^x$/i.test(word)) return "X";
    const n = NUMBERS[word.toLowerCase()] ?? parseInt(word, 10);
    return Number.isFinite(n) ? n : undefined;
  };
  let m: RegExpExecArray | null;
  // A. « All [combat] damage / The next N damage that would be dealt [this turn] to V [this turn] [by S] [this turn] is dealt to D instead. »
  if (
    (m = /^(all|the next (\d+|x|one|two|three|four|five)) (combat )?damage that would be dealt( this turn)? (?:to (.+?))?( this turn)?(?: by (.+?))?( this turn)? is dealt to (.+?) instead$/i.exec(s))
  ) {
    const turn = !!(m[4] || m[6] || m[8]);
    const next = amount(m[2]);
    if (m[2] && next === undefined) return null;
    if (next !== undefined && !turn) return null;
    const to = m[5] ? victims(m[5]) : undefined;
    if (to === null) return null;
    const by = m[7] ? bySource(m[7]) : undefined;
    if (by === null || (!to && !by)) return null;
    const d = dest(m[9]!, { ...(by ? { by } : {}), ...(to ? { to } : {}) });
    if (!d) return null;
    return { spec: { ...(next !== undefined ? { next } : {}), ...(m[3] ? { combat: true } : {}), ...(to ? { to } : {}), ...(by ? { by } : {}), dest: d }, turn, targets };
  }
  // B. Harm's Way : « The next N damage that S would deal to V this turn is dealt to D instead. »
  if ((m = /^the next (\d+|x|one|two|three|four|five) damage that (.+?) would deal to (.+?) this turn is dealt to (.+?) instead$/i.exec(s))) {
    const next = amount(m[1]);
    const by = bySource(m[2]!);
    const to = by && victims(m[3]!);
    const d = to && dest(m[4]!, { by, to });
    return next !== undefined && d ? { spec: { next, by: by!, to: to!, dest: d }, turn: true, targets } : null;
  }
  // C. « The next time S would deal [combat] damage [to V] this turn, that damage is dealt to D instead / (that source | it | …) deals that damage to D instead. »
  if ((m = /^the next time (.+?) would deal (combat )?damage(?: to (.+?))? this turn, (?:that damage is dealt to (.+?)|(?:that source|that spell|that creature|it) deals that damage to (.+?)) instead$/i.exec(s))) {
    const by = bySource(m[1]!);
    if (!by) return null;
    const to = m[3] ? victims(m[3]) : undefined;
    if (to === null) return null;
    const dText = m[4] ?? m[5]!;
    const d = /^itself$/i.test(dText) && m[5] ? { source: true } : dest(dText, { by, ...(to ? { to } : {}) });
    return d ? { spec: { once: true, ...(m[2] ? { combat: true } : {}), by, ...(to ? { to } : {}), dest: d }, turn: true, targets } : null;
  }
  // E. Harsh Judgment : « If an instant or sorcery spell of the chosen color would deal damage to you, it deals that damage to its controller instead. »
  if (/^if an instant or sorcery spell of the chosen color would deal damage to you, it deals that damage to its controller instead$/i.test(s)) {
    return { spec: { to: { you: true }, by: { spellTypes: ["Instant", "Sorcery"], chosenColor: true }, dest: { sourceController: true } }, turn: false, targets };
  }
  // D. Glarecaster, Mirrorwood Treefolk : « The next time damage would be dealt to V this turn, that damage is dealt to D instead. »
  if ((m = /^the next time damage would be dealt to (.+?) this turn, that damage is dealt to (.+?) instead$/i.exec(s))) {
    const to = victims(m[1]!);
    const d = to && dest(m[2]!, { to });
    return d ? { spec: { once: true, to: to!, dest: d }, turn: true, targets } : null;
  }
  return null;
}
