/**
 * Changer les cibles, contresorts, dernier recours
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : changer la cible d'un sort, « counter target spell / ability », puis le dernier recours : sujet joueur normalisé et quantité en facteur, sinon phrase non reconnue.
 * Effets produits : `changeTargets`, `counter`.
 */
import { COLORS, amount, thresholdOf } from "../effects-filters.js";
import { parseGroupSentence } from "../effects-group.js";
import { parseSpellEffects } from "../effects.js";
import { parseSpellFilter, spellLabel } from "../effects-match.js";
import { parsePumpSentence } from "../effects-pump.js";
import { parseFactoredQuantity } from "../effects-quantities.js";
import { parseElidedVerb, parsePlayerSentence } from "../effects-subject.js";
import { type Amount, libelleSeuil } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import type { Lecture } from "./contexte.js";
import { payPer } from "./outils.js";

/** Changer les cibles, contresorts, dernier recours : changer la cible d'un sort, « counter target spell / ability », puis le dernier recours : sujet joueur normalisé et quantité en facteur, sinon phrase non reconnue. */
export function lireContresortsDernierRecours(c: Lecture): boolean {
  const { result, target, readAlone, sentences, followUps } = c;
  const { s } = c;
  const { sentence, index } = c;
  let m: RegExpExecArray | null;
  if ((m = /^(change the target of|you may choose new targets for|change a target of) target (?:(.+?) )?spell( or ability)?( with a single target)?( to ~)?$/i.exec(s)) && (!m[5] || /^change a target/i.test(m[1]!))) {
    // Redirect, Misdirection, Deflecting Swat (115.7) : les nouvelles cibles sont choisies par le lanceur ;
    // Spellskite : « change a target of target spell or ability to this creature » (la source devient une des cibles).
    const spell = m[2] ? parseSpellFilter(m[2]) : { types: [], notTypes: [] };
    if (!spell) {
      result.unknown.push(sentence);
      return true;
    }
    const label = `${spellLabel(spell)}${m[3] ? " ou capacité" : ""}${m[4] ? " à cible unique" : ""}`;
    const spec = { label, spell, ...(m[3] ? { stackAbility: { activated: true, triggered: true } } : {}), ...(m[4] ? { singleTarget: true } : {}) };
    result.effects.push({ type: "changeTargets", target: target(spec), ...(m[5] ? { toSelf: true } : {}), ...(/^change the target/i.test(m[1]!) ? { mustChange: true } : {}) });
    return true;
  }
  // Green Slime : « counter target activated or triggered ability from an artifact or enchantment source. If a permanent's ability is countered this way, destroy that permanent. »
  const fromSource = / from an? ((?:artifact|creature|enchantment|land|planeswalker)(?: or (?:artifact|creature|enchantment|land|planeswalker))*) source$/i.exec(s);
  if (fromSource && /^counter target (?:activated|triggered)/i.test(s)) {
    const inner = parseSpellEffects(`${s.slice(0, fromSource.index)}.`, c.cardName);
    const counter = inner.effects[0];
    if (inner.unknown.length === 0 && inner.effects.length === 1 && counter?.type === "counter" && inner.targets[counter.target]?.stackAbility) {
      const spec = inner.targets[counter.target]!;
      const destroyNext = /^if a permanent's ability is countered this way, destroy that permanent$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").trim().replace(/\.$/, ""));
      const t = target({ ...spec, label: `${spec.label} d'une source ${fromSource[1]!.toLowerCase().replace(/ or /g, " ou ")}`, stackAbility: { ...spec.stackAbility!, sourceTypes: fromSource[1]!.toLowerCase().split(" or ") } });
      result.effects.push({ type: "counter", target: t, ...(destroyNext ? { destroySource: true } : {}) });
      if (destroyNext) followUps.push(/^if a permanent's ability is countered this way, destroy that permanent$/i);
      return true;
    }
  }
  // Nimble Obstructionist.
  if (/^counter target activated or triggered ability you don't control$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "capacité activée ou déclenchée que tu ne contrôles pas", stackAbility: { activated: true, triggered: true, pasLaTienne: true } }) });
    return true;
  }
  // Verdant Command : « Counter target loyalty ability of a planeswalker. » (une capacité de loyauté sur la pile).
  if (/^counter target loyalty ability(?: of a planeswalker)?$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "capacité de loyauté", stackAbility: { activated: true, loyalty: true } }) });
    return true;
  }
  const targetsYours = / that targets you or a creature you control$/i.test(s);
  if ((m = /^counter target ((?:[a-z]+ )*?(?:spell|activated ability|triggered ability|activated or triggered ability)(?:(?:,| or|, or) (?:[a-z]+ )*?(?:spell|activated ability|triggered ability))*)$/i.exec(targetsYours ? s.replace(/ that targets you or a creature you control$/i, "").replace(/\bspell or ability$/i, "spell or activated or triggered ability") : s)) && /ability/i.test(m[1]!)) {
    // Stifle, Disallow, Tale's End, Consign to Memory : contrer une capacité (et/ou un sort).
    const stackAbility: { activated?: boolean; triggered?: boolean } = {};
    let spell: ReturnType<typeof parseSpellFilter> | undefined;
    let ok = true;
    for (const part of m[1]!.replace(/,? or /g, ",").split(/,\s*/).filter(Boolean)) {
      if (/^activated ability$/i.test(part)) stackAbility.activated = true;
      else if (/^triggered ability$/i.test(part)) stackAbility.triggered = true;
      else if (/^activated$/i.test(part)) stackAbility.activated = true;
      else if (/^spell$/i.test(part)) spell = { types: [], notTypes: [] };
      else if (/ spell$/i.test(part)) {
        // Sister of Silence : « instant spell, sorcery spell, activated ability, or triggered ability » : l'un ou l'autre type de sort.
        const lu = parseSpellFilter(part.replace(/ spell$/i, ""));
        if (!lu) ok = false;
        else if (!spell) spell = lu;
        else if ([spell, lu].every((f) => f.types.length > 0 && Object.keys(f).every((k) => k === "types" || (k === "notTypes" && f.notTypes.length === 0)))) spell = { ...spell, types: [...spell.types, ...lu.types] };
        else ok = false;
      }
      else ok = false;
    }
    if (!ok) {
      result.unknown.push(sentence);
      return true;
    }
    const label = [stackAbility.activated && stackAbility.triggered ? "capacité activée ou déclenchée" : stackAbility.activated ? "capacité activée" : stackAbility.triggered ? "capacité déclenchée" : "", spell ? `sort ${spellLabel(spell)}`.trim() : ""].filter(Boolean).join(" ou ");
    result.effects.push({ type: "counter", target: target({ label: targetsYours ? `${label} qui vous cible ou cible l'une de vos créatures` : label, stackAbility, ...(spell ? { spell } : {}), ...(targetsYours ? { targetsYours: true } : {}) }) });
    return true;
  }
  // Bring the Ending : « Counter target spell unless its controller pays {2}. Corrupted — Counter that spell instead if its controller has three or more
  // poison counters. » : le même contresort, sans paiement possible quand le contrôleur du sort a ces marqueurs (lu à la résolution, 608.2b).
  const prevCounter = result.effects.at(-1);
  if ((m = /^(?:corrupted — )?counter that spell instead if its controller has (\w+) or more (poison|rad|experience) counters$/i.exec(s)) && prevCounter?.type === "counter" && prevCounter.unless) {
    const n = amount(m[1]!);
    if (typeof n === "number" && Number.isInteger(n)) {
      prevCounter.noPayIf = { counter: m[2]!.toLowerCase(), atLeast: n };
      return true;
    }
  }
  // Pyroblast : « Counter target spell if it's blue. » / « Destroy target permanent if it's blue. » : la cible peut être n'importe quoi, la couleur se vérifie à la résolution (608.2b).
  if ((m = /^counter target spell if it's (white|blue|black|red|green)$/i.exec(s))) {
    const t = target({ label: "sort", spell: { types: [], notTypes: [] } });
    result.effects.push({ type: "counter", target: t, ifTargetIs: { target: t, color: COLORS[m[1]!.toLowerCase()]! } });
    return true;
  }
  // Laquatus's Disdain : « Counter target spell cast from a graveyard. »
  if (/^counter target spell cast from a graveyard$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "sort lancé depuis un cimetière", spell: { types: [], notTypes: [], fromGraveyard: true } }) });
    return true;
  }
  if (/^counter target spell that wasn't cast from its owner's hand$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "sort qui n'a pas été lancé depuis la main de son propriétaire", spell: { types: [], notTypes: [], pasDeLaMain: true } }) });
    return true;
  }
  // Nix : « Counter target spell if no mana was spent to cast it » : tout sort peut être ciblé, la condition est vérifiée à la résolution (608.2c).
  if (/^counter target spell if no mana was spent to cast it$/i.test(s)) {
    const t = target({ label: "sort", spell: { types: [], notTypes: [] } });
    result.effects.push({ type: "counter", target: t, ifTargetIs: { target: t, sansManaDepense: true } });
    return true;
  }
  // Frontline Medic : « Counter target spell with {X} in its mana cost » (107.3).
  if (/^counter target spell with \{X\} in its mana cost$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "sort avec {X} dans son coût de mana", spell: { types: [], notTypes: [], avecX: true } }) });
    return true;
  }
  if (/^counter target spell an opponent controls$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "sort d'un adversaire", spell: { types: [], notTypes: [], opponentControls: true } }) });
    return true;
  }
  // Dawn Charm : « Counter target spell that targets you. »
  if (/^counter target spell that targets you$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "sort qui vous cible", spell: { types: [], notTypes: [] }, targetsYouPlayer: true }) });
    return true;
  }
  // Keep Safe : « Counter target spell that targets a permanent you control. » (une des cibles du sort est un permanent que vous contrôlez).
  if (/^counter target spell that targets a permanent you control$/i.test(s)) {
    result.effects.push({ type: "counter", target: target({ label: "sort qui cible un permanent que vous contrôlez", spell: { types: [], notTypes: [] }, targetsYourPermanent: true }) });
    return true;
  }
  // Spell Blast : « Counter target spell with mana value X » ; Spellstutter Sprite : « … X or less, where X is … » (récrit en « less than or equal to »).
  if ((m = /^counter target (?:(.+) )?spell with mana value (?:(\w+)( or less| or greater)?|((?:less|greater) than .+|equal to .+))$/i.exec(s))) {
    const base = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
    const n = m[2] ? amount(m[2]) : undefined;
    const threshold = m[4]
      ? thresholdOf(`with mana value ${m[4]}`, `with mana value ${m[4]}`.toLowerCase())
      : n === "X" || (typeof n === "number" && !Number.isNaN(n)) ? { stat: "manaValue" as const, cmp: !m[3] ? ("eq" as const) : /less/i.test(m[3]) ? ("le" as const) : ("ge" as const), amount: n } : null;
    if (base && threshold) {
      result.effects.push({ type: "counter", target: target({ label: `${spellLabel(base)} (${libelleSeuil(threshold)})`, spell: { ...base, threshold } }) });
      return true;
    }
  }
  // Repulsive Mutation : « Then counter up to one target spell unless its controller pays mana equal to the greatest power among creatures you control. »
  if ((m = /^(?:then )?counter (up to one )?target (?:(.+) )?spell unless its controller pays mana equal to (.+)$/i.exec(s))) {
    const spec = m[2] ? parseSpellFilter(m[2]) : { types: [], notTypes: [] };
    const q = /\bspell\b/i.test(m[3]!) ? null : quantityOf(m[3]!, -1);
    if (spec && q !== null) {
      const t = target({ label: spellLabel(spec), spell: spec, ...(m[1] ? { upTo: true } : {}) });
      result.effects.push({ type: "counter", target: t, unless: { payer: "targetController", manaPer: { amount: q, each: 1 } } });
      return true;
    }
  }
  if ((m = /^counter target (?:(.+) )?spell(?: unless its controller pays (?:((?:\{[^}]+\})+)(?: plus an additional \{(\d+)\} for each (.+))?|\{(\d+)\} for each (.+?)|\{X\}, where X is (.+?)))?$/i.exec(s))) {
    const spec = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
    if (!spec) {
      result.unknown.push(sentence);
      return true;
    }
    const t = target({ label: spellLabel(spec), spell: spec });
    // Montant variable (Oppressive Will, Spell Rupture) : « {1} for each card in your hand », « {X}, where X is the greatest power among creatures you control ».
    // Seers : « … pays {1} for each card revealed this way » (après « Reveal any number of … cards in your hand »).
    const revele = result.effects.some((e) => e.type === "revealHandChoose") && m[6] && /^cards? revealed this way$/i.test(m[6]);
    const per: { amount: Amount; each: number } | null | undefined = revele
      ? { amount: { q: { revealedCount: true } }, each: parseInt(m[5]!, 10) }
      : m[4]
      ? payPer(m[4], parseInt(m[3]!, 10))
      : m[6]
        ? payPer(m[6], parseInt(m[5]!, 10))
        : m[7]
          ? ((a) => (a ? { amount: a, each: 1 } : null))(quantityOf(m[7], t))
          : undefined;
    if (per === null) {
      result.targets.pop();
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "counter", target: t, ...(m[2] || per ? { unless: { payer: "targetController", ...(m[2] ? { mana: m[2] } : {}), ...(per ? { manaPer: per } : {}) } } : {}) });
    return true;
  }
  // Dernier recours : sujet joueur normalisé (« each player gains 3 life », « target opponent draws two cards »…).
  const lastPlayer = () => {
    for (let i = result.targets.length - 1; i >= 0; i--) if (result.targets[i]!.player && !result.targets[i]!.permanent) return i;
    return -1;
  };
  const playerLu = parsePlayerSentence(s, target, () => result.targets.length - 1, lastPlayer) ?? parseElidedVerb(s, result.effects.at(-1), () => result.targets.length - 1) ?? parseGroupSentence(s) ?? parsePumpSentence(s, target, () => result.targets.length - 1);
  // « You draw X cards and lose X life, where X is … » : le « where X is » ne remplaçait que le dernier X, le premier restait le X payé (Painful Truths) : phrase relue en deux propositions.
  const player = playerLu && /, where X is /i.test(s) && playerLu.some((e) => /"(?:count|amount)":"-?X"/.test(JSON.stringify(e))) ? null : playerLu;
  // Quantité en facteur (effects-quantities.ts) : « … for each … », « …, where X is … » : la phrase relue sans sa quantité.
  c.readAfterOther = index > 0;
  const factored = player ? null : parseFactoredQuantity(s, readAlone);
  if (player) result.effects.push(...player);
  else if (factored) {
    result.targets.push(...factored.targets);
    result.effects.push(...factored.effects);
  } else result.unknown.push(sentence);
  return true;
}
