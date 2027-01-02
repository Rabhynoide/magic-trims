import { corpsPreconsBibliotheque } from "./lecteurs/precons-bibliotheque.js";
import { corpsPreconsLot2 } from "./lecteurs/precons-lot2.js";
import { corpsPreconsLot3 } from "./lecteurs/precons-lot3.js";
import { corpsPreconsLot4 } from "./lecteurs/precons-lot4.js";
import { corpsPreconsLot5a } from "./lecteurs/precons-lot5a.js";
import { corpsPreconsLot5b } from "./lecteurs/precons-lot5b.js";
import { corpsPreconsLot5c } from "./lecteurs/precons-lot5c.js";
import { corpsPreconsLot5d } from "./lecteurs/precons-lot5d.js";
import { corpsPreconsLot5e } from "./lecteurs/precons-lot5e.js";
import { corpsPreconsLot5f } from "./lecteurs/precons-lot5f.js";
import { corpsManquantesS1 } from "./lecteurs/manquantes-s1.js";
import { corpsManquantesS2 } from "./lecteurs/manquantes-s2.js";
import { corpsManquantesO1 } from "./lecteurs/manquantes-o1.js";
import { corpsManquantesO2 } from "./lecteurs/manquantes-o2.js";
import { lireBlocImperatif } from "./lecteurs/blocs-imperatifs.js";
import { corpsPeutPayer } from "./lecteurs/peut-payer.js";
import { corpsChapitres } from "./lecteurs/chapitres.js";
import { corpsAttaque } from "./lecteurs/attaque.js";
import { corpsLancement } from "./lecteurs/lancement.js";
import { corpsMort } from "./lecteurs/morts.js";
import { corpsRare } from "./lecteurs/evenements-rares.js";
import { corpsArrivee } from "./lecteurs/arrivee.js";
import { corpsCombat } from "./lecteurs/blessures-de-combat.js";
import { corpsDeCetteFacon } from "./lecteurs/de-cette-facon.js";
import { corpsDefausse } from "./lecteurs/defausse.js";
import { corpsEntretien } from "./lecteurs/entretien.js";
import { corpsEquipement } from "./lecteurs/equipement.js";
import { corpsDessus } from "./lecteurs/dessus.js";
import { quantityOf } from "./effects-variable.js";
import { type Amount } from "./effects-types-quantites.js";
import type { ResolutionCost } from "./effects-types-cibles.js";
import { type Unless } from "./effects-types-condition.js";
import { knownKeyword, parsePermanentFilterText, parseSpellEffects, type Effect, type PermanentFilter, type SpellEffects } from "./effects.js";
import { keywordList, NUMBER_WORDS } from "./text.js";
import { resolutionCostOf } from "./activated.js";
import { reecrireOuXEst } from "./lecteurs/ou-x-est.js";
import { RE_COUT_PUIS_COPIE, RE_ENGAGER_OU_RENDRE } from "./lecteurs/outils.js";
import { porteSonMay as porteLeSien, RE_EXIL_DE_MAIN } from "./lecteurs/permission-exil.js";
import { splitSentencesOutsideQuotes } from "./lecteurs/outils.js";
import { type PermanentAbilities, type TriggeredAbility } from "./triggers-lancer.js";
import { parseTriggerCondition } from "./triggers-lecture-conditions.js";
import { type TriggerCondition } from "./triggers-types.js";

/** Un corps qui n'est lu que d'un bloc (`lecteurs/blocs-imperatifs.ts`) : ses choix sont portés par ses effets. */
function corpsImperatif(text: string): ReturnType<typeof lireCorps> {
  // Timothar, Baron of Bats : la carte exilée est liée au jeton, dont la capacité la rend.
  const chauveSouris = /^you may pay (\{[^}]+\}) and exile it\. If you do, (create an? [^".]+ creature token with [a-z ]+)\. It gains (".+")\.?$/i.exec(text);
  if (chauveSouris) {
    const lu = parseTriggerBody(`you may pay ${chauveSouris[1]!}. If you do, exile it. ${chauveSouris[2]!} and ${chauveSouris[3]!}`);
    return lu && lu.effects.unknown.length === 0 ? { ...lu, effects: { ...lu.effects, effects: [...lu.effects.effects, { type: "confierAuJeton" }] } } : null;
  }
  // Shadrix Silverquill : « you may choose two. Each mode must target a different player. • … » : les modes sont choisis à la mise en pile (603.3c), le refus à la résolution.
  const deux = /^you may (choose (?:two|three)\. each mode must target a different player\.\s*•.+)$/is.exec(text);
  if (deux) {
    const lu = parseTriggerBody(deux[1]!);
    return lu && lu.effects.unknown.length === 0 ? { ...lu, optional: true } : null;
  }
  const effects = lireBlocImperatif(text, "~", (t) => parseSpellEffects(t, "~"));
  return effects && effects.unknown.length === 0 ? { effects, optional: false } : null;
}

export const cache = new Map<string, PermanentAbilities>();


/** Filtre d'un coût « unless you return / sacrifice … » : « non-Lair land », « untapped Island », « Forest »… */
function unlessFilter(text: string): PermanentFilter | null {
  let t = text.trim();
  let state: "untapped" | undefined;
  if (/^untapped /i.test(t)) {
    state = "untapped";
    t = t.slice(9);
  }
  const non = /^non-?([A-Z]\w+) (.+)$/.exec(t);
  const base = parsePermanentFilterText(non ? non[2]! : t);
  if (!base) return null;
  return { ...base, ...(state ? { state } : {}), ...(non ? { notSubtype: non[1]! } : {}) };
}



export type { Unless };

/** Coût de la garde (« ward {2} », « Ward—Pay 3 life. », « Ward—Discard a card. »), payé par le contrôleur du sort ; null sinon. */
export function parseWard(part: string): Unless | null {
  const p = part.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if ((m = /^ward ((?:\{[^}]+\})+)$/i.exec(p))) return { payer: "event", mana: m[1]! };
  // Gisa, the Hellraiser : « Ward—{2}, Pay 2 life. » (deux coûts à payer ensemble).
  if ((m = /^ward\s*[—-]\s*((?:\{[^}]+\})+),\s*pay (\d+) life$/i.exec(p))) return { payer: "event", mana: m[1]!, life: parseInt(m[2]!, 10) };
  if ((m = /^ward\s*[—-]\s*pay (\d+) life$/i.exec(p))) return { payer: "event", life: parseInt(m[1]!, 10) };
  // The Unagi of Kyoshi Island, Auntie Ool, Axebane Ferox (701.67, 701.68, 701.59).
  if ((m = /^ward\s*[—-]\s*waterbend ((?:\{\d+\})+)$/i.exec(p))) return { payer: "event", mana: m[1]!, waterbend: true };
  if ((m = /^ward\s*[—-]\s*blight (\d+)$/i.exec(p))) return { payer: "event", blight: parseInt(m[1]!, 10) };
  if ((m = /^ward\s*[—-]\s*collect evidence (\d+)$/i.exec(p))) return { payer: "event", evidence: parseInt(m[1]!, 10) };
  if (/^ward\s*[—-]\s*discard a card$/i.test(p)) return { payer: "event", discard: 1 };
  if ((m = /^ward\s*[—-]\s*discard an? ([a-z]+(?:, [a-z]+)*,? or [a-z]+) card$/i.exec(p))) return { payer: "event", discard: 1, discardTypes: m[1]!.toLowerCase().split(/,? or |, /) };
  if (/^ward\s*[—-]\s*discard a card at random$/i.test(p)) return { payer: "event", discard: 1, discardRandom: true };
  // Ulamog, the Defiler : « Ward—Sacrifice two permanents. » ; Valgavoth, Terror Eater : « Ward—Sacrifice three nonland permanents. »
  if ((m = /^ward\s*[—-]\s*sacrifice (two|three|four) ((?:nonland |noncreature )?(?:permanents|creatures|artifacts|lands))$/i.exec(p))) {
    const filter = parsePermanentFilterText(`${m[2]!.replace(/s$/, "")} you control`);
    if (filter) return { payer: "event", permanent: { action: "sacrifice", filter, count: { two: 2, three: 3, four: 4 }[m[1]!.toLowerCase()]! } };
  }
  // Vein Ripper : « Ward—Sacrifice a creature. » ; Sauron, the Dark Lord : « … a legendary artifact or legendary creature. »
  if ((m = /^ward\s*[—-]\s*sacrifice an? ((?:nonland |noncreature )?(?:legendary )?(?:permanent|creature|artifact|land)(?: or (?:an? )?(?:legendary )?(?:creature|artifact|land|planeswalker))?)(?: with mana value (\d+) or greater)?$/i.exec(p))) {
    const filter = parsePermanentFilterText(`${m[1]!} you control`);
    if (filter) return { payer: "event", permanent: { action: "sacrifice", filter: m[2] ? { ...filter, minManaValue: parseInt(m[2], 10) } : filter, count: 1 } };
  }
  // Ygra : « Ward—Sacrifice a Food. » (un sous-type).
  if ((m = /^[Ww]ard\s*[—-]\s*[Ss]acrifice an? (Food|Treasure|Clue|Blood)$/.exec(p))) {
    const filter = parsePermanentFilterText(`${m[1]!} you control`);
    if (filter) return { payer: "event", permanent: { action: "sacrifice", filter, count: 1 } };
  }
  return null;
}


/** Lit le corps d'une capacité déclenchée : ses effets, et si elle est facultative. */
export function parseTriggerBody(text: string): ReturnType<typeof lireCorps> {
  // Corrupted Roots, Decomposition, Poisonbelly Ogre : « its controller loses 2 life » = le joueur de l'événement (comme « that creature's controller »).
  // Seulement si la lecture directe échoue (Selvala, Gix, Edric lisent déjà « its controller may draw »).
  const avant = corpsPreconsLot3(text, true);
  if (avant) return { effects: avant, optional: false };
  let lu = lireCorps(text);
  if ((!lu || lu.effects.unknown.length > 0) && /^its controller /i.test(text)) {
    const relu = lireCorps(text.replace(/^its controller /i, "That player "));
    if (relu && relu.effects.unknown.length === 0) { text = text.replace(/^its controller /i, "That player "); lu = relu; }
  }
  // Najeela, Hollowsage, Jace's Erasure : « you may have its controller create … », « you may have target player discard a card » : accepter, et ce joueur le fait.
  const faire = !lu || lu.effects.unknown.length > 0 ? /^you may have (its controller|that player|target player|target opponent|target creature(?: you control)?) (create|discard|mill|draw|lose|sacrifice|block) ([^.]+)(?:\. If you do, (copy that (?:spell|ability)\b.+))?\.?$/i.exec(text) : null;
  if (faire) {
    // Alania : « … you may have target opponent draw a card. If you do, copy that spell. … ».
    const verbe = `${faire[1]!.replace(/^its controller$/i, "that player")} ${faire[2]!}s ${faire[3]!}.${faire[4] ? ` ${faire[4].charAt(0).toUpperCase()}${faire[4].slice(1).replace(/\.$/, "")}.` : ""}`;
    const relu = lireCorps(verbe.charAt(0).toUpperCase() + verbe.slice(1));
    if (relu && !relu.optional && relu.effects.unknown.length === 0 && relu.effects.effects.length > 0) return { ...relu, optional: true };
  }
  // Ivory Gargoyle, Molten Firebird : « return it … at the beginning of the next end step and you skip your next draw step » (614.10) : l'un, puis l'autre.
  const saut = !lu || lu.effects.unknown.length > 0 ? /^((?!.*\b(?:may|unless)\b).+?),? and (you skip your next [a-z ]+)\.?$/i.exec(text) : null;
  if (saut) {
    const a = lireCorps(saut[1]!);
    const b = parseSpellEffects(`${saut[2]!}.`, "~");
    if (a && a.effects.unknown.length === 0 && a.effects.effects.length > 0 && !a.effects.modes && b.unknown.length === 0) return { ...a, effects: { ...a.effects, effects: [...a.effects.effects, ...b.effects] } };
  }
  // Brique « dessus de la bibliothèque » (lecteurs/dessus.ts) : le corps relu entier si rien d'autre ne le lit, ou si le « you may » de tête
  // appartient à la brique (« you may look at the top card … If you do / don't, … »).
  // Aziza, Verazol, Verrak : « you may <coût>. If you do, copy that spell. … » : coût payé et suite pendant la résolution (608.2d).
  if ((!lu || lu.effects.unknown.length > 0) && RE_COUT_PUIS_COPIE.test(text)) {
    const relu = parseSpellEffects(text.charAt(0).toUpperCase() + text.slice(1), "~");
    if (relu.unknown.length === 0 && relu.effects[0]?.type === "mayPayCost") return { effects: relu, optional: false };
  }
  // Marqueurs (lecteurs/retrait-marqueurs.ts) : « you may remove a counter from it. If you do / When you do, … », « you may remove up to three … » : choix et suite
  // pendant la résolution (608.2d) ; chaque « may » du texte est porté par un effet, la capacité n'est pas facultative.
  if ((!lu || lu.effects.unknown.length > 0) && /\bremove [^."]*\bcounters?\b|\bcounters? on\b/i.test(text)) {
    const relu = parseSpellEffects(text.charAt(0).toUpperCase() + text.slice(1), "~");
    const portes = relu.effects.filter((e) => e.type === "mayPayCost" || (e.type === "retirerMarqueurs" && e.jusqua) || (e.type === "reflexive" && e.optional)).length;
    const mays = (text.replace(/"[^"]*"/g, "").match(/\bmay\b/gi) ?? []).length;
    if (relu.unknown.length === 0 && relu.effects.length > 0 && mays <= portes) return { effects: relu, optional: false };
  }
  // Brique « … unless … » (lecteurs/a-moins-que.ts) : coût proposé pendant la résolution, ou condition niée.
  if ((!lu || lu.effects.unknown.length > 0) && /\bunless\b/i.test(text)) {
    const relu = parseSpellEffects(text.charAt(0).toUpperCase() + text.slice(1), "~");
    if (relu.unknown.length === 0 && relu.effects.length > 0) return { effects: relu, optional: false };
  }
  // « …, where X is Q » (lecteurs/ou-x-est.ts) : le corps réécrit, gardé seulement s'il est lu entier.
  if (!lu || lu.effects.unknown.length > 0) {
    const reecrit = reecrireOuXEst(text);
    const relu = reecrit === null ? null : parseTriggerBody(reecrit);
    if (relu && relu.effects.unknown.length === 0) return relu;
  }
  const brique = !!lu && lu.optional && lu.effects.effects.some((e) => e.type === "topLook" || e.type === "topSearch");
  // Relentless Dead : « {X}. If you do, return target … card with mana value X » : la cible, choisie avant le paiement, fixe X.
  const cibleFixeX = !!lu && lu.payMana === "{X}" && lu.effects.effects.every((e) => e.type !== "reflexive") && lu.effects.targets.some((t) => t.graveyard?.threshold?.amount === "X") ? corpsPeutPayer(text) : null;
  if (cibleFixeX) return { effects: cibleFixeX, optional: false };
  if (lu && lu.effects.unknown.length === 0 && !brique) return lu;
  // Lot 1 des préconstruits (lecteurs/precons-bibliotheque.ts) : le « may » est porté par les effets.
  const precons = corpsPreconsBibliotheque(text);
  if (precons) return { effects: precons, optional: false };
  const lot2 = corpsPreconsLot2(text);
  if (lot2) return { effects: lot2, optional: false };
  const lot3 = corpsPreconsLot3(text);
  if (lot3) return { effects: lot3, optional: false };
  const lot4 = corpsPreconsLot4(text);
  if (lot4) return { effects: lot4, optional: false };
  const lot5a = corpsPreconsLot5a(text);
  if (lot5a) return { effects: lot5a, optional: false };
  const lot5b = corpsPreconsLot5b(text);
  if (lot5b) return { effects: lot5b, optional: false };
  const lot5c = corpsPreconsLot5c(text);
  if (lot5c) return { effects: lot5c, optional: false };
  const lot5d = corpsPreconsLot5d(text);
  if (lot5d) return { effects: lot5d, optional: false };
  const lot5e = corpsPreconsLot5e(text);
  if (lot5e) return { effects: lot5e, optional: false };
  const lot5f = corpsPreconsLot5f(text);
  if (lot5f) return { effects: lot5f, optional: false };
  const s1 = corpsManquantesS1(text);
  if (s1) return { effects: s1, optional: false };
  const s2 = corpsManquantesS2(text);
  if (s2) return { effects: s2, optional: false };
  const o1 = corpsManquantesO1(text);
  if (o1) return { effects: o1, optional: false };
  const o2 = corpsManquantesO2(text);
  if (o2) return o2;
  // Paiement proposé pendant la résolution que rien d'autre ne lit (lecteurs/peut-payer.ts).
  const paye = /\bmay pay\b/i.test(text) ? corpsPeutPayer(text) : null;
  if (paye) return { effects: paye, optional: false };
  const relu = corpsDessus(text);
  if (relu) return { effects: relu, optional: false };
  const equipement = corpsEquipement(text, parseTriggerBody);
  if (equipement) return equipement;
  // Chapitres de Sagas et tournures voisines (lecteurs/chapitres.ts) : texte réécrit, ou choix portés par les effets.
  const chapitre = corpsChapitres(text, parseTriggerBody);
  if (chapitre) return chapitre;
  // Défausse (lecteurs/defausse.ts) : chaque « may » du texte est porté par un effet.
  const defausse = corpsDefausse(text);
  if (defausse) return { effects: defausse, optional: false };
  if (lu && lu.effects.unknown.length === 0) return lu;
  // Début d'entretien (lecteurs/entretien.ts) : corps réécrit, ou ce que fait « that player ».
  return corpsEntretien(text, parseTriggerBody) ?? corpsAttaque(text, parseTriggerBody) ?? corpsCombat(text, parseTriggerBody) ?? corpsLancement(text, parseTriggerBody) ?? corpsDeCetteFacon(text, parseTriggerBody) ?? corpsArrivee(text, parseTriggerBody) ?? corpsMort(text, parseTriggerBody) ?? corpsRare(text, parseTriggerBody) ?? corpsImperatif(text) ?? lu;
}

function lireCorps(text: string): { effects: SpellEffects; optional: boolean; payMana?: string; payMax?: Amount; payLife?: number; unless?: Unless } | null {
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const bare = text.replace(/\.$/, "");
  // Kederekt Parasite : « if you control a red permanent, you may have ~ deal 1 damage to that player » : la condition est revérifiée à la résolution (603.4), portée par chaque effet ; le choix reste facultatif.
  // Emeria, the Sky Ruin : « if you control seven or more Plains, you may return … » ; Oversold Cemetery : « if you have four or more creature cards in your graveyard, you may … ».
  const ifMay = /^if ((?:you control|you have|there are) [^,]+?), (you may .+)$/i.exec(text);
  if (ifMay) {
    const inner = parseTriggerBody(ifMay[2]!);
    const probe = parseSpellEffects(`If ${ifMay[1]!}, draw a card.`, "~");
    const e0 = probe.effects.length === 1 && probe.unknown.length === 0 ? probe.effects[0]! : undefined;
    const cond = e0?.ifControls ? { ifControls: e0.ifControls } : e0?.ifGraveyard ? { ifGraveyard: e0.ifGraveyard } : null;
    if (inner && cond && inner.effects.effects.every((e) => !e.ifControls && !e.ifGraveyard)) {
      for (const e of inner.effects.effects) Object.assign(e, cond);
      return inner;
    }
  }
  // Smirking Spelljacker : « you may cast the exiled card without paying its mana cost » : le choix est celui de `castExiledWithFree` (min 0), pas un effet facultatif.
  if (/^you may cast the exiled card without paying its mana cost\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // Brique `castFree` : « you may cast a spell … without paying its mana cost » : le « may » est le choix de l'effet (« Aucun » / refuser le lancer) ;
  // la capacité n'est pas facultative, sa suite « If you don't, … » a lieu quand rien n'est lancé (Baral and Kari Zev).
  if (/^you may cast /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "castFree") return { effects: parsed, optional: false };
  }
  // You Live Only Because I Will It : le joueur peut garder les totaux tels quels, choix fait à la résolution par `redistributeLife`.
  // Enslaved Horror : « each other player may return a creature card from their graveyard to the battlefield » : le choix est celui de chaque joueur (`graveyardPick`, `upTo`), pas du contrôleur.
  if (/^each (?:other player|opponent|player) may (?:return|put) .+ from their graveyard\b/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // Magnetic Mountain : « that player may choose any number of tapped … creatures they control and pay {N} for each … » : le choix et le paiement sont ceux du joueur de l'entretien (`untapPaying`), pas un effet facultatif.
  if (/^that player may choose any number of tapped .+ and pay (?:\{[^}]+\})+ for each creature chosen this way\. If the player does, untap those creatures\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  if (/^you may redistribute any number of life totals\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // Springheart Nantuko : « you may pay {1}{G} if ~ is attached to … . If you do, … » : paiement pendant la résolution (`mayPayMana`), avec une suite si l'on ne paie pas.
  if (/^you may pay (?:\{(?:\d+|[WUBRGC])\})+ if (?:~|this (?:permanent|creature|enchantment|aura)) is attached to /i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // Gwenom, Remorseless : « until end of turn, you may look at the top card of your library any time and you may play cards from the top of your library. If you cast a spell this way, pay … » : une permission, pas un effet facultatif.
  if (/^until end of turn, you may look at the top card of your library any time and you may play cards from the top of your library\b/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // Forgotten Cellar : « you may cast spells from your graveyard this turn, and … » : une permission pour le tour (608.2d ne s'applique pas), pas un effet facultatif.
  if (/^you may (?:play lands and )?cast spells from your graveyard this turn\b/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // 603.12 : « [You may] sacrifice X. When you do, … » : la capacité réflexe n'existe que si le sacrifice a eu lieu (Ace, Grist, Heart-Piercer Manticore, terrains à cycle).
  // Aspiring Champion : « sacrifice it. If you do, … » vaut « sacrifice it. When you do, … » (le sacrifice de soi-même est un coût, 603.12 ; seulement pour la source).
  // Braids, Arisen Nightmare : « you may sacrifice an artifact, creature, … If you do, each opponent may sacrifice a permanent of their choice that shares a card type with it. … » : capacité réflexe (603.12).
  const bareSacLie = bare.replace(/^(you may sacrifice an? [^.]+)\. If you do, (each opponent may sacrifice a permanent of their choice that shares a card type with it\.)/i, "$1. When you do, $2");
  const bareSac = bareSacLie.replace(/^((?:you may )?sacrifice (?:~|it|this (?:land|creature|artifact|permanent|enchantment)))\. If you do, /i, "$1. When you do, ");
  const sacReflexive = /^(you may )?sacrifice (~|it|this (?:land|creature|artifact|permanent|enchantment)|another (.+?)|an? (.+?))\. When you do, (.+)$/i.exec(bareSac);
  if (sacReflexive) {
    const self = /^(~|it|this )/i.test(sacReflexive[2]!);
    const filterText = (sacReflexive[3] ?? sacReflexive[4])?.trim();
    const filter = self ? null : filterText ? parsePermanentFilterText(filterText) : null;
    if (self || filter) {
      const body = parseSpellEffects(cap(sacReflexive[5]!.replace(/\bthat creature's (power|toughness)\b/gi, "the sacrificed creature's $1")), "~");
      return {
        effects: {
          targets: [],
          effects: [
            self ? { type: "sacrificeSelf" } : { type: "sacrifice", filter: filter!, another: !!sacReflexive[3] },
            { type: "reflexive", afterCost: true, effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] } },
          ],
          unknown: body.unknown,
        },
        optional: !!sacReflexive[1],
      };
    }
  }
  // Overseer of Vault 76 : « you may remove three quest counters from among permanents you control. When you do, … » (603.12 : réflexe seulement s'ils ont été retirés).
  const removeAmong = /^you may remove (two|three|four|five|\d+) ([a-z]+) counters from among permanents you control\. When you do, (.+)$/i.exec(bare);
  if (removeAmong) {
    const body = parseSpellEffects(cap(removeAmong[3]!), "~");
    const count = NUMBER_WORDS[removeAmong[1]!.toLowerCase()] ?? parseInt(removeAmong[1]!, 10);
    return { effects: { targets: [], effects: [{ type: "removeCountersAmong", kind: removeAmong[2]!.toLowerCase(), count, optional: true }, { type: "reflexive", afterCost: true, effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] } }], unknown: body.unknown }, optional: false };
  }
  // Craig Boone : « put two quest counters on ~. When you do, … » : les marqueurs sont toujours posés, puis la capacité réflexe (603.12) choisit ses cibles.
  const counterReflexive = /^(put (?:a|an|one|two|three|four|\d+) [^.]+? counters? on ~)\. When you do, (.+)$/i.exec(bare);
  if (counterReflexive) {
    const first = parseSpellEffects(cap(counterReflexive[1]!), "~");
    const body = parseSpellEffects(cap(counterReflexive[2]!.replace(/\bon it\b/gi, "on ~")), "~");
    if (first.unknown.length === 0 && first.targets.length === 0) {
      return { effects: { targets: [], effects: [...first.effects, { type: "reflexive", effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] } }], unknown: body.unknown }, optional: false };
    }
  }
  // « you may discard a card. When you do, … » (Armix) : défausse, puis capacité réflexe.
  const discardReflexive = /^you may discard (?:a|one) card\. When you do, (.+)$/i.exec(bare);
  if (discardReflexive) {
    const body = parseSpellEffects(cap(discardReflexive[1]!), "~");
    return {
      effects: {
        targets: [],
        effects: [{ type: "discardChoose", count: 1 }, { type: "reflexive", afterCost: true, effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] } }],
        unknown: body.unknown,
      },
      optional: true,
    };
  }
  // 603.12 / 608.2c : « you may tap two untapped creatures you control. When you do, … » (Kitt Kanto), « you may exile a creature card from your graveyard. When you do, … »
  // (Kishla Trawlers) : le coût est payé pendant la résolution (`mayPayCost`), puis la capacité réflexe choisit ses cibles.
  {
    const mc = /^you may ([^.]+)\. When you do, /i.exec(bare);
    const cost = mc ? resolutionCostOf(mc[1]!) : null;
    if (cost && !cost.energy) {
      const parsed = parseSpellEffects(cap(bare), "~");
      if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "mayPayCost") return { effects: parsed, optional: false };
    }
  }
  // Chaos Spewer : « you may pay {2}. If you don't, blight 2. » = « blight 2 unless you pay {2} » (brique `Unless`).
  const sinon = /^you may pay ((?:\{[^}]+\})+)\. If you don't, ([^.]+)$/i.exec(bare);
  if (sinon) {
    const lu = parseTriggerBody(`${sinon[2]!} unless you pay ${sinon[1]!}`);
    if (lu?.unless && lu.effects.unknown.length === 0) return lu;
  }
  // « you may blight 1. If you do, create a Treasure token. », « you may collect evidence 4. » : choix, paiement et suite pendant la résolution (608.2d), pas une capacité facultative.
  if (/^you may (?:blight \d+|collect evidence \d+|behold an? [A-Z][a-z]+)\b/i.test(bare)) {
    const parsed = parseSpellEffects(cap(bare), "~");
    if (parsed.effects[0]?.type === "mayPayCost") return { effects: parsed, optional: false };
  }
  // Sanctuary Warden : « you may remove a counter from a creature or planeswalker you control. If you do, … » : marqueur retiré à la résolution (608.2d).
  if (/^you may remove a counter from an? [^.]+? you control\. If you do, /i.test(bare)) {
    const lu = parseSpellEffects(cap(bare), "~");
    if (lu.unknown.length === 0 && lu.effects[0]?.type === "mayPayCost") return { effects: lu, optional: false };
  }
  // Gravelgill Scoundrel, Biblioplex Kraken, Raff : « you may tap another untapped creature you control. If you do, … » (même principe).
  if (RE_ENGAGER_OU_RENDRE.test(bare)) {
    const lu = parseSpellEffects(cap(bare), "~");
    // Renvoyer en main : `bounceOwnChoose` facultatif (Temur Sabertooth), le choix de la créature vaut acceptation.
    if (lu.unknown.length === 0 && (lu.effects[0]?.type === "mayPayCost" || (lu.effects[0]?.type === "bounceOwnChoose" && lu.effects[0].optional))) return { effects: lu, optional: false };
  }
  // Ogre Marauder : « … unless defending player sacrifices a creature of their choice » ; Shrouded Serpent : « defending player may pay {4}. If that player doesn't, … ».
  const defenseur = /^([^.]+) unless defending player (?:pays ((?:\{[^}]+\})+)|sacrifices an? ([a-z]+) of their choice)$/i.exec(bare.replace(/^defending player may pay ((?:\{[^}]+\})+)\. If that player doesn't, ([^.]+)$/i, "$2 unless defending player pays $1"));
  if (defenseur && !/\bmay\b/i.test(defenseur[1]!)) {
    const filter = defenseur[3] ? unlessFilter(defenseur[3]) : undefined;
    const eff = parseSpellEffects(cap(defenseur[1]!), "~");
    if (eff.unknown.length === 0 && (!defenseur[3] || filter)) return { effects: eff, optional: false, unless: { payer: "defending", ...(filter ? { permanent: { action: "sacrifice" as const, filter } } : { mana: defenseur[2]! }) } };
  }
  // Industrial Advancement : « you may sacrifice a creature. If you do, look at the top X cards …, where X is that creature's mana value. You may put … »
  // (608.2d : le sacrifice, puis la carte gardée, sont choisis pendant la résolution).
  if (/^you may sacrifice [^.]+\. If you do, look at the top X cards\b/i.test(bare)) {
    const lu = parseSpellEffects(cap(bare), "~");
    if (lu.unknown.length === 0 && lu.effects[0]?.type === "mayPayCost") return { effects: lu, optional: false };
  }
  // Madame Null, Power Broker : « you may pay life equal to its power. If you do, … » (même principe).
  if (/^you may pay life equal to [^.]+\. If you do, /i.test(bare)) {
    const lu = parseSpellEffects(cap(bare), "~");
    if (lu.unknown.length === 0 && lu.effects[0]?.type === "mayPayCost") return { effects: lu, optional: false };
  }
  // God-Pharaoh's Gift : « you may exile a creature card from your graveyard. If you do, create a token that's a copy of that card, … » (même principe).
  if (/^you may exile an? [^.]+ card from your graveyard\. If you do, create [^."]*\btokens? that(?:'s| are) (?:a )?cop(?:y|ies) of\b/i.test(bare)) {
    const lu = parseSpellEffects(cap(bare), "~");
    if (lu.unknown.length === 0 && lu.effects[0]?.type === "mayPayCost") return { effects: lu, optional: false };
  }
  // Masked Vandal, Aegis Sculptor, Skywarp Skaab, Forgotten Harvest : « you may exile (two) creature card(s) from your graveyard. If you do, … » (la suite ne reprend pas les cartes exilées).
  {
    const mg = /^you may exile (?:an?|one|two|three|four|five|six|seven|eight|\d+) [^.]*?cards? from your graveyard\. If you do, ([^]*)$/i.exec(bare);
    if (mg && !/\b(?:that card|those cards|the exiled cards?|them|it|its)\b/i.test(mg[1]!)) {
      const lu = parseSpellEffects(cap(bare), "~");
      if (lu.unknown.length === 0 && lu.effects[0]?.type === "mayPayCost") return { effects: lu, optional: false };
    }
  }
  // Rhystic Study : « you may draw a card unless that player pays {1} ».
  const unlessCtrl = /^(.+) unless that creature's controller pays ((?:\{[^}]+\})+)$/i.exec(bare);
  if (unlessCtrl && !/\bmay\b/i.test(unlessCtrl[1]!)) return { effects: parseSpellEffects(cap(unlessCtrl[1]!), "~"), optional: false, unless: { payer: "eventController", mana: unlessCtrl[2]! } };
  // Frost Titan, Diffusion Sliver, Unsettled Mariner : « counter that spell or ability unless its controller pays {2} » (comme la garde : paie le joueur de l'événement).
  // Parnesse : « … unless that player pays 4 life ».
  const unlessCounter2 = /^counter that spell or ability unless (?:its controller|that player) pays (?:((?:\{[^}]+\})+)|(\d+) life)$/i.exec(bare);
  if (unlessCounter2) return { effects: { targets: [], effects: [{ type: "counterTriggering" }], unknown: [] }, optional: false, unless: { payer: "event", ...(unlessCounter2[2] ? { life: parseInt(unlessCounter2[2], 10) } : { mana: unlessCounter2[1]! }) } };
  const unlessMay = /^you may (.+) unless that player pays ((?:\{[^}]+\})+)$/i.exec(bare);
  if (unlessMay) return { effects: parseSpellEffects(cap(unlessMay[1]!), "~"), optional: true, unless: { payer: "event", mana: unlessMay[2]! } };
  // Bloodchief Ascension : « you may have that player lose 2 life. If you do, you gain 2 life. » (accepter = lui faire perdre la vie).
  const haveLose = /^you may have (that player|target player|target opponent) lose (\d+) life\. If you do, you gain (\d+) life$/i.exec(bare);
  if (haveLose) return { effects: parseSpellEffects(`That player loses ${haveLose[2]!} life. You gain ${haveLose[3]!} life.`, "~"), optional: true };
  // Innocuous Researcher : « you may untap all lands you control. If you do, … » : accepter, c'est les dégager (même s'il n'y en a aucun).
  const degage = /^you may (untap all [^.]+ you control)\. If you do, ([^.]+)$/i.exec(bare);
  if (degage && !/\bmay\b/i.test(degage[2]!)) return { effects: parseSpellEffects(`${cap(degage[1]!)}. ${cap(degage[2]!)}.`, "~"), optional: true };
  // Champions of Minas Tirith : « that opponent may pay {X}, where X is the number of cards in their hand. If they don't, … ».
  const titheHand = /^that (?:player|opponent) may pay \{X\}, where X is the number of cards in their hand\. If (?:the player|they) (?:doesn't|don't), (.+)$/i.exec(bare);
  if (titheHand) return { effects: parseSpellEffects(cap(titheHand[1]!), "~"), optional: false, unless: { payer: "event", mana: "{X}", xHand: true } };
  // Smothering Tithe : « that player may pay {2}. If the player doesn't, you create a Treasure token. »
  const tithe = /^that player may pay ((?:\{[^}]+\})+)\. If (?:the player|they) (?:doesn't|don't), (.+)$/i.exec(bare);
  if (tithe) return { effects: parseSpellEffects(cap(tithe[2]!), "~"), optional: false, unless: { payer: "event", mana: tithe[1]! } };
  // Dance of the Dead : « that player may pay {1}{B}. If the player does, untap that creature. » (l'effet suit le paiement).
  const danceOfTheDead = /^that player may pay ((?:\{[^}]+\})+)\. If (?:the player|they) (?:does|do), (.+)$/i.exec(bare);
  if (danceOfTheDead) return { effects: parseSpellEffects(cap(danceOfTheDead[2]!), "~"), optional: false, unless: { payer: "event", mana: danceOfTheDead[1]!, ifPaid: true } };
  // Fear My Authority : « abandon this scheme unless you discard a card or pay 3 life » (au choix du payeur).
  const discardOrLife = /^(.+) unless you discard a card or pay (\d+) life$/i.exec(bare);
  if (discardOrLife && !/\bmay\b/i.test(discardOrLife[1]!)) {
    const eff = parseSpellEffects(cap(discardOrLife[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: "you", discard: 1, orLife: parseInt(discardOrLife[2]!, 10) } };
  }
  // Solitary Confinement : « sacrifice ~ unless you discard a card ».
  const discard = /^(.+) unless you discard a card$/i.exec(bare);
  if (discard) return { effects: parseSpellEffects(cap(discard[1]!), "~"), optional: false, unless: { payer: "you", discard: 1 } };
  // « sacrifice it unless you discard a card at random », « … unless you discard a land card / a creature card ».
  const discardMore = /^(.+) unless you discard (?:a card (at random)|an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker) card)$/i.exec(bare);
  if (discardMore && !/\bmay\b/i.test(discardMore[1]!)) {
    return {
      effects: parseSpellEffects(cap(discardMore[1]!.replace(/^(sacrifice|exile) it$/i, "$1 ~")), "~"),
      optional: false,
      unless: { payer: "you", discard: 1, ...(discardMore[2] ? { discardRandom: true } : { discardType: discardMore[3]!.toLowerCase() }) },
    };
  }
  // Darigaaz's Caldera, Rogue Elephant : « sacrifice it unless you return a non-Lair land you control to its owner's hand / sacrifice a Forest ».
  const unlessPerm = /^(.+?) unless you (return|sacrifice|exile) (another |an? |two |three |four )(.+?)(?: you control)?(?: to its owner's hand)?$/i.exec(bare);
  if (unlessPerm && !/\bmay\b/i.test(unlessPerm[1]!)) {
    const filter = unlessFilter(unlessPerm[4]!) ?? (/s$/.test(unlessPerm[4]!) ? unlessFilter(unlessPerm[4]!.replace(/s$/, "")) : null);
    const eff = filter && parseSpellEffects(cap(unlessPerm[1]!), "~");
    if (filter && eff && eff.unknown.length === 0) {
      return {
        effects: eff,
        optional: false,
        unless: { payer: "you", permanent: { action: unlessPerm[2]!.toLowerCase() as "return" | "sacrifice" | "exile", filter, ...(/^another/i.test(unlessPerm[3]!) ? { another: true } : {}), ...((NUMBER_WORDS[unlessPerm[3]!.trim().toLowerCase()] ?? 1) > 1 ? { count: NUMBER_WORDS[unlessPerm[3]!.trim().toLowerCase()]! } : {}) } },
      };
    }
  }
  // Barrow Ghoul, Rotting Giant : « sacrifice it unless you exile the top creature card of your graveyard / a card from your graveyard ».
  const unlessGy = /^(.+?) unless you exile (?:the top (creature|land|artifact|enchantment|instant|sorcery) card of your graveyard|a card from your graveyard)$/i.exec(bare);
  if (unlessGy && !/\bmay\b/i.test(unlessGy[1]!)) {
    const eff = parseSpellEffects(cap(unlessGy[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: "you", exileGraveyard: unlessGy[2] ? { type: unlessGy[2].toLowerCase(), top: true } : {} } };
  }
  // Junk Golem : « sacrifice it unless you remove a +1/+1 counter from it ».
  const unlessCounter = /^(.+?) unless you remove an? (\+1\/\+1|-1\/-1|\w+) counter from (?:it|~)$/i.exec(bare);
  if (unlessCounter && !/\bmay\b/i.test(unlessCounter[1]!)) {
    const eff = parseSpellEffects(cap(unlessCounter[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: "you", removeCounter: unlessCounter[2]!.toLowerCase() } };
  }
  // Sangrophage, Carnophage : « tap this creature unless you pay 2 life » (la vie se paie comme le mana, à la réponse).
  const unlessLife = /\.\s/.test(bare) ? null : /^(.+) unless (you|that (?:player|opponent)) pays? (\d+) life$/i.exec(bare);
  if (unlessLife) {
    const eff = parseSpellEffects(cap(unlessLife[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: /^you$/i.test(unlessLife[2]!) ? "you" : "event", life: parseInt(unlessLife[3]!, 10) } };
  }
  // Draco : « sacrifice this creature unless you pay {10}. This cost is reduced by {2} for each basic land type among lands you control. » (domaine).
  const unlessDomain = /^(.+?) unless you pay ((?:\{[^}]+\})+)\. This cost is reduced by \{(\d+)\} for each basic land type among lands you control$/i.exec(bare);
  if (unlessDomain) {
    const eff = parseSpellEffects(cap(unlessDomain[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: "you", mana: unlessDomain[2]!, domainReduction: parseInt(unlessDomain[3]!, 10) } };
  }
  // Une seule phrase : « … unless you pay {1} » (pas la dernière phrase d'un texte plus long, comme Ashling).
  const unlessPay = /\.\s/.test(bare) ? null : /^(.+) unless (?:you pay|that (?:player|opponent) pays|they pay) ((?:\{[^}]+\})+)(, where X is ~'s power)?$/i.exec(bare);
  // « each opponent … unless they pay » (Rishadan Cutpurse) : plusieurs payeurs, non géré ; « that player … unless they pay » : le joueur de l'événement.
  if (unlessPay && /unless they pay/i.test(bare) && !/\bthat player\b/i.test(unlessPay[1]!)) return null;
  if (unlessPay && (!unlessPay[3] || unlessPay[2] === "{X}")) {
    return {
      effects: parseSpellEffects(cap(unlessPay[1]!), "~"),
      optional: false,
      unless: { payer: /that (?:player|opponent)|they pay/i.test(text) ? "event" : "you", mana: unlessPay[2]!, ...(unlessPay[3] ? { xPower: true } : {}) },
    };
  }
  // « You may pay 2 life. If you do, … », « its controller may pay 1 life. If they do, they draw a card. »
  // Myrkul : « you may exile it. If you do, create a token that's a copy of that card, … » : seulement si la carte part bien en exil (un commandant mis dans la zone de commandement, non).
  if (/^you may exile it\. If you do, create [^"]*\btokens? that(?:'s| are) (?:a )?cop(?:y|ies) of\b/i.test(text)) {
    const parsed = parseSpellEffects(cap(text.replace(/^you may /i, "")), "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Kinzu : « you may pay 2 life and exile it. If you do, … » : payer, puis exiler, puis la suite (qui dépend de l'exil).
  text = text.replace(/^you may pay (\d+) life and exile it\. If you do, /i, "you may pay $1 life. If you do, exile it. If you do, ");
  const life = /^(?:you|its controller) may pay (\d+) life\. If (?:you|they) do, (?:they )?(.+)$/i.exec(text);
  if (life) return { effects: parseSpellEffects(cap(life[2]!), "~"), optional: true, payLife: parseInt(life[1]!, 10) };
  // Miara : « you may pay {1} and 1 life. If you do, draw a card. »
  const payBoth = /^you may pay ((?:\{[^}]+\})+) and (\d+) life\. If you do, (.+)$/i.exec(text);
  if (payBoth) return { effects: parseSpellEffects(cap(payBoth[3]!), "~"), optional: true, payMana: payBoth[1]!, payLife: parseInt(payBoth[2]!, 10) };
  // Feather, Radiant Arbiter : « you may choose any number of other creatures that spell could target and pay {2} for each of those creatures. If you do,
  // for each of those creatures, copy that spell. The copy targets that creature. » : on paie {X}{X} (X créatures), puis on choisit les X créatures.
  if (/^you may choose any number of other creatures that spell could target and pay \{2\} for each of those creatures\. If you do, for each of those creatures, copy that spell\. The copy targets that creature\.?$/i.test(text)) {
    return { effects: { targets: [], effects: [{ type: "copyEventSpellPerCreature" }], unknown: [] }, optional: true, payMana: "{X}{X}" };
  }
  // Numa : « you may pay {X}{X}. When you do, distribute X +1/+1 counters among any number of target Elves. »
  const distribute = /^you may pay ((?:\{X\})+)\. When you do, distribute X (\+1\/\+1|-1\/-1|\w+) counters among any number of target (.+)$/i.exec(text);
  if (distribute) {
    const filter = parsePermanentFilterText(distribute[3]!.replace(/\.$/, ""));
    if (filter) {
      return { effects: { targets: [], effects: [{ type: "distributeCounters", filter, kind: distribute[2]!.toLowerCase() }], unknown: [] }, optional: true, payMana: distribute[1]! };
    }
  }
  // Shanna, Mortarion : « you may pay {X}. If you do, draw X cards. X can't be greater than the amount of life you gained this turn. »
  const capped = /^(you may pay \{X\}\. If you do, .+)\. X can't be greater than (.+?)\.?$/i.exec(text);
  const payMax = capped ? quantityOf(capped[2]!, -1) : null;
  if (capped && payMax !== null) {
    const inner = parseTriggerBody(`${capped[1]!}.`);
    if (inner?.payMana) return { ...inner, payMax };
  }
  // Well of Lost Dreams : X au plus égal à la quantité de l'événement.
  const payX = /^you may pay \{X\}, where X is less than or equal to the amount of life you (?:gained|lost)\. If you do, (.+)$/i.exec(text);
  if (payX) return { effects: parseSpellEffects(cap(payX[1]!), "~"), optional: true, payMana: "{X}", payMax: "event" };
  // L'énergie se paie à la résolution (effet `payEnergy` de `parseSpellEffects`), pas comme du mana.
  const pay = /^you may pay (?:\{E\})+\./i.test(text) ? null : /^you may pay ((?:\{[^}]+\})+)\. If you do, (.+)$/i.exec(text);
  // Invisible Woman, The Thing : « you may pay {R}{G}{W}{U}. When you do, … » : capacité réflexe (603.12), cibles choisies après le paiement.
  const payReflexive = /^you may pay (?:\{E\})+\./i.test(text) ? null : /^you may pay ((?:\{[^}]+\})+)\. When you do, (.+)$/i.exec(text);
  if (payReflexive) {
    const body = parseSpellEffects(cap(payReflexive[2]!), "~");
    return {
      effects: { targets: [], effects: [{ type: "reflexive", effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] } }], unknown: body.unknown },
      optional: true,
      payMana: payReflexive[1]!,
    };
  }
  if (pay) return { effects: parseSpellEffects(cap(pay[2]!), "~"), optional: true, payMana: pay[1]! };
  // Fathom Fleet Captain : « if you control another nontoken Pirate, you may pay {2}. If you do, create … » : la condition passe devant l'effet payé (revérifiée à la résolution, 603.4).
  const condPay = /^(if you control (?:an?|another) [^,]+), you may pay ((?:\{[^}]+\})+)\. If you do, (.+)$/i.exec(text);
  if (condPay) return { effects: parseSpellEffects(`${condPay[1]!}, ${condPay[3]!}`, "~"), optional: true, payMana: condPay[2]! };
  // Risen Reef, Cream of the Crop, Selvala : des « may » au milieu du texte.
  const fixed = (effect: Effect, optional = false) => ({ effects: { targets: [], effects: [effect], unknown: [] }, optional });
  if (/^look at the top card of your library\. If it's a land card, you may put it onto the battlefield tapped\. If you don't put the card onto the battlefield, put it into your hand\.?$/i.test(text)) {
    return fixed({ type: "topLandOrHand" });
  }
  // Raiders' Karve : sinon le terrain reste sur la bibliothèque.
  if (/^look at the top card of your library\. If it's a land card, you may put it onto the battlefield tapped\.?$/i.test(text)) {
    return fixed({ type: "topLandOrHand", stays: true });
  }
  // N'Yami-Class Mother Ship : une carte de permanent du dessus peut aller sur le champ de bataille (sinon en main).
  if (/^look at the top card of your library\. If it's a permanent card, you may put it onto the battlefield\. If you don't put it onto the battlefield, put it into your hand\.?$/i.test(text)) {
    return fixed({ type: "topLandOrHand", permanent: true });
  }
  if (/^you may look at the top X cards of your library, where X is that creature's power\. If you do, put one of those cards on top of your library and the rest on the bottom of your library in any order\.?$/i.test(text)) {
    return fixed({ type: "lookTopKeepOne" }, true);
  }
  // Jodah : une cascade légendaire, par rapport au sort lancé (et non à la source).
  const cascade = /^exile cards from the top of your library until you exile a (legendary )?nonland card with lesser mana value\. You may cast that card without paying its mana cost\. Put the rest on the bottom of your library in a random order\.?$/i.exec(text);
  if (cascade) return fixed({ type: "cascade", ofEvent: true, ...(cascade[1] ? { legendary: true } : {}) });
  // Etali : la carte du dessus de chaque bibliothèque, ses sorts se lancent gratuitement.
  if (/^exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs\.?$/i.test(text)) {
    return fixed({ type: "exileTopEachCastFree" });
  }
  // Sylvan Library : piocher en plus, puis pour chacune des cartes choisies parmi celles piochées ce tour, payer des PV ou la remettre dessus.
  const library = /^you may draw (\w+) additional cards?\. If you do, choose (\w+) cards? in your hand drawn this turn\. For each of those cards, pay (\d+) life or put the card on top of your library\.?$/i.exec(text);
  const drawn = library ? NUMBER_WORDS[library[1]!.toLowerCase()] : undefined;
  const count = library ? NUMBER_WORDS[library[2]!.toLowerCase()] : undefined;
  if (library && drawn && count) {
    return {
      effects: { targets: [], effects: [{ type: "chooseDrawn", count, drawFirst: drawn }, { type: "payLifeOrTop", life: parseInt(library[3]!, 10) }], unknown: [] },
      optional: true,
    };
  }
  // Descendants' Fury : sacrifier une des créatures qui ont infligé les blessures, puis révéler jusqu'à une créature de même type.
  if (/^you may sacrifice one of them\. If you do, reveal cards from the top of your library until you reveal a creature card that shares a creature type with the sacrificed creature\. Put that card onto the battlefield and the rest on the bottom of your library in a random order\.?$/i.test(text)) {
    return fixed({ type: "sacrificeOneReveal" }, true);
  }
  // Greenwarden of Murasa, Cavalier of Thorns : « you may exile it. If you do, … ».
  const exileIt = /^you may exile it\. If you do, (.+)$/i.exec(text);
  if (exileIt) {
    const rest = parseSpellEffects(cap(exileIt[1]!), "~");
    return { effects: { ...rest, effects: [{ type: "exileEventCard" }, ...rest.effects] }, optional: true };
  }
  // Fury : 4 blessures réparties ; chaque choix de cible vaut 1 blessure (la même cible peut revenir).
  const divided = /^it deals (\d+) damage divided as you choose among any number of target creatures and\/or planeswalkers\.?$/i.exec(text);
  if (divided) {
    const n = parseInt(divided[1]!, 10);
    const spec = { label: "créature ou planeswalker (1 blessure par choix)", permanent: { types: ["creature", "planeswalker"], notTypes: [] }, upTo: true };
    return {
      effects: { targets: Array.from({ length: n }, () => spec), effects: Array.from({ length: n }, (_, i) => ({ type: "damage" as const, target: i, amount: 1 })), unknown: [] },
      optional: false,
    };
  }
  // Havoc Eater : une cible facultative par adversaire (quatre au plus).
  if (/^for each opponent, goad up to one target creature that opponent controls\. Put X \+1\/\+1 counters on ~, where X is the total power of creatures goaded this way\.?$/i.test(text)) {
    const spec = { label: "créature d'un adversaire (une par adversaire)", permanent: { types: ["creature"], notTypes: [], controller: "opponent" as const }, upTo: true };
    return { effects: { targets: [spec, spec, spec, spec], effects: [{ type: "goad", targets: [0, 1, 2, 3], countersFromPower: true }], unknown: [] }, optional: false };
  }
  if (/^its controller may draw a card if its power is greater than each other creature's power\.?$/i.test(text)) return fixed({ type: "drawIfGreatestPower" });
  // Odric, Lunarch Marshal : chaque mot-clé qu'a une de vos créatures est donné à toutes.
  const share = /^creatures you control gain ([a-z ]+) until end of turn if a creature you control has \1\. The same is true for (.+?)\.?$/i.exec(text);
  if (share) {
    const keywords = [share[1]!.toLowerCase(), ...keywordList(share[2]!)];
    if (keywords.every(knownKeyword)) return fixed({ type: "shareKeywords", keywords });
  }
  // Fable of the Mirror-Breaker : « You may discard up to two cards. If you do, draw that many cards. » (le choix de défausser porte sur l'effet).
  if (/^you may discard up to \w+ cards?\. If you do, draw that many cards\.?$/i.test(text)) return { effects: parseSpellEffects(text, "~"), optional: false };
  // Smuggler's Copter : « you may draw a card. If you do, discard a card. » (filtrer : piocher puis défausser, au choix).
  if (/^you may draw a card\. If you do, discard a card\.?$/i.test(text)) return { effects: parseSpellEffects("Draw a card, then discard a card.", "~"), optional: true };
  // Uncover the Moon-Letters : « you may draw X cards, where X is …. If you do, discard two cards. » (accepter = piocher, puis défausser) ; Transcendent Archaic : « If you draw one or more cards this way » (approximation : avec X = 0, la défausse a lieu quand même).
  const mayDrawDiscard = /^you may draw (.+?)\. If you (?:do|draw one or more cards this way), discard (two|three|four|\d+) cards\.?$/i.exec(text);
  if (mayDrawDiscard && /^(?:X cards, where X is |(?:a|two|three) cards?(?: for each .+)?$)/i.test(mayDrawDiscard[1]!)) {
    const parsed = parseSpellEffects(`Draw ${mayDrawDiscard[1]!}. Discard ${mayDrawDiscard[2]!} cards.`, "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Les sanctums, Bebop : « you may draw X cards, where X is Q. If you do, discard a card / you lose X life. » (accepter = piocher, puis la suite ; X est fixé une fois, 608.2h).
  const mayDrawX = /^you may draw X cards, where X is ([^.]+)\. If you do, (?:(discard an? card)|you lose X life)\.?$/i.exec(text);
  if (mayDrawX) {
    const q = mayDrawX[1]!;
    const parsed = parseSpellEffects(mayDrawX[2] ? `Draw X cards, where X is ${q}. ${cap(mayDrawX[2])}.` : `Draw X cards, where X is ${q}. You lose X life, where X is ${q}.`, "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Tymna, Tivash : « you may pay life equal to Q. If you do, … » : payé pendant la résolution (`mayPayCost`, 608.2d).
  if (/^you may pay life equal to [^.]+\. If you do, /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "mayPayCost") return { effects: parsed, optional: false };
  }
  // Duelist's Heritage : « you may have target attacking creature gain double strike until end of turn » (accepter = l'effet a lieu).
  // Sunfrill Imitator : « you may have it become a copy of another target Dinosaur you control, except … » (accepter = la copie a lieu).
  // Gogo, Mysterious Mime : « … become a copy of another target creature you control until end of turn, except its name is ~. If you do, … »
  // (la suite n'a lieu que si la copie a eu lieu : accepter = la copie, puis la suite).
  const mayBecome = /^you may have (?:it|~|this creature) become (a copy of (?:[^."]|"[^"]*")+?)(?:\. If you do, (.+?))?\.?$/i.exec(text);
  if (mayBecome) {
    const parsed = parseSpellEffects(`~ becomes ${mayBecome[1]!}.${mayBecome[2] ? ` ${cap(mayBecome[2])}.` : ""}`, "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Riddleform, Shadow Puppeteers : « you may have ~ / it become a 3/3 Sphinx creature with flying in addition to its other types until end of turn » (accepter = l'effet a lieu).
  const mayEnPlus = /^you may have ([^".]+?) become ([^.]+ in addition to (?:its|their) other [^.]+)\.?$/i.exec(text);
  if (mayEnPlus) {
    const parsed = parseSpellEffects(cap(`${mayEnPlus[1]!} becomes ${mayEnPlus[2]!}`), "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Glint Hawk Idol, Mirkwood Meditator, Unruly Krasis : « you may have this artifact become a 2/2 … », « you may have ~'s base power and toughness become 4/2 … » (accepter = l'effet a lieu).
  const mayDevenir = /^you may have ([^".]+?) become ([^".]+)\.?$/i.exec(text);
  if (mayDevenir && !/\bcop(?:y|ies) of\b/i.test(text)) {
    const [, qui, quoi] = mayDevenir;
    const base = /^(.+?)'s base power and toughness$/i.exec(qui!) ?? /^the base power and toughness of (.+)$/i.exec(qui!);
    for (const lu of base ? [`${cap(base[1]!)} has base power and toughness ${quoi!}`] : [`${cap(qui!)} becomes ${quoi!}`]) {
      const parsed = parseSpellEffects(`${lu}.`, "~");
      if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
    }
  }
  // Attack-in-the-Box : « you may have it get +4/+0 until end of turn. If you do, sacrifice it at … » ; Hikari : « you may exile ~. If you do, return it to the battlefield … at … » (accepter = le tout a lieu).
  const puis = /^you may (?:have (it|~) (get|gain) ([^."]+)|(exile ~))\. If you do, ((?:sacrifice|return|exile) it [^."]+ next end step)\.?$/i.exec(text);
  if (puis) {
    const parsed = parseSpellEffects(`${puis[4] ? "Exile ~" : cap(`${puis[1]!} ${puis[2]!.toLowerCase()}s ${puis[3]!}`)}. ${cap(puis[5]!)}.`, "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  const mayHave = /^you may have (target [^.]+?) (gain|get) ([^.]+)\.?$/i.exec(text);
  if (mayHave) return { effects: parseSpellEffects(cap(`${mayHave[1]!} ${mayHave[2]!.toLowerCase()}s ${mayHave[3]!}`), "~"), optional: true };
  // Hordewing Skaab : « you may draw cards equal to the number of opponents dealt damage this way. If you do, discard that many cards » (accepter = piocher, puis défausser autant).
  if (/^you may draw cards equal to the number of opponents dealt damage this way\. If you do, discard that many cards\.?$/i.test(text)) {
    return { effects: { targets: [], effects: [{ type: "discardChoose", count: 0, countEvent: true, drawFirst: "event" }], unknown: [] }, optional: true };
  }
  // Gempalm Polluter : « you may have target player lose life equal to the number of Zombies on the battlefield » (accepter = l'effet a lieu).
  const mayLose = /^you may have (target player|target opponent|each opponent|that player) lose ([^.]+)\.?$/i.exec(text);
  if (mayLose) {
    const parsed = parseSpellEffects(cap(`${mayLose[1]!} loses ${mayLose[2]!}`), "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Kederekt Parasite : « you may have this creature deal 1 damage to that player » (accepter = les blessures ont lieu).
  const mayDeal = /^you may have (?:~|this creature|it) deal (\d+) damage to (that player|them)\.?$/i.exec(text);
  if (mayDeal) return { effects: parseSpellEffects(`~ deals ${mayDeal[1]!} damage to that player.`, "~"), optional: true };
  // Voltstorm Angel : « you may pay {E}{E}. When you do, choose one — • … » : paiement à la résolution, puis capacité réflexe (603.12), modes compris.
  const energyReflex = /^you may pay ((?:\{E\})+)\. When you do, (choose (?:one|two|one or more|one or both)\b.+)$/is.exec(bare);
  if (energyReflex) {
    const body = parseSpellEffects(cap(energyReflex[2]!), "~");
    if (body.unknown.length === 0 && body.modes) {
      return { effects: { targets: [], effects: [{ type: "payEnergy", amount: energyReflex[1]!.length / 3 }, { type: "reflexive", afterCost: true, effects: body }], unknown: [] }, optional: false };
    }
  }
  // Démonstration (702.144a) : « you may copy it. If you do, choose an opponent to also copy it. »
  if (/^you may copy it\. If you do, choose an opponent to also copy it\.?$/i.test(text)) {
    return {
      effects: { targets: [], effects: [{ type: "copySpell" }, { type: "copySpell", chooseOpponent: true }], unknown: [] },
      optional: true,
    };
  }
  // Énergie : « you may pay {E}{E}. If you do, … », « you get {E}{E}, then you may pay eight {E}. When you do, … » : le paiement est un effet (`payEnergy`), choisi à la résolution.
  if (/\bmay pay (?:(?:\{E\})+|\w+ \{E\}|an amount of \{E\}[^.]*|one or more \{E\})\.|^you may tap X untapped /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.effects.some((e) => e.type === "payEnergy" || e.type === "tapUntappedX")) return { effects: parsed, optional: false };
  }
  // Amped Raptor : « … exile cards … until you exile a nonland card. You may cast that card by paying … {E} … » : l'offre de lancer est faite à la résolution.
  if (/\. You may cast that card (?:by paying|without paying)[^.]*\.?$/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.at(-1)?.type === "castThatExiledFree") return { effects: parsed, optional: false };
  }
  // Combustible Gearhulk : « target opponent may have you draw three cards. If the player doesn't, … » : le choix est celui de l'adversaire.
  if (/\btarget opponent may have you [^.]+\. If (?:the|that) player doesn't, /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "villainousChoice" && e.notVillainous)) return { effects: parsed, optional: false };
  }
  // Zimone, Mystery Unraveler : « … if this is the first time this ability has resolved this turn. Otherwise, you may turn a permanent you control face up. »
  // (le « may » est porté par l'effet, choisi à la résolution).
  if (/ if this is the first time this ability has resolved this turn\. Otherwise, you may turn a permanent you control face up\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // Brudiclad : « Then you may choose a token you control. If you do, … » : le choix facultatif est fait à la résolution par l'effet.
  if (/\byou may choose an? [^.]+\. If you do, each other /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "othersBecomeCopy" && !!e.chosen)) return { effects: parsed, optional: false };
  }
  // Cracked Skull, Severance Priest : « … reveals their hand. You may choose a nonland card from it. … » : le « may » est porté par le choix (`chooseDiscard.optional`).
  if (/\. You may choose an? [^.]+ card from it\b/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text.replace(/\. If you do, /i, ". ")), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "chooseDiscard" && e.optional)) return { effects: parsed, optional: false };
  }
  // Gallifrey Stands : « you may put a Doctor creature card from your hand onto the battlefield. Then if you control thirteen or more Doctors, you win the game. » :
  // le choix porte sur la carte (`putFromHand`, facultatif) ; la suite a lieu dans tous les cas (Hakbal : « If you don't, draw a card. », lue par `ifThisWay.aucune`).
  if (/^you may put an? [^.]+? card(?: with [^.]+?)? from your hand onto the battlefield\. (?:Then\b|If you don't, )/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    for (const lu of [text.replace(/^you may /i, ""), text]) {
      const parsed = parseSpellEffects(cap(lu), "~");
      if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "putFromHand") return { effects: parsed, optional: false };
    }
  }
  // Breathkeeper Seraph : « you may return it … at the beginning of your next upkeep » : le choix appartient à la capacité retardée (603.7),
  // il se fait à sa résolution ; la capacité « dies » elle-même n'est pas facultative.
  if (/^you may return (?:it|~) to the battlefield under its owner's control at the beginning of your next upkeep\.?$/i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: false };
  }
  // Briques `permissionExil`, `castFree` et `castCopies` : « exile the top card of your library. You may play that card this turn », « … copy it. You may cast
  // the copy … » : chaque « may » est porté par l'effet (jouer la carte, ou renoncer au lancer proposé) ; la capacité n'est pas facultative.
  if (/\bmay\b/i.test(text)) {
    const phrases = splitSentencesOutsideQuotes(text);
    const porteSonMay = (p: string) => porteLeSien(p) || (phrases.length > 1 && RE_EXIL_DE_MAIN.test(p.trim().replace(/\.$/, "")));
    if (phrases.some(porteSonMay) && phrases.every((p) => !/\bmay\b/i.test(p.replace(/"[^"]*"/g, "")) || porteSonMay(p))) {
      const parsed = parseSpellEffects(cap(text), "~");
      if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "permissionExil" || e.type === "castFree" || e.type === "castCopies" || e.type === "devientCopie" || (e.type === "imprint" && !!e.optional) || e.type === "castFromGraveyardTurn")) return { effects: parsed, optional: false };
    }
  }
  // Deem Worthy, Igneous Elemental, Aether Charge : « you may have it deal 2 damage to target creature » (accepter = les blessures ont lieu ; « it » = la source ou l'objet de l'événement).
  const mayDealAny = /^you may have (~|this (?:creature|permanent|artifact|enchantment|aura|equipment|vehicle|land)|it) deal (.+?)\.?$/i.exec(text);
  if (mayDealAny && !/\.\s/.test(text)) {
    const parsed = parseSpellEffects(`${/^it$/i.test(mayDealAny[1]!) ? "It" : "~"} deals ${mayDealAny[2]!}.`, "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Laccolith Titan, Kukemssa Pirates, Farrel's Zealot : « you may … . If you do, this creature assigns no combat damage this turn » (510.1a) : accepter = faire l'effet, puis ne rien assigner.
  const mayNoDamage = /^you may (.+?)\. If you do, (?:this creature|~|it|the first creature) assigns no combat damage this (?:turn|combat)\.?$/i.exec(text);
  if (mayNoDamage && !/\bmay\b/i.test(mayNoDamage[1]!)) {
    const deal = /^have (~|this (?:creature|permanent|artifact|enchantment|aura|equipment|vehicle|land)|it) deal (.+)$/i.exec(mayNoDamage[1]!);
    const parsed = parseSpellEffects(`${deal ? `${/^it$/i.test(deal[1]!) ? "It" : "~"} deals ${deal[2]!}` : cap(mayNoDamage[1]!)}. ${/first creature/i.test(text) ? "Enchanted creature" : "~"} assigns no combat damage this turn.`, "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  // Zealot il-Vec : « you may have it deal 1 damage to target creature. If you do, prevent all combat damage this creature would deal this turn. »
  const mayPrevent = /^you may have (~|this creature|it) deal ([^.]+)\. If you do, (prevent all (?:combat )?damage (?:~|this creature) would deal this turn)\.?$/i.exec(text);
  if (mayPrevent) {
    const parsed = parseSpellEffects(`${/^it$/i.test(mayPrevent[1]!) ? "It" : "~"} deals ${mayPrevent[2]!}. ${cap(mayPrevent[3]!)}.`, "~");
    if (parsed.unknown.length === 0) return { effects: parsed, optional: true };
  }
  const may = /^you may (.+)$/i.exec(text);
  // « you may gain 1 life » : le verbe d'un joueur à l'impératif reprend son sujet (« You gain 1 life »).
  if (may) return { effects: parseSpellEffects(/^(?:gain|lose) /i.test(may[1]!) ? `You ${may[1]!}` : cap(may[1]!), "~"), optional: true };
  // Ingenious Smith, T'Chaka : le « may » est porté par l'effet lui-même (prise facultative parmi les cartes du dessus).
  // Wilfred Mott : « Put a time counter on ~. Then look at the top X cards … You may put … from among them … » (un seul « may », celui de la prise).
  if (/^(?:look at|reveal|mill) /i.test(text) || (/\. Then (?:look at|reveal) the top /i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1 && /\bmay put an? [^.]+ from among them\b/i.test(text))) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "digPicks" || e.type === "takeMilled" || e.type === "castExiledWithFree")) return { effects: parsed, optional: false };
  }
  // Hurkyl : révéler, puis une carte de chaque type de sort non-créature lancé ce tour.
  const hurkyl = /^reveal the top (\w+) cards of your library\. For each card type among noncreature spells you've cast this turn, you may put a card of that type from among the revealed cards into your hand\. Put the rest on the bottom of your library in a random order\.?$/i.exec(text);
  if (hurkyl && NUMBER_WORDS[hurkyl[1]!.toLowerCase()]) return { effects: { targets: [], effects: [{ type: "revealPerType", count: NUMBER_WORDS[hurkyl[1]!.toLowerCase()]! }], unknown: [] }, optional: false };
  // Chiffrement (702.99a) : « its controller may cast a copy of the encoded card without paying its mana cost » (le joueur choisit pour chaque carte chiffrée).
  if (/^its controller may cast a copy of the encoded card without paying its mana cost\.?$/i.test(text)) return { effects: { targets: [], effects: [{ type: "castCopyEncoded" }], unknown: [] }, optional: false };
  // Paradigme : « you may cast a copy of that card without paying its mana cost » (capacité retardée).
  if (/^you may cast a copy of that card without paying its mana cost\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: true };
  // Power Pack (capacité retardée) : « you may cast that card without paying its mana cost. If that spell would be put into your graveyard, exile it instead. »
  if (/^you may cast that card without paying its mana cost(?:\. If that spell would be put into your graveyard, exile it instead)?\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: true };
  // Ragavan : « … exile the top card of that player's library. Until end of turn, you may cast that card. » : le « may » est porté par l'effet (`playExiledThisTurn`, lancer à ses propres timings).
  // Rassilon : « … exile the top card of your library. You may play that card for as long as it remains exiled. » (`playExiledFree`).
  if (/\bexile the top (?:card|\w+ cards) of (?:that player's|target (?:opponent|player)'s) library\. Until end of turn, you may (?:cast|play) (?:that card|them)\.?$/i.test(text) || /\bexile the top card of your library\. You may play that card for as long as it remains exiled\.?$/i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "playExiledThisTurn" || e.type === "playExiledFree")) return { effects: parsed, optional: false };
  }
  // Dream-Thief's Bandana : « look at the top card of their library, then exile it face down. For as long as it remains exiled, you may play it, and mana of any type can be spent to cast that spell. »
  if (/\bexile it face down\. For as long as (?:it remains|they remain) exiled, you may (?:look at and )?play (?:it|them|that card)(?:, and mana of any type can be spent to cast (?:that spell|it|them|those spells))?\.?$/i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "playExiledFree")) return { effects: parsed, optional: false };
  }
  // Dire Fleet Daredevil : « exile target instant or sorcery card from an opponent's graveyard. You may cast it this turn, … » : chaque « may » est la
  // permission de lancer (`playExiledThisTurn`), pas un effet facultatif.
  // King Narfi's Betrayal : « Then you may exile a creature or planeswalker card from each graveyard » (choix à la résolution) ; « Until end of turn, you may
  // cast spells from among cards exiled with this Saga » (permission).
  if (/\bmay\b/i.test(text) && text.split(/(?<=\.)\s+/).every((sent) => !/\bmay\b/i.test(sent) || /^(?:until (?:end of turn|the end of your next turn|your next turn|your next end step), )?you may (?:cast|play) (?:it|that card|those cards|them|spells from among cards exiled with)\b/i.test(sent) || /^you may (?:cast|(?:look at and )?play) (?:that card|it|those cards|them|the exiled cards?) for as long as (?:it remains|they remain) exiled\b/i.test(sent) || /^you may look at (?:it|that card|those cards|them) for as long as (?:it remains|they remain) exiled\.?$/i.test(sent) || /^you may exile an? [a-z, ]+ card from it\.?$/i.test(sent) || /^for as long as that card remains exiled, its owner may play it\.?$/i.test(sent) || /^you may put a creature card from it onto the battlefield under your control tapped and attacking\b/i.test(sent) || /^(?:then )?you may exile an? [a-z ,]+ card from each graveyard\.?$/i.test(sent) || /^you may exile an? [a-z ,]+ card from among the cards milled this way\.?$/i.test(sent) || /^for each card type, you may put a card of that type from among the revealed cards into your hand\.?$/i.test(sent))) {
    const parsed = parseSpellEffects(cap(text), "~");
    const handlesMay = (e: { type: string }) => (e.type === "chooseDiscard" && !!(e as { optional?: boolean }).optional) || (e.type === "exileTop" && !!(e as { faceDown?: boolean }).faceDown) || e.type === "playExiledThisTurn" || e.type === "playExiledFree" || e.type === "lookTopExileOne" || (e.type === "putFromHand" && !!(e as { fromDefenderHand?: boolean }).fromDefenderHand) || e.type === "exileFromEachGraveyardChoose" || e.type === "exileMilledBecomeCopy" || e.type === "castExiledWithThisTurn" || e.type === "revealPerType";
    if (parsed.unknown.length === 0 && parsed.effects.some(handlesMay)) return { effects: parsed, optional: false };
  }
  // Silverback Elder : un mode « Look at the top five cards … You may put a land card from among them … » : le « may » est porté par l'effet (prise facultative).
  // I Will Savor Your Agony : « choose three. You may choose the same mode more than once. » (le « may » est celui des modes, pas de l'effet).
  if (/^choose (?:one|two|three|four|one or more|one or both)\b/i.test(text)) {
    // Cult of Skaro : « choose one at random — • Thay — … » (modes nommés, tirés au hasard).
    const parsed = parseSpellEffects(cap(text), "~");
    // Scaretiller : « You may put a land card from your hand onto the battlefield tapped » (`putFromHand` : choix facultatif).
    // Grenzo, Havoc Raiser : « you may cast that card » est une permission (`playExiledThisTurn`), pas un effet facultatif.
    const optionalPick = (e: { type: string }) => (e.type === "deplacerCarte" && !!(e as { facultatif?: boolean }).facultatif) || e.type === "digPicks" || e.type === "takeMilled" || e.type === "putFromHand" || e.type === "playExiledThisTurn" || e.type === "playExiledFree";
    // Lord Skitter's Butcher : « You may sacrifice another creature. If you do, scry 2, then draw a card. » : payé ou non à la résolution.
    const prixFacultatif = (m: { label: string; effects: Effect[] }) => (m.effects[0]?.type === "mayPayCost" || m.effects[0]?.type === "mayPayMana") && /^you may /i.test(m.label) && (m.label.match(/\bmay\b/gi) ?? []).length === 1;
    if (parsed.unknown.length === 0 && parsed.modes?.list.every((m) => !/\bmay\b/i.test(m.label) || m.effects.some(optionalPick) || prixFacultatif(m))) return { effects: parsed, optional: false };
  }
  // Agitator Ant, Orzhov Advokist : « each player may put two +1/+1 counters on a creature they control » : chaque joueur choisit (`eachPutCounter.optional`).
  if (/^each (?:player|opponent) may put /i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "eachPutCounter") return { effects: parsed, optional: false };
  }
  // The Second Doctor : « each player may draw a card » : chaque joueur choisit à la résolution (`drawUpTo`).
  if (/^(?:each player|its controller) may draw a card\b/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "drawUpTo") return { effects: parsed, optional: false };
  }
  // Tataru Taru : « you draw a card and target opponent may draw a card » : le « may » est celui de l'adversaire, qui choisit à la résolution (`draw.optional`, 608.2d).
  if (/\bmay draw (?:a|one|two|three|\d+) cards?\b/i.test(text) && !/\byou may\b/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "draw" && e.optional)) return { effects: parsed, optional: false };
  }
  // Dream Eater : « surveil 4. When you do, you may return target … » : le « may » est celui de la capacité réflexe (`reflexive.optional`, 603.12).
  if (/\. When you do, you may /i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    const last = parsed.effects.at(-1);
    if (parsed.unknown.length === 0 && last?.type === "reflexive" && last.optional) return { effects: parsed, optional: false };
  }
  // Spirit-Sister's Call : le « may » porte sur le sacrifice (choix facultatif de `sacrificeSharedReturn`).
  if (/^choose target .+? card in your graveyard\. You may sacrifice a permanent that shares a card type with the chosen card\. If you do, /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "sacrificeSharedReturn")) return { effects: parsed, optional: false };
  }
  // « copy this spell. You may choose a new target for the copy. » : le choix porte sur la copie, pas sur l'effet.
  // Mole Man : un « you may » entre guillemets (capacité donnée à un jeton) n'est pas un choix de la résolution.
  if (/\bmay\b/i.test(text.replace(/"[^"]*"/g, "").replace(/\bat the beginning of your next upkeep, you may cast that card without paying its mana cost\.?/i, "").replace(/\byou may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)(?:\.?$|\.(?= If it's a permanent spell, the cop(?:y|ies) gains? ))/i, "").replace(/\byou may play lands from among those cards for as long as they remain exiled\.?$/i, "").replace(/\byou may (?:look at and )?play (?:that card|them|those cards|the exiled cards?) this turn\.?$/i, "").replace(/\byou may play that card for as long as (?:~|this saga) remains on the battlefield\.?/i, "").replace(/\bIts controller may sacrifice it\./i, "").replace(/\bhas cascade and you may planeswalk\.?$/i, "").replace(/\. You may exile all other creatures\. If you do, (?:~|this saga) deals \d+ damage to you\.?$/i, "").replace(/\b(?:, then|\. Then) you may put an? [^.,]+? card from your hand onto the battlefield( tapped)?\.?$/i, "").replace(/\b(?:, then|\. Then) you may put an? [^.,]+? card with mana value [^.,]+? from your hand onto the battlefield( tapped)?\.?$/i, "")
    // Kimahri : « Then you may have ~ become a copy of that creature, except … » (`becomeCopy.optional` : choix à la résolution).
    .replace(/(?:\. Then|, then) you may have (?:~|it|this creature) become a copy of [^.]*(?:"[^"]*"[^.]*)*\.?$/i, "")
    // Paladin Elizabeth Taggerdy : « then you may put a creature card with mana value X or less … tapped and attacking, where X is ~'s power » (choix à la résolution).
    .replace(/\b(?:, then|\. Then) you may put an? [^.,]+? card with mana value X or less from your hand onto the battlefield tapped and attacking, where X is ~'s power\.?$/i, "")
    // The Caves of Androzani : « You may put an additional counter of that kind on that permanent » (choix par permanent, `extraCounterKindEach`).
    .replace(/\. You may put an additional counter of that kind on that permanent\.?$/i, "")
    // The Mending of Dominaria : « Mill two cards, then you may return a creature card from your graveyard to your hand » (`returnChoose.optional`).
    .replace(/\b(?:, then|\. Then) you may return an? [^.,]+? card from your graveyard to (?:your hand|the battlefield(?: tapped)?)\.?$/i, "")
    // Narset, Enlightened Master : une permission (« Until end of turn, you may cast … from among those cards … »), pas un choix à la résolution.
    .replace(/\buntil end of turn, you may cast [^.]*?from among (?:those cards|those exiled cards|them)[^.]*\.?$/i, "")
    .replace(/\buntil end of turn, you may cast them\.?$/i, "")
    // Urabrask, Heretic Praetor : « …, instead they exile the top card of their library. They may play it this turn. » (permission, tenue par `drawShield`).
    .replace(/(\binstead (?:they|that player) exiles? the top card of their library)\. They may play it this turn\.?$/i, "$1.")
    // Anep, Reckless Impulse : « Until the end of your next turn, you may play those cards » : une permission (`playExiledThisTurn.untilNextTurnEnd`), pas un choix à la résolution.
    .replace(/\buntil the end of your next turn, you may play (?:them|the exiled cards?|that card|those cards)\.?$/i, "")
    // Ob Nixilis, Captive Kingpin : « Until your next end step, you may play that card » (`playExiledThisTurn.untilNextEndStep`).
    .replace(/\buntil your next end step, you may play (?:them|the exiled cards?|that card|those cards)\.?$/i, "")
    // Descendants' Path : « If it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost » (choix à la résolution, `revealTopCastSharingType`).
    .replace(/\bIf it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost\. /i, "")
    // Mysterious Stranger : « You may cast the copy without paying its mana cost » (choix à la résolution, `exileGraveyardTargetsCopyRandom`).
    .replace(/\. You may cast the copy without paying its mana cost\.?$/i, "")
    // Only I Know What Awaits : une carte par type, au choix à la résolution (`putFromHandPerType`).
    .replace(/^for each card type among permanents your opponents control, you may put a permanent card of that type from your hand onto the battlefield\.?$/i, "")
    // My Wish Is Your Command : « You may choose a noncreature, nonland card revealed this way and cast it without paying its mana cost » (choix à la résolution, `castFree`).
    .replace(/\. You may choose an? [^.]+? card revealed this way and cast it without paying its mana cost\.?$/i, "")
    // Birthing Ritual : « Then you may sacrifice a creature. If you do, you may put a creature card … from among those cards onto the battlefield » (deux choix à la résolution, `digPicks.sacrifice`).
    .replace(/\bThen you may sacrifice an? [^.]+\. If you do, you may put an? [^.]+? card with mana value X or less from among those cards onto the battlefield, where X is \d+ plus the sacrificed [^.]+?\./i, "")
    // Mindclaw Shaman : « You may cast an instant or sorcery spell from among those cards without paying its mana cost » (choix à la résolution, `castFromHandFree`).
    .replace(/\. You may cast an? [^.]+? spell from among those cards without paying its mana cost\.?$/i, "")
    // Dazzling Sphinx : « You may cast that card without paying its mana cost. Then … on the bottom … » (`exileUntil.castFree`).
    .replace(/\. You may cast that card without paying its mana cost\. Then (?:that player )?puts? the exiled cards that weren't cast this way on the bottom of (?:their|that) library in a random order\.?$/i, "")
    // Mind's Dilation : « If it's a nonland card, you may cast it without paying its mana cost » (choix à la résolution, `castAmongExiled`).
    .replace(/\. If it's a nonland card, you may cast it without paying its mana cost\.?$/i, "")
    // Oblivion Sower : « then you may put any number of land cards that player owns from exile onto the battlefield under your control » (choix à la résolution, `putExiledLand.any`).
    .replace(/, then you may put any number of land cards that player owns from exile onto the battlefield under your control\.?$/i, "")
    // Nashi : « Until end of turn, you may play one of those cards. If you cast a spell this way, pay life … » (permission, `playOneExiledPayLife`).
    .replace(/\bUntil end of turn, you may play one of those cards\. If you cast a spell this way, pay life equal to its mana value rather than paying its mana cost\.?$/i, "")
    // Smirking Spelljacker : « you may cast the exiled card without paying its mana cost » (choix à la résolution, `castExiledWithFree`).
    .replace(/\byou may cast the exiled card without paying its mana cost\.?$/i, "")
    // Silent-Blade Oni : « look at that player's hand. You may cast a spell from among those cards without paying its mana cost » (`castFromHandFree.lookOnly`).
    .replace(/\. You may cast a spell from among those cards without paying its mana cost\.?$/i, "")
    // Fallen Shinobi : « Until end of turn, you may play those cards without paying their mana costs » (permission, `playExiledFree`).
    .replace(/\bUntil end of turn, you may play those cards without paying their mana costs\.?$/i, "")
    // Spinerock Knoll : « You may play the exiled card without paying its mana cost (if …) » (choix à la résolution).
    .replace(/\byou may play the exiled card without paying its mana cost(?: if [^.]+)?\.?$/i, "")
    // Cartographer's Hawk : « If you do, you may search your library for a Plains card, … » (chercher peut ne rien trouver, 701.23b, comme Demolition Field).
    .replace(/\bIf you do, you may search your library for [^.]+\.?$/i, "")
    // Search for Azcanta : « Then if you have seven or more cards in your graveyard, you may transform ~ » (choix à la résolution, `transformSelf.optional`).
    .replace(/\byou may transform (?:~|it)\.?$/i, "")
    // Delina : « … You may roll again » (706.3c) : choix fait à la résolution par l'effet `rollAgain`.
    .replace(/\byou may roll again\.?$/i, "")
    // Power Without Equal : « If you control six or more lands, you may cast up to three spells from your hand without paying their mana costs » (choix à la résolution, `castFromHandFree.count`).
    .replace(/\. If you control \w+ or more lands, you may cast up to \w+ spells from your hand without paying their mana costs\.?$/i, ".")
    // This World Belongs to Me : « draw two cards. You may play an additional land this turn » : une permission (`extraLandPlay`), pas un choix à la résolution.
    .replace(/\. You may play an additional land this turn\.?$/i, ".")
    // The Seventh Doctor : « If they guessed wrong, you may cast it without paying its mana cost » (choix à la résolution, `guessHandCard`).
    .replace(/\. If they guessed wrong, you may cast it without paying its mana cost\./i, ".")
    // Gathering Stone : « If it's a card of the chosen type, you may reveal it and put it into your hand. If you don't …, you may put it into your graveyard » (choix à la résolution, `lookTopChosen`).
    .replace(/\bIf it's a card of the chosen type, you may reveal it and put it into your hand\.(?: If you don't put the card into your hand, you may put it into your graveyard\.?)?$/i, "")
    // Malcolm : « If there are four or more chorus counters on ~, you may cast the discarded card without paying its mana cost » (choix de lancer à la résolution, `castLastFree`).
    .replace(/\bIf there are \w+ or more [a-z]+ counters on ~, you may cast the discarded card without paying its mana cost\.?$/i, "")
    // Rona : « If it's a land card, you may put it onto the battlefield under your control. Otherwise, you may cast it without paying its mana cost » (choix à la résolution, `castLastFree`).
    .replace(/\bIf it's a land card, you may put it onto the battlefield under your control\. Otherwise, you may cast it without paying its mana cost\.?$/i, "")
    // My Forces Are Innumerable : « they may sacrifice two creatures of their choice. If they do, … » (choix des joueurs à la résolution, `playersMaySacrifice`).
    .replace(/^(?:they|that player|target opponent) may sacrifice (?:a|an|one|two|three) [^.]+? of their choice\./i, "")
    // Bow to My Command : « they may tap any number of untapped creatures … » (choix des joueurs à la résolution, `playersMayTapPower`).
    .replace(/^(?:they|that player) may tap any number of untapped creatures they control with total power \d+ or greater\./i, "")
    // Desecration Demon : « any opponent may sacrifice a creature of their choice. If a player does, … » (choix de chaque adversaire à la résolution, `opponentsMaySacrifice`).
    // Shiko and Narset, Bonus Round, Curse of Echoes : « …, and [you] may choose new targets for the copy » (707.10c : le choix porte sur la copie).
    .replace(/,? and (?:you )?may choose (?:a )?new targets? for (?:the|that|their) cop(?:y|ies)(?: they control)?(?=\.)/i, "")
    .replace(/^(?:up to one target opponent may also|each other player may) copy that spell\b/i, "")
    // Fin Fang Foom : la permission peut être suivie d'une autre phrase (« … Put two +1/+1 counters on ~. »).
    .replace(/\. (?:You|They|That player|Each of those players) may choose (?:a )?new targets? for (?:the|that|each|their) cop(?:y|ies)(?=\.|$)/i, "")
    .replace(/\bany opponent may sacrifice an? [^.]+? of their choice\./i, "")
    // Brique `castFree` : « … You may cast a spell with mana value 4 or less from your graveyard without paying its mana cost » au milieu du corps (choix à la résolution, 608.2g).
    .replace(/(?:\. (?:Then )?|, then )you may cast [^.]+? without paying (?:its|their) mana costs?(?:, where X is [^.]+| if [^.]+)?\./i, ".")
    // Songbirds' Blessing : « … until you reveal an Aura card. You may put that card onto the battlefield. If you don't, put it into your hand. » (choix à la résolution, `revealUntil.optional`).
    .replace(/\. You may put that card onto the battlefield\. If you don't, put it into your hand\./i, ".")
    // Brique `revealTopSort` : « reveal the top card of your library. If it's a permanent card, you may put it onto the battlefield. Otherwise, you may put it on the bottom … »
    // (Aid from the Cowl, Lurking Predators, Matter Reshaper : choix à la résolution, `mayMatch` / `mayOtherwise`).
    .replace(/(\breveal the top card of your library\. )(?:If it's an? [a-z]+ card, you may put it onto the battlefield( tapped)?|You may put that card onto the battlefield if it's an? [a-z]+ card(?: with mana value \d+ or less)?)\.\s*/i, "$1")
    .replace(/(\breveal the top card of your library\. (?:If it's an? [a-z]+ card, put it onto the battlefield( tapped)?\. )?)Otherwise, you may put (?:it|that card) on the bottom of your library\.?$/i, "$1")
    // T'Pring : « choose … You may have the chosen creatures fight each other » (choix à la résolution, `fight.may`).
    .replace(/\. You may have the chosen creatures fight each other\./i, ".")
    // Diluvian Primordial : « for each opponent, you may cast up to one target … card from that player's graveyard » (choix de lancer à la résolution, 608.2g).
    .replace(/^for each opponent, you may cast up to one target [^.]+? from that player's graveyard without paying its mana cost\./i, "")
    // Sepulchral Primordial : « for each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield … » (`reanimateTargets.may`).
    .replace(/^for each opponent, you may put up to one target [^.]+? from that player's graveyard onto the battlefield under your control/i, "")
    // Círdan : « Each player who received no votes may put a permanent card from their hand onto the battlefield » ; Model of Unity : « you and each opponent who voted … may scry 2 »
    // (choix de chaque joueur à la résolution, `poserPermanents`, `regardDeChacun`).
    .replace(/\. Each player who received no votes may put a permanent card from their hand onto the battlefield\.?$/i, "")
    .replace(/^you and each opponent who voted for a choice you (?:voted|didn't vote) for may scry \d+\./i, ""))) return null;
  return { effects: parseSpellEffects(cap(text), "~"), optional: false };
}


/** Exploit : « When this creature enters, you may sacrifice a creature. » */
export const EXPLOIT: TriggeredAbility = {
  text: "Exploit",
  condition: { on: "enters", self: true, another: false, creature: false, whose: "you" },
  effects: { targets: [], effects: [{ type: "sacrifice", filter: { types: ["creature"], notTypes: [], controller: "you" } }], unknown: [] },
  ifUntapped: false,
  optional: true,
};


/**
 * Mots-clés simples (702) lus comme la règle qui les définit : une capacité déclenchée ordinaire.
 * Prowess 702.108, Exalted 702.83, Bushido 702.45, Flanking 702.25, Soulshift 702.46, Echo 702.30, Storm 702.40.
 * Renvoie `null` si ce n'est pas un de ces mots-clés.
 */
export function simpleKeywordTriggers(part: string): TriggeredAbility[] | null {
  const p = part.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  const make = (text: string, condition: TriggerCondition | null, body: string): TriggeredAbility[] | null => {
    const parsed = condition ? parseTriggerBody(body) : null;
    if (!condition || !parsed || parsed.effects.unknown.length > 0) return null;
    return [{ text, condition, effects: parsed.effects, ifUntapped: false, optional: parsed.optional, ...(parsed.unless ? { unless: parsed.unless } : {}) }];
  };
  if (/^prowess$/i.test(p)) return make("Prowess", { on: "cast", whose: "you", types: [], notTypes: ["creature"] }, "~ gets +1/+1 until end of turn");
  if (/^exalted$/i.test(p)) return make("Exalted", parseTriggerCondition("a creature you control attacks alone"), "that creature gets +1/+1 until end of turn");
  if ((m = /^bushido (\d+)$/i.exec(p))) {
    const body = `~ gets +${m[1]}/+${m[1]} until end of turn`;
    return make(`Bushido ${m[1]}`, parseTriggerCondition("~ blocks or becomes blocked"), body);
  }
  if (/^flanking$/i.test(p)) return make("Flanking", parseTriggerCondition("~ becomes blocked by a creature without flanking"), "the blocking creature gets -1/-1 until end of turn");
  if ((m = /^soulshift (\d+)$/i.exec(p))) {
    return make(`Soulshift ${m[1]}`, parseTriggerCondition("~ dies"), `you may return target Spirit card with mana value ${m[1]} or less from your graveyard to your hand`);
  }
  // Hideaway N (702.75a) : « When this permanent enters, look at the top N cards of your library. Exile one face down and put the rest on the bottom in a random order. »
  if ((m = /^hideaway (\d+)$/i.exec(p))) {
    return [{ text: `Hideaway ${m[1]}`, condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects: { targets: [], effects: [{ type: "hideaway", count: parseInt(m[1]!, 10) }], unknown: [] }, ifUntapped: false, optional: false }];
  }
  if (/^storm$/i.test(p)) {
    return [{ text: "Storm", condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true }, effects: { targets: [], effects: [{ type: "copySpell", perSpellCast: true }], unknown: [] }, ifUntapped: false, optional: false }];
  }
  // Tempête funèbre (702.69a) : une copie par permanent mis au cimetière depuis le champ de bataille ce tour, compté à la résolution.
  if (/^gravestorm$/i.test(p)) {
    return [{ text: "Gravestorm", condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true }, effects: { targets: [], effects: [{ type: "copySpell", parMisAuCimetiere: true, newTargets: true }], unknown: [] }, ifUntapped: false, optional: false }];
  }
  // Ondulation (702.60a) : révéler les N cartes du dessus, lancer gratuitement celles qui ont le nom du sort, le reste dessous.
  if ((m = /^ripple (\d+)$/i.exec(p))) {
    return [{ text: p, condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true }, effects: { targets: [], effects: [{ type: "castFree", from: "libraryTop", count: parseInt(m[1]!, 10), reveal: true, any: true, filter: { memeNom: true }, rest: "bottom" }], unknown: [] }, ifUntapped: false, optional: true }];
  }
  // Hantise (702.55a) : un permanent mis au cimetière depuis le champ de bataille, ou un sort mis au cimetière en se résolvant.
  if (/^haunt$/i.test(p)) {
    const hanter: SpellEffects = { targets: [{ label: "créature à hanter", permanent: { types: ["creature"], notTypes: [] } }], effects: [{ type: "hanter", target: 0 }], unknown: [] };
    const meurt = parseTriggerCondition("~ is put into a graveyard from the battlefield") ?? parseTriggerCondition("~ dies");
    if (!meurt) return null;
    return [
      { text: "Haunt", condition: meurt, effects: hanter, ifUntapped: false, optional: false },
      { text: "Haunt", condition: { on: "sortResolu" }, effects: hanter, ifUntapped: false, optional: false, fromGraveyard: true },
    ];
  }
  // Recouvrement (702.59a) : fonctionne seulement depuis le cimetière ; payer rend la carte à la main, sinon elle est exilée.
  if ((m = /^recover(?: |\s*[—–-]\s*)(.+)$/i.exec(p))) {
    const cout = m[1]!.trim();
    const cost: ResolutionCost | null = /^(?:\{[^}]+\})+$/.test(cout)
      ? { text: cout, mana: cout }
      : /^pay half your life, rounded up$/i.test(cout)
        ? { text: "la moitié de tes points de vie", lifeOf: { q: { count: { kind: "half", of: { kind: "lifeTotal" }, up: true } } } }
        : null;
    const condition = parseTriggerCondition("a creature is put into your graveyard from the battlefield");
    if (!cost || !condition) return null;
    const effects: Effect[] = [{ type: "mayPayCost", cost }, { type: "returnSelf", ifPaid: true }, { type: "exileSelfGraveyard", ifPaid: false }];
    return [{ text: p, condition, effects: { targets: [], effects, unknown: [] }, ifUntapped: false, optional: false, fromGraveyard: true }];
  }
  // Écho : « Echo {1}{G} », « Echo—Discard a card », « Echo—Pay 3 life ».
  if ((m = /^echo(?: |\s*[—-]\s*)(.+)$/i.exec(p))) {
    const cost = m[1]!.trim();
    let unless: Unless | null = null;
    if (/^(?:\{[^}]+\})+$/.test(cost)) unless = { payer: "you", mana: cost, echo: true };
    else if (/^discard a card$/i.test(cost)) unless = { payer: "you", discard: 1, echo: true };
    else if ((m = /^pay (\d+) life$/i.exec(cost))) unless = { payer: "you", life: parseInt(m[1]!, 10), echo: true };
    if (!unless) return null;
    return [{
      text: `Echo ${cost}`,
      condition: { on: "step", step: "upkeep", whose: "you" },
      effects: { targets: [], effects: [{ type: "sacrificeSelf" }], unknown: [] },
      ifUntapped: false,
      optional: false,
      unless,
      ifState: { echoDue: true },
    }];
  }
  return null;
}
