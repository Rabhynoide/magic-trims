/**
 * Capacités activées, suite : les corps lus d'un bloc, en dernier recours (appelé par `relireActivee`).
 * Une phrase isolée ou une tournure connue dite autrement va dans `activees.ts` ; ici, plusieurs phrases qui ne se comprennent qu'ensemble,
 * ou un objet donné pour le coût (« the discarded card », `StackAbility.coutCartes`). Exécution : `spell-exec/activees-suite.ts`.
 */
import { offsetTargets } from "../effects-match.js";
import { quantityOf } from "../effects-variable.js";
import { COLORS, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import type { Effect, PermanentFilter, SpellEffects, TargetSpec } from "../effects-types.js";
import type { RelationDeCible } from "../effects-types-effets-31.js";
import { parseStaticCondition } from "../statics.js";
import { NUMBER_WORDS } from "../text.js";

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? (/^an?$/i.test(mot) ? 1 : parseInt(mot, 10));
const corps = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ targets, effects, unknown: [] });
const ADVERSAIRE: TargetSpec = { label: "adversaire", player: true, opponent: true };
const JOUEUR: TargetSpec = { label: "joueur", player: true };

/** « A if [relation] » : la suite A, lue seule avec sa cible, puis la relation de sa cible au coût. */
const RELATIONS: [RegExp, RelationDeCible][] = [
  [/ if it has the same mana value as the discarded card$/i, "memeValeurQueLeCout"],
  [/ if it has the same name as that card$/i, "memeNomQueLeCout"],
  [/ if it shares a card type with the card exiled this way$/i, "partageUnTypeAvecLeCout"],
  [/ if its mana value is equal to the amount of unspent mana you have$/i, "valeurDeLaReserve"],
  [/ if it shares a color with the most common color among all permanents or a color tied for most common$/i, "couleurLaPlusCommune"],
];

/** Corps d'un bloc. `lire` relit un morceau de texte ; `null` si rien d'ici ne le lit. */
export function lireCorpsActive(texte: string, lire: (t: string) => SpellEffects): SpellEffects | null {
  const t = texte.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  const lu = (x: string): SpellEffects | null => {
    const l = lire(`${cap(x.trim().replace(/\.$/, ""))}.`);
    if (l.unknown.length === 0 && !l.modes && l.effects.length > 0) return l;
    return x.length < t.length ? lireCorpsActive(x, lire) : null;
  };
  /** Un morceau fait par un autre joueur, à la deuxième personne et sans cible. */
  const sien = (x: string): Effect[] | null => {
    const l = lu(x);
    return l && l.targets.length === 0 ? l.effects : null;
  };
  /** « creates », « draws », « may search their library » : la même action dite à « you ». */
  const aToi = (x: string): string =>
    `you ${x.replace(/^(creates|draws|sacrifices|discards|loses|gains|mills)\b/i, (v) => v.slice(0, -1)).replace(/\btheir\b/gi, "your").replace(/\bthey\b/gi, "you")}`.replace(/^you (create|sacrifice|discard|mill|draw)\b/i, (_, v: string) => cap(v));

  // --- La cible comparée au coût payé, à la réserve de mana, à toi ---
  const relier = (corpsLu: SpellEffects | null, relation: RelationDeCible): SpellEffects | null => (corpsLu?.targets.length === 1 ? corps([{ type: "siCible", target: 0, relation, effets: corpsLu.effects }], corpsLu.targets) : null);
  const regen = /\. A creature destroyed this way can't be regenerated$/i;
  for (const [re, relation] of RELATIONS) {
    const nu = t.replace(regen, "");
    if (re.test(nu)) return relier(lu(`${nu.replace(re, "")}${regen.test(t) ? ". It can't be regenerated" : ""}`), relation);
  }
  // --- « You may … » : un choix à la résolution ---
  // Dimensional Infiltrator, Crawling Barrens, Arni Brokenbrow.
  if ((m = /^(target opponent exiles the top card of their library\. If it's a land card, )you may (return ~ to its owner's hand)$/i.exec(t))) {
    const l = lu(m[1]! + m[2]!);
    const dernier = l?.effects.at(-1);
    if (l && dernier?.type === "returnSelf") {
      const { ifThisWay, ...renvoi } = dernier;
      return corps([...l.effects.slice(0, -1), { type: "facultatif", question: "la renvoyer dans la main de son propriétaire ?", effets: [renvoi], ...(ifThisWay ? { ifThisWay } : {}) }], l.targets);
    }
  }
  if ((m = /^(put .+ on ~)\. Then you may have it (become .+)$/i.exec(t))) {
    const debut = lu(m[1]!);
    const apres = lu(`~ ${m[2]!.replace(/^become/i, "becomes")}`);
    return debut && apres && apres.targets.length === 0 ? corps([...debut.effects, { type: "facultatif", question: "la transformer en créature jusqu'à la fin du tour ?", effets: apres.effects }], debut.targets) : null;
  }
  if ((m = /^you may have ~'s base power become 1 plus (the greatest power among .+?) until end of turn$/i.exec(t))) {
    const force = quantityOf(m[1]!, -1);
    return force && typeof force === "object" && "q" in force ? corps([{ type: "facultatif", question: "changer sa force de base jusqu'à la fin du tour ?", effets: [{ type: "setBasePT", selfPowerOnly: true, power: { ...force, plus: 1 } }] }]) : null;
  }
  // Cellar Door.
  if ((m = /^target player puts the bottom card of their library into their graveyard\. If it's a creature card, you (create .+)$/i.exec(t))) {
    const effets = sien(m[1]!);
    return effets && corps([{ type: "dessousAuCimetiere", target: 0, siCreature: effets }], [JOUEUR]);
  }
  // Banshee.
  if (/^~ deals half X damage, rounded down, to any target, and half X damage, rounded up, to you$/i.test(t)) {
    const l = lu("~ deals X damage to any target");
    return l && corps([{ type: "blesserMoitieDeX", target: 0 }], l.targets);
  }
  // Cybernetica Datasmith.
  if ((m = /^(target player .+?)\. (Another target player .+)$/i.exec(t))) {
    const un = lu(m[1]!);
    const deux = lu(m[2]!);
    if (un?.targets.length === 1 && deux?.targets.length === 1) return corps([...un.effects, ...deux.effects.map((e) => offsetTargets(e, 1))], [...un.targets, ...deux.targets]);
  }
  // Saffi Eriksdotter : « into your graveyard » : seulement si cette créature t'appartient (404.3).
  if (/^when target creature is put into your graveyard this turn, return that card to the battlefield$/i.test(t)) return relier(lu("When target creature dies this turn, return that card to the battlefield"), "possedeeParToi");

  // Elemental Augury.
  if ((m = /^look at the top (\w+) cards of target player's library, then put them back in any order$/i.exec(t))) return corps([{ type: "rangerDessus", target: 0, nombre: nombre(m[1]!) }], [JOUEUR]);

  // --- Le contrôleur ou le propriétaire fait la suite ---
  // Acorn Catapult.
  if ((m = /^(.+ any target)\. That permanent's controller or that player (.+)$/i.exec(t))) {
    const debut = lu(m[1]!);
    const effets = sien(aToi(m[2]!));
    return debut?.targets.length === 1 && effets ? corps([...debut.effects, { type: "faitParVise", target: 0, effets }], debut.targets) : null;
  }
  // Cybernetica Datasmith : « Another target player creates … ».
  if ((m = /^another target player (creates .+)$/i.exec(t))) {
    const effets = sien(aToi(m[1]!));
    return effets && corps([{ type: "faitParVise", target: 0, effets }], [{ ...JOUEUR, another: true }]);
  }
  // Arcum Dagsson.
  if ((m = /^target (.+?)'s controller sacrifices it\. That player (may .+)$/i.exec(t))) {
    const permanent = parsePermanentFilter(m[1]!);
    const effets = sien(aToi(m[2]!));
    return permanent && effets && corps([{ type: "faireSacrifier", target: 0 }, { type: "faitParVise", target: 0, effets }], [{ label: permanentLabel(permanent), permanent }]);
  }
  // Pendant of Prosperity.
  if ((m = /^(.+)\. ~'s owner (draws .+?), then that player (may .+)$/i.exec(t))) {
    const debut = lu(m[1]!);
    const effets = sien(`${aToi(m[2]!)}. ${cap(aToi(m[3]!))}`);
    return debut && effets && corps([...debut.effects, { type: "faitParProprietaire", effets }], debut.targets);
  }

  // --- Cimetières, mains et bibliothèques ---
  if (/^choose a card at random that was exiled with ~\. Put that card into its owner's hand$/i.test(t)) return corps([{ type: "exileeAuHasardEnMain" }]);
  if ((m = /^each opponent chooses (\w+) cards in their graveyard and exiles the rest$/i.exec(t))) return corps([{ type: "garderAuCimetiere", nombre: nombre(m[1]!) }]);
  if (/^each player reveals the top card of their library\. You may put the revealed cards into their owners' graveyards\. If you don't, each player draws a card$/i.test(t)) return corps([{ type: "revelerDessusDeChacun" }]);
  if ((m = /^look at the top card of target player's library\. If it's a nonland card, you may pay (\d+) life\. If you do, put it into that player's graveyard$/i.exec(t))) return corps([{ type: "dessusPayerPourMeuler", target: 0, pv: parseInt(m[1]!, 10) }], [JOUEUR]);
  if ((m = /^for each opponent, you mill a card, then return that card from your graveyard to your hand unless that player pays (\d+) life$/i.exec(t))) return corps([{ type: "meulerParAdversaire", pv: parseInt(m[1]!, 10) }]);
  if ((m = /^look at the top (\w+) cards of your library\. Exile (\w+) of them at random, then put the rest on top of your library in any order$/i.exec(t))) return corps([{ type: "dessusExilAuHasard", regarder: nombre(m[1]!), exiler: nombre(m[2]!) }]);
  if (/^target opponent chooses one of the top two cards of your graveyard\. Exile that card and put the other one into your hand$/i.test(t)) return corps([{ type: "dessusDuCimetiereAuChoix", target: 0 }], [ADVERSAIRE]);
  if (/^shuffle any number of cards from your hand into your library, then draw that many cards$/i.test(t)) return corps([{ type: "melangerMainPuisPiocher" }]);
  if (/^reveal your hand and discard a card of target opponent's choice\. Then that player reveals their hand and discards a card of your choice$/i.test(t)) return corps([{ type: "defausseCroisee", target: 0 }], [ADVERSAIRE]);
  if ((m = /^exchange your hand and library, then shuffle(?:\. (.+))?$/i.exec(t))) {
    const apres = m[1] ? sien(m[1]) : [];
    return apres && corps([{ type: "echangerMainEtBibliotheque" }, ...apres]);
  }
  if (/^return a creature card exiled with ~ to the battlefield under your control\. Return each other card exiled with ~ to its owner's hand$/i.test(t)) return corps([{ type: "uneExileeEtLeReste" }]);
  if ((m = /^(?:(.+)\. Then )?you may put an? (.+?) card from your graveyard on top of your library$/i.exec(t))) {
    const filtre = parsePermanentFilter(m[2]!);
    const debut = m[1] ? lu(m[1]) : corps([]);
    return filtre && debut && corps([...debut.effects, { type: "duCimetiereSurLeDessus", filtre }], debut.targets);
  }
  if ((m = /^choose an? (.+?) card at random from target opponent's graveyard\. Put that card onto the battlefield under your control$/i.exec(t))) {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre && corps([{ type: "auHasardDuCimetiere", target: 0, filtre }], [ADVERSAIRE]);
  }
  // Myojin of Grim Betrayal.
  if ((m = /^put onto the battlefield under your control all (creature|artifact|enchantment|permanent) cards in all graveyards that were put there from anywhere this turn$/i.exec(t))) return corps([{ type: "graveyardAll", filter: { types: [m[1]!.toLowerCase()], whose: "any", putThisTurn: true }, to: "battlefield", yourControl: true }]);
  if (/^put ~ from your hand onto the battlefield tapped and attacking$/i.test(t)) return corps([{ type: "arriverDeLaMainAttaquante" }]);
  if (/^you may put a creature card from your hand that shares a creature type with each creature tapped this way onto the battlefield$/i.test(t)) return corps([{ type: "poserSelonLesEngagees" }]);
  if (/^return ~ from your graveyard to the battlefield\. You may put an Aura card with mana value X or less from your hand onto the battlefield attached to it\. If you don't, exile ~$/i.test(t)) {
    const debut = lu("Return ~ from your graveyard to the battlefield");
    return debut && corps([...debut.effects, { type: "auraDeLaMainOuExil" }]);
  }
  // Jhoira of the Ghitu.
  if ((m = /^put (\w+) time counters on the exiled card\. If it doesn't have suspend, it gains suspend$/i.exec(t))) return corps([{ type: "suspendreLaCarteDuCout", nombre: nombre(m[1]!) }]);

  // --- Permanents ---
  if (/^choose odd or even\. Destroy each other creature with mana value of the chosen quality$/i.test(t)) return corps([{ type: "detruirePairOuImpair" }]);
  // Thanos : ce qui précède le choix.
  if ((m = /^([^."]+)\. (Choose odd or even\. .+)$/i.exec(t))) {
    const debut = lu(m[1]!);
    const suite = lireCorpsActive(m[2]!, lire);
    return debut && suite && corps([...debut.effects, ...suite.effects], debut.targets);
  }
  if (/^destroy all creatures target opponent controls\. ~ deals damage to that player equal to their total power$/i.test(t)) {
    const debut = lu("Destroy all creatures target opponent controls");
    return debut && corps([...debut.effects, { type: "blesserForceDetruite", target: 0 }], debut.targets);
  }
  // Linessa ; Teferi, Temporal Pilgrim.
  if ((m = /^target (player|opponent) (?:returns|chooses) an? ([\w ]+?) they control (?:and returns it )?to its owner's hand(?:, then repeats this process for (.+)|\. Then they shuffle each (.+?) they control into its owner's library)?$/i.exec(t))) {
    const noms = [m[2]!, ...(m[3] ? m[3].split(/,? and |, /) : [])].map((x) => x.replace(/^(?:and )?an? /i, "").trim());
    const filtres = noms.map((x) => parsePermanentFilter(x));
    const reste = m[4] ? parsePermanentFilter(m[4]) : null;
    if (filtres.some((f) => !f) || (m[4] && !reste)) return null;
    return corps([{ type: "renvoyerLesSiens", target: 0, filtres: filtres as PermanentFilter[] }, ...(reste ? [{ type: "melangerLesSiens" as const, target: 0, filtre: reste }] : [])], [/^opp/i.test(m[1]!) ? ADVERSAIRE : JOUEUR]);
  }
  if ((m = /^target player sacrifices a permanent of their choice for each (\w+) counter on ~$/i.exec(t))) return corps([{ type: "sacrifierParMarqueur", target: 0, marqueur: m[1]!.toLowerCase() }], [JOUEUR]);
  if ((m = /^until end of turn, (.+? your opponents control) lose (hexproof) and (shroud) and can't have hexproof or shroud$/i.exec(t))) {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre && corps([{ type: "perdMotsClesFixes", filtre, motsCles: ["hexproof", "shroud"] }]);
  }
  // Nahiri, Winter Soldier.
  if ((m = /^(create an? .+ token|return ~ from your graveyard .+)\. (?:Then )?you may attach an Equipment you control to (?:it|him|her)$/i.exec(t))) {
    const debut = lu(m[1]!);
    return debut && corps([...debut.effects, { type: "attacherUnEquipement", a: /^create/i.test(m[1]!) ? "cree" : "source" }], debut.targets);
  }

  // --- Marqueurs ---
  if ((m = /^choose a counter on target (permanent or player|.+?)\. (?:Give that permanent or player another counter of that kind|Put another counter of that kind on it)$/i.exec(t))) {
    const joueur = /or player$/i.test(m[1]!);
    const permanent = parsePermanentFilter(m[1]!.replace(/ or player$/i, ""));
    return permanent && corps([{ type: "encoreUnMarqueur", target: 0 }], [{ label: `${permanentLabel(permanent)}${joueur ? " ou joueur" : ""}`, permanent, ...(joueur ? { player: true } : {}) }]);
  }
  if ((m = /^move (all|an?|any number of) (?:(\S+) )?counters? from target (.+?) onto (~|target (.+?)|a second target (.+?))(?:\. If one or more \S+ counters are moved this way, (.+))?$/i.exec(t))) {
    const de = parsePermanentFilter(m[3]!);
    const versFiltre = m[4] === "~" ? undefined : parsePermanentFilter((m[5] ?? m[6])!);
    if (!de || versFiltre === null || (/^any/i.test(m[1]!) !== (m[2] === undefined))) return null;
    const suite = m[7] ? sien(m[7].replace(/^you gain that much life/i, "you gain X life").replace(/ and draw a card$/i, ". Draw a card")) : undefined;
    if (suite === null) return null;
    const targets: TargetSpec[] = [{ label: permanentLabel(de), permanent: de }, ...(versFiltre ? [{ label: permanentLabel(versFiltre), permanent: versFiltre, ...(m[6] ? { otherThanPrevious: true } : {}) }] : [])];
    return corps([{ type: "passerDesMarqueurs", de: 0, vers: versFiltre ? 1 : "source", ...(m[2] ? { sorte: m[2].toLowerCase() } : {}), ...(/^an?$/i.test(m[1]!) ? { nombre: 1 } : {}), ...(suite ? { ensuite: suite } : {}) }], targets);
  }
  if (/^double the number of each kind of counter you have$/i.test(t)) return corps([{ type: "doublerMesMarqueurs" }]);
  // Guinan.
  if ((m = /^(put a (\S+) counter on each .+?)\. If you put (\w+) or more \S+ counters on creatures this way, (.+)$/i.exec(t))) {
    const debut = sien(m[1]!);
    const effets = sien(m[4]!);
    return debut && effets && corps([{ type: "marquerPuisSi", marquer: debut, marqueur: m[2]!.toLowerCase(), seuil: nombre(m[3]!), effets }]);
  }
  // Ashling the Pilgrim.
  if ((m = /^(put a (\S+) counter on ~)\. If this is the third time this ability has resolved this turn, remove all \S+ counters from ~, and it deals that much damage to each creature and each player$/i.exec(t))) {
    const debut = sien(m[1]!);
    return debut && corps([...debut, { type: "retirerPuisBlesserTout", marqueur: m[2]!, ifNthResolution: 3 }]);
  }
  if ((m = /^for each (\w+) counters removed this way, take an extra turn after this one$/i.exec(t))) return corps([{ type: "tourParPaquet", de: nombre(m[1]!) }]);
  if (/^choose target battle\. If an opponent protects it, remove a defense counter from it\. Otherwise, put a defense counter on it$/i.test(t)) return corps([{ type: "defenseSelonProtecteur", target: 0 }], [{ label: "bataille", permanent: { types: ["battle"], notTypes: [] } }]);

  // --- Selon ce qui a payé le coût ---
  // Stormscale Anarch : « If the discarded card was multicolored, B instead ».
  if ((m = /^(.+)\. If the discarded card was (multicolored), (.+) instead$/i.exec(t))) {
    const debut = lu(m[1]!);
    const autre = lu(m[1]!.replace(/deals \d+ damage/i, /deals \d+ damage/i.exec(m[3]!)?.[0] ?? ""));
    const filtre = parsePermanentFilter(`${m[2]!} permanent`);
    return debut && autre && filtre && /^~ deals \d+ damage$/i.test(m[3]!) && JSON.stringify(debut.targets) === JSON.stringify(autre.targets) ? corps([{ type: "selonLaCarteDuCout", filtre, oui: autre.effects, non: debut.effects }], debut.targets) : null;
  }
  // Storm Elemental.
  if ((m = /^if the (?:exiled|discarded) card (?:is|was) an? (.+?), (.+)$/i.exec(t))) {
    const filtre = parsePermanentFilter(m[1]!);
    const oui = sien(m[2]!);
    return filtre && oui && corps([{ type: "selonLaCarteDuCout", filtre, oui, non: [] }]);
  }
  if ((m = /^if there were (\w+) or more card types among the sacrificed permanents, (.+)$/i.exec(t))) {
    const effets = sien(m[2]!);
    return effets && corps([{ type: "selonTypesSacrifies", nombre: nombre(m[1]!), effets }]);
  }
  if ((m = /^~ deals damage to any target equal to the number of (white|blue|black|red|green) mana symbols in the sacrificed creature's mana cost$/i.exec(t))) {
    const vise = lu("~ deals 1 damage to any target");
    return vise && corps([{ type: "blesserSymbolesDuCout", target: 0, couleur: COLORS[m[1]!.toLowerCase()]! }], vise.targets);
  }
  if ((m = /^~'s controller sacrifices it, then draws (\w+) cards$/i.exec(t))) return corps([{ type: "controleurSacrifieEtPioche", nombre: nombre(m[1]!) }]);
  // Jolrael, Empress of Beasts.
  if ((m = /^all lands target player controls become (\d+)\/(\d+) creatures until end of turn\. They're still lands$/i.exec(t))) return corps([{ type: "animerLesSiens", target: 0, filtre: { types: ["land"], notTypes: [] }, force: parseInt(m[1]!, 10), endurance: parseInt(m[2]!, 10) }], [JOUEUR]);
  if (/^until end of turn, you may play cards you own exiled with ~$/i.test(t)) return corps([{ type: "jouerLesLiees" }]);
  if (/^choose a card exiled with ~\. You may play that card this turn$/i.test(t)) return corps([{ type: "jouerLesLiees", une: true }]);

  // --- Blessures ---
  if (/^~ deals damage to target creature equal to the damage already dealt to it this turn$/i.test(t)) return corps([{ type: "blesserDuDejaSubi", target: 0 }], [{ label: "créature", permanent: { types: ["creature"], notTypes: [] } }]);
  if ((m = /^choose any target, then mill (\w+) cards\. ~ deals damage to that permanent or player equal to the greatest mana value among the milled cards$/i.exec(t))) {
    const debut = sien(`mill ${m[1]!} cards`);
    const vise = lu("~ deals 1 damage to any target");
    return debut && vise && corps([...debut, { type: "blesserPlusGrandeMeulee", target: 0 }], vise.targets);
  }
  if ((m = /^~ deals (\d+) damage to each player who doesn't have max speed$/i.exec(t))) return corps([{ type: "blesserSansVitesseMax", nombre: parseInt(m[1]!, 10) }]);

  // --- Mana (605.1a) ---
  if (/^for each colored mana symbol in the milled card's mana cost, add one mana of that color$/i.test(t)) return corps([{ type: "manaDeLaCarteDuCout" }]);
  if (/^for each color among monocolored permanents you control, add one mana of that color$/i.test(t)) return corps([{ type: "manaDesMonocolores" }]);
  if ((m = /^add an amount of \{([WUBRG])\} equal to the sacrificed creature's mana value$/i.exec(t))) return corps([{ type: "manaValeurSacrifiee", couleur: m[1]!.toUpperCase() }]);
  if (/^add one mana of any color\. ~ becomes that color until end of turn$/i.test(t)) return corps([{ type: "manaAny", count: 1 }, { type: "prendreCouleurDuMana" }]);

  // --- Déroulement ---
  if (/^if it's night, it becomes day\. Otherwise, it becomes night$/i.test(t)) return corps([{ type: "basculerJourNuit" }]);
  if ((m = /^(.+)\. If (.+?), repeat this process once$/i.exec(t))) {
    const debut = sien(m[1]!);
    const cond = parseStaticCondition(m[2]!);
    return debut && cond && corps([{ type: "repeterSiCondition", cond, effets: debut }]);
  }
  return null;
}
