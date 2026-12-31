import type { CastAltKind, ManaSpentCond } from "./effects-types-condition.js";
import { type Amount } from "./effects-types-quantites.js";
import { type ActivatedAbility } from "./activated.js";
import { parsePermanentFilterText, type PermanentFilter, type SpellEffects } from "./effects.js";
import { isCreatureSubtype, type StaticAbility, type StaticCondition } from "./statics.js";
import { enduranceHorsJeu, forceHorsJeu } from "./combat.js";
import { matchesPermanent } from "./effects-match.js";
import type { CardInstance, CardInstanceId, CastRecord, GameState, PlayerId } from "./types.js";
import { memeNomQue, nomsDeCarte } from "./statics-noms.js";
import { type CastFilter, type TriggerCondition, type Whose } from "./triggers-types.js";
import { whoseMatches } from "./triggers-conditions.js";
import { type Unless } from "./triggers-corps.js";
import { RE_CREATURE_KINDRED } from "./motifs-types.js";

export const CARD_TYPE_WORDS = ["artifact", "creature", "enchantment", "instant", "sorcery", "planeswalker", "battle", "kindred", "tribal"];

export const COLOR_WORDS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };


/** Lit « [your first] legendary spell from your hand » (après « you cast »). */
export function parseCastFilter(text: string): CastFilter | null {
  let t = text.trim();
  const f: CastFilter = { types: [], notTypes: [] };
  if (/^your commander$/i.test(t)) return { ...f, commander: true };
  // Danitha : « an Equipment spell or a spell that targets a creature you control » ; Rose Noble : deux descriptions complètes.
  const deux = /^(an? .+? spell) or (an? .+)$/i.exec(t);
  if (deux) {
    const a = parseCastFilter(deux[1]!);
    const b = parseCastFilter(deux[2]!);
    return a && b && [a, b].every((x) => x.nth === undefined && x.minNth === undefined) ? { ...f, anyOf: [a, b] } : null;
  }
  // Ichneumon Druid : « an instant spell other than the first instant spell that player casts each turn » ; Geralf : « a spell during your turn other than your first spell that turn ».
  const pasPremier = /^(an? (.+? )?spell) other than the first (.+? )?spell that player casts each turn$/i.exec(t);
  if (pasPremier && pasPremier[2] === pasPremier[3]) {
    const a = parseCastFilter(pasPremier[1]!);
    return a ? { ...a, minNth: 2 } : null;
  }
  const tonTour = /^(an? (?:.+? )?spell) during your turn other than your first spell that turn$/i.exec(t);
  if (tonTour) {
    const a = parseCastFilter(tonTour[1]!);
    return a ? { ...a, minNth: 2, casterTurn: true } : null;
  }
  const ord = /^(?:your|their|his or her|a) (first|second|third|fourth|fifth) (.+)$/i.exec(t);
  if (ord) {
    f.nth = ORDINALS[ord[1]!.toLowerCase()]!;
    t = ord[2]!;
  } else {
    const art = /^(?:an?|another) (.+)$/i.exec(t);
    if (!art) return null;
    t = art[1]!;
  }
  let perTurn = false;
  // « a spell other than your first spell each turn » (Nettlecyst's kin) : à partir du deuxième sort du tour.
  const autre = / other than (?:your|the|their) first spell (?:you cast |that player casts )?each turn$/i.exec(t);
  if (autre) {
    f.minNth = 2;
    t = t.slice(0, autre.index);
  }
  for (;;) {
    let m: RegExpExecArray | null;
    if ((m = / each turn$/i.exec(t))) perTurn = true;
    else if ((m = / during each opponent's turn$/i.exec(t))) f.opponentsTurn = true;
    else if ((m = / during your main phase$/i.exec(t))) f.mainPhase = true;
    else if ((m = / during their turn$/i.exec(t))) f.casterTurn = true;
    else if ((m = / during combat$/i.exec(t))) f.enCombat = true;
    else if ((m = / during each of your turns$/i.exec(t))) f.tonTour = true;
    // Quirion Dryad : « a spell that's white, blue, black, or red ».
    else if ((m = / that's ((?:(?:white|blue|black|red|green),? or )+(?:white|blue|black|red|green))$/i.exec(t))) f.colors = m[1]!.toLowerCase().split(/,? or /).map((k) => COLOR_WORDS[k]!);
    else if ((m = / that's exactly two colors$/i.exec(t))) f.nbCouleurs = 2;
    else if ((m = / with (power|toughness|power or toughness or mana value) (\d+(?: or \d+)*)$/i.exec(t))) f.chiffre = { de: / /.test(m[1]!) ? ["power", "toughness", "manaValue"] : [m[1]!.toLowerCase() as "power"], parmi: m[2]!.split(/\D+/).map(Number) };
    else if ((m = / with one or more (white|blue|black|red|green) mana symbols in its mana cost$/i.exec(t))) f.symbole = COLOR_WORDS[m[1]!.toLowerCase()]!;
    else if ((m = / with \{H\} in its mana cost$/i.exec(t))) f.symbole = "P";
    else if ((m = / that's one or more colors$/i.exec(t))) f.minCouleurs = 1;
    // Mimics de Coucheciel (Riverfall Mimic) : « a spell that's both blue and red ».
    else if ((m = / that's both (white|blue|black|red|green) and (white|blue|black|red|green)$/i.exec(t))) f.toutesCouleurs = [COLOR_WORDS[m[1]!.toLowerCase()]!, COLOR_WORDS[m[2]!.toLowerCase()]!];
    // Medomai's Prophecy : « a spell named X » (le nom choisi, écrit dans la capacité retardée).
    else if ((m = / named ([A-Z][^"]*)$/.exec(t))) f.named = m[1]!;
    // Silverquill Silencer : « a spell with the chosen name » (`chosenType` de la source).
    else if ((m = / with the chosen name$/i.exec(t))) f.nomChoisi = true;
    // Circle of Confinement : « … with the same name as a card exiled with ~ » (607.2a).
    else if ((m = / with the same name as (?:a card exiled with ~|one of the exiled cards|the exiled card)$/i.exec(t))) f.nomExile = true;
    else if ((m = / from (?:your|their) library$/i.exec(t))) f.zone = "library";
    else if ((m = / (?:with|that has) the same name as a card in (?:your|their) graveyard$/i.exec(t))) f.memeNomCimetiere = true;
    else if ((m = / with mana value less than (?:~|this creature)'s power$/i.exec(t))) f.moinsQueForce = true;
    else if ((m = / with mana value greater than the number of experience counters you have$/i.exec(t))) f.plusQueExperience = true;
    else if ((m = / of the chosen color$/i.exec(t))) f.chosenColor = true;
    else if ((m = / with power (\d+) or greater$/i.exec(t))) f.minPower = parseInt(m[1]!, 10);
    else if ((m = / with mana value equal to the number of ([a-z]+) counters on (?:~|it)$/i.exec(t))) f.manaValueCounters = m[1]!.toLowerCase();
    // Ivy : « that targets only a single creature other than ~ ».
    else if ((m = / other than ~$/i.exec(t)) && / that targets only a single /i.test(t)) f.cibleAutre = true;
    // Zevlor : « that targets only a single opponent or a single permanent an opponent controls ».
    else if ((m = / that targets only a single opponent or a single permanent an opponent controls$/i.exec(t))) {
      f.targets = { player: "opponent", filter: { types: [], notTypes: [], controller: "opponent" } };
      f.singleTarget = true;
    }
    else if ((m = / that targets only a single (.+)$/i.exec(t))) {
      const targets = parseCastTargets(`a ${m[1]!}`);
      if (!targets) return null;
      f.targets = targets;
      f.singleTarget = true;
    }
    else if ((m = / that targets (?:~|it)$/i.exec(t))) f.targetsSelf = true;
    else if ((m = / that targets only (?:~|it)$/i.exec(t))) f.targetsOnlySelf = true;
    else if ((m = / with a single target$/i.exec(t))) {
      f.targets = { any: true };
      f.singleTarget = true;
    }
    else if ((m = / with mana value (less than or )?equal to ~'s power$/i.exec(t))) f.forceSource = m[1] ? "le" : "eq";
    else if ((m = / that doesn't share a creature type with a creature you control or a creature card in your graveyard$/i.exec(t))) f.typeInedit = true;
    else if ((m = / of the chosen type$/i.exec(t))) f.chosenType = true;
    else if ((m = / that shares a creature type with (?:~|it)$/i.exec(t))) f.sharesType = true;
    else if ((m = / from (?:your|their) hand$/i.exec(t))) f.from = "hand";
    else if ((m = / from anywhere other than (?:your|their) hand$/i.exec(t))) f.from = "notHand";
    else if ((m = / from (?:your|a) graveyard$/i.exec(t))) f.zone = "graveyard";
    else if ((m = / from exile$/i.exec(t))) f.zone = "exile";
    // Don Andres, the Renegade : « a noncreature spell you don't own » (son propriétaire n'est pas le lanceur, 108.3).
    else if ((m = / (?:you|they) don't own$/i.exec(t))) f.notOwned = true;
    else if ((m = / (?:with|that has) (cascade|convoke|flash|flying|delve|improvise|affinity for artifacts|infect|mutate|doctor's companion)$/i.exec(t))) f.keyword = m[1]!.toLowerCase();
    else if ((m = / that has an Adventure$/i.exec(t))) f.adventure = true;
    else if ((m = / with one or more targets$/i.exec(t))) f.targets = { any: true };
    else if ((m = / that targets (.+)$/i.exec(t)) && !/^(?:~|it)$/i.test(m[1]!)) {
      const targets = parseCastTargets(m[1]!);
      if (!targets) return null;
      f.targets = targets;
    }
    else if ((m = / with mana value (\d+(?:(?:,| or|, or) \d+)+)$/i.exec(t))) f.manaValues = m[1]!.split(/\D+/).filter(Boolean).map(Number);
    else if ((m = / with mana value (\d+)$/i.exec(t))) f.manaValues = [parseInt(m[1]!, 10)];
    else if ((m = / with mana value (\d+) or greater$/i.exec(t))) f.minManaValue = parseInt(m[1]!, 10);
    else if ((m = / with mana value (\d+) or less$/i.exec(t))) f.maxManaValue = parseInt(m[1]!, 10);
    else if ((m = / with \{X\} in its mana cost$/i.exec(t))) f.hasX = true;
    else if ((m = / using teamwork$/i.exec(t))) f.teamwork = true;
    else break;
    t = t.slice(0, m.index);
  }
  if (f.nth !== undefined && !perTurn && !f.opponentsTurn && !f.casterTurn && !f.tonTour) return null;
  if (f.nth === undefined && (perTurn || f.opponentsTurn)) return null;
  const desc = /^(?:(.*) )?spell$/i.exec(t);
  if (!desc) return null;
  const words = (desc[1] ?? "").trim();
  if (!words) return f;
  // « instant or sorcery », « Aura or Equipment », « Spirit or Arcane » : une seule sorte de mot de chaque côté.
  const alts = words.replace(/, or /g, " or ").replace(/, /g, " or ").split(/ or /);
  if (alts.length > 1) {
    // « white or blue instant or sorcery », « multicolored instant or sorcery », « Adventure instant or sorcery », « Faerie or Wizard permanent », « red instant or sorcery ».
    if (alts.some((a) => /\s/.test(a))) {
      // Tawnos, the Toymaker : « a Beast or Bird creature spell » ; The Everforger : « an artifact creature or Equipment spell ».
      const genres = /^((?:[A-Z][a-z]+(?:, or |, | or ))+[A-Z][a-z]+) creature$/.exec(words);
      if (genres) return { ...f, types: ["creature"], subtypes: genres[1]!.split(/, or |, | or /) };
      // Brimaz : « a Phyrexian creature or artifact creature spell » : deux descriptions du même genre.
      const deuxGenres = /^([A-Z][a-z]+ creature) or (artifact creature)$/.exec(words);
      if (deuxGenres) return { ...f, anyOf: [parseCastFilter(`a ${deuxGenres[1]!} spell`)!, parseCastFilter(`a ${deuxGenres[2]!} spell`)!] };
      const artefact = /^artifact creature or ([A-Z][a-z]+)$/.exec(words);
      if (artefact) return { ...f, anyOf: [{ types: [], notTypes: [], tousTypes: ["artifact", "creature"] }, { types: [], notTypes: [], subtypes: [artefact[1]!] }] };
      const qualifie = /^((?:[a-z]+ or )?[a-z]+) (instant or sorcery)$/i.exec(words) ?? /^([A-Z][a-z]+ or [A-Z][a-z]+) (permanent)$/.exec(words);
      if (!qualifie) return null;
      const base = parseCastFilter(`a ${qualifie[2]} spell`);
      const plus = /^Adventure$/.test(qualifie[1]!) ? { ...f, adventure: true } : parseCastFilter(`a ${qualifie[1]} spell`);
      if (!base || !plus || plus.anyOf || plus.types.length > 0 || plus.notTypes.length > 0) return null;
      return { ...plus, ...f, types: base.types, notTypes: base.notTypes };
    }
    const low = alts.map((a) => a.toLowerCase());
    if (low.every((a) => CARD_TYPE_WORDS.includes(a))) f.types = low;
    else if (low.every((a) => a in COLOR_WORDS)) f.colors = low.map((a) => COLOR_WORDS[a]!);
    else if (alts.every((a) => /^[A-Z][a-z]+$/.test(a))) f.subtypes = alts;
    else {
      // Descriptions de sortes différentes (« instant, sorcery, or Wizard », « noncreature or Dragon ») : l'une ou l'autre.
      const each = alts.map((a) => parseCastFilter(`a ${a} spell`));
      if (each.some((x) => !x)) return null;
      f.anyOf = each as CastFilter[];
    }
    return f;
  }
  for (const word of words.split(/\s+/)) {
    const w = word.toLowerCase();
    if (w === "legendary") f.legendary = true;
    else if (w === "nonlegendary") f.notLegendary = true;
    else if (w === "monocolored") f.monocolored = true;
    else if (w === "historic") f.historic = true;
    else if (w === "multicolored") f.multicolored = true;
    else if (w === "colorless") f.colorless = true;
    else if (w in COLOR_WORDS) f.colors = [...(f.colors ?? []), COLOR_WORDS[w]!];
    else if (w.startsWith("non") && w.slice(3) in COLOR_WORDS) f.notColors = [...(f.notColors ?? []), COLOR_WORDS[w.slice(3)]!];
    else if (w === "kicked") f.kicked = true;
    // Sort de permanent (110.4b) : tout sort qui n'est ni un éphémère ni un rituel.
    else if (w === "permanent" && f.notTypes.length === 0) f.notTypes.push("instant", "sorcery");
    // Hors-la-loi (700.12) : Assassin, Mercenary, Pirate, Rogue, Warlock.
    else if (w === "outlaw" && !f.subtypes) f.subtypes = [...OUTLAWS];
    else if (w.startsWith("non") && CARD_TYPE_WORDS.includes(w.slice(3))) f.notTypes.push(w.slice(3));
    else if (w === "modal" && !f.modal) f.modal = true;
    else if (CARD_TYPE_WORDS.includes(w) && f.types.length === 0 && !f.tousTypes) f.types.push(w);
    // Lux Artillery : « an artifact creature spell » : les deux types à la fois.
    else if (w === "creature" && f.types.length === 1 && f.types[0] === "artifact") (f.tousTypes = ["artifact", "creature"]), (f.types = []);
    else if (/^[A-Z][a-z]+$/.test(word) && !f.subtypes) f.subtypes = [word];
    else return null;
  }
  // « white blue spell » n'existe pas : deux couleurs voudraient dire « les deux ».
  if ((f.colors?.length ?? 0) > 1) return null;
  return f;
}


const OUTLAWS = ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"];


/** Les cibles d'un sort lancé : « a creature you control », « an opponent or a creature an opponent controls », « a player ». */
function parseCastTargets(text: string): CastFilter["targets"] | null {
  const t = text.trim();
  const playerWord = (p: string): Whose | null => (/^(?:a player|player)$/i.test(p) ? "any" : /^(?:an )?opponent$/i.test(p) ? "opponent" : /^you$/i.test(p) ? "you" : null);
  // Tiller of Flesh : « one or more permanents » : au moins une cible de ce genre.
  const plusieurs = /^one or more (other )?(permanent|creature|artifact|land|enchantment)s( you control| an opponent controls| your opponents control)?$/i.exec(t);
  if (plusieurs) {
    const lu = parseCastTargets(`a ${plusieurs[2]!}${(plusieurs[3] ?? "").replace(/your opponents control/i, "an opponent controls")}`);
    return lu && plusieurs[1] ? { ...lu, autre: true } : lu;
  }
  const both = /^(an opponent|a player|you) or (.+)$/i.exec(t);
  if (both) {
    const player = playerWord(both[1]!);
    const rest = /^an? (.+)$/i.exec(both[2]!);
    const filter = rest ? parsePermanentFilterText(rest[1]!) : null;
    return player && filter ? { player, filter } : null;
  }
  const one = /^an? (.+)$/i.exec(t);
  if (!one) return null;
  if (/^(?:player|opponent)$/i.test(one[1]!)) return { player: playerWord(one[1]!)! };
  const filter = parsePermanentFilterText(one[1]!);
  return filter ? { filter } : null;
}


/** Ce qui se lit sur l'objet lancé lui-même (kicker, mot-clé, aventure, cibles), pour le filtre et chacune de ses variantes. */
export function castExtrasMatch(g: GameState, f: CastFilter, spellId: CardInstanceId, controllerId: PlayerId, source?: CardInstance): boolean {
  if (f.anyOf && !f.anyOf.some((x) => castExtrasMatch(g, x, spellId, controllerId, source))) return false;
  if (!f.kicked && !f.teamwork && !f.keyword && !f.adventure && !f.targets && !f.notOwned && !f.minPower && !f.commander && !f.memeNomCimetiere && !f.named && !f.nomChoisi && !f.nomExile && !f.chiffre && !f.symbole && !f.modal) return true;
  const spell = g.cards[spellId];
  const data = spell && g.cardData[spell.cardId];
  if (!spell || !data) return false;
  if (f.notOwned && spell.ownerId === controllerId) return false;
  // 201.2a : le nom de la face lancée ; une carte double porte aussi ses deux noms (709.4b).
  if (f.named && (data.faces?.[spell.faceIndex]?.name ?? data.name) !== f.named && data.name !== f.named) return false;
  if (f.nomChoisi || f.nomExile) {
    const nom = data.faces?.[spell.faceIndex]?.name ?? data.name;
    const porteur = source && (g.cards[source.instanceId] ?? source);
    if (f.nomChoisi && !memeNomQue(nom, porteur?.chosenType)) return false;
    // 607.2a : une des cartes exilées par cette source, encore en exil.
    if (f.nomExile && !(porteur && Object.values(g.cards).some((c) => c.zone === "exile" && (c.exiledWith === porteur.instanceId || c.instanceId === porteur.imprinted) && nomsDeCarte(g, c).some((n) => memeNomQue(n, nom))))) return false;
  }
  if (f.kicked && !spell.kicked) return false;
  if (f.teamwork && !(spell.extraPaid && /^Teamwork \d/m.test(data.faces?.[spell.faceIndex]?.oracleText ?? data.oracleText))) return false;
  if (f.commander && !(spell.isCommander && spell.ownerId === controllerId)) return false;
  // Dragonlord Kolaghan, Pyromancer Ascension : une carte du même nom dans le cimetière du lanceur (201.2a) ; le sort lui-même est sur la pile.
  if (f.memeNomCimetiere) {
    const nom = data.faces?.[spell.faceIndex]?.name ?? data.name;
    if (!(g.players[controllerId]?.zones.graveyard ?? []).some((id) => { const d = g.cards[id] && g.cardData[g.cards[id]!.cardId]; return d?.name === data.name || d?.faces?.[0]?.name === nom; })) return false;
  }
  // Force du sort sur la pile (208.2a : « * » lu par sa capacité de définition).
  if (f.minPower !== undefined && forceHorsJeu(g, spell) < f.minPower) return false;
  if (f.chiffre) {
    const { de, parmi } = f.chiffre;
    const creature = spell.faceDown || /\bCreature\b|\bVehicle\b|\bSpacecraft\b/.test(data.faces?.[spell.faceIndex]?.typeLine ?? data.typeLine);
    const lu = de.map((k) => (k === "manaValue" ? valeurDuSort(g, controllerId, spell) : !creature ? undefined : k === "power" ? forceHorsJeu(g, spell) : enduranceHorsJeu(g, spell)));
    if (!lu.some((n) => n !== undefined && parmi.includes(n))) return false;
  }
  // 107.4 : les symboles du coût imprimé de la face lancée (hybrides compris) ; un sort face cachée n'a pas de coût de mana (708.2a).
  if (f.symbole && !(symbolesDuCout(g, spell, f.symbole) > 0)) return false;
  if (f.modal && !(spell.modes?.chosen?.length || estModal(data.faces?.[spell.faceIndex]?.oracleText ?? data.oracleText))) return false;
  // Mot-clé imprimé, ou donné au sort (TARDIS : cascade, Rassilon : conspiration).
  if (f.keyword && !data.keywords.some((k) => k.toLowerCase() === f.keyword) && !(spell.spellGrants ?? []).some((k) => k.split(" ")[0]!.toLowerCase() === f.keyword)) return false;
  if (f.adventure && !data.faces?.some((face) => /\bAdventure\b/.test(face.typeLine))) return false;
  if (f.targets) {
    const targets = spell.targets ?? [];
    if (targets.length === 0 || (f.singleTarget && targets.length !== 1)) return false;
    if (!f.targets.any) {
      const want = f.targets;
      const ok = targets.some((t) => {
        if (t.kind === "player") return !!want.player && whoseMatches(g, want.player, controllerId, t.id);
        if (t.kind !== "card" || !want.filter || (want.autre && t.id === source?.instanceId)) return false;
        const target = g.cards[t.id];
        return !!target && target.zone === "battlefield" && matchesPermanent(g, target, want.filter, controllerId);
      });
      if (!ok) return false;
    }
  }
  return true;
}


const estModal = (texte: string): boolean => /\bchoose (?:one|two|three|four|five|up to \w+|one or more|one or both|any number|x)\b[^•]*•/is.test(texte);

/** Le nombre de symboles du coût de mana du sort qui contiennent cette lettre (« P » : phyrexian, 107.4f). */
export function symbolesDuCout(g: GameState, spell: CardInstance, lettre: string): number {
  if (spell.faceDown) return 0;
  const data = g.cardData[spell.cardId];
  return [...(data?.faces?.[spell.faceIndex]?.manaCost ?? data?.manaCost ?? "").matchAll(/\{([^}]+)\}/g)].filter((m) => m[1]!.toUpperCase().split("/").includes(lettre)).length;
}

/** La valeur de mana d'un sort lancé ce tour (X compris), sinon celle de la carte. */
function valeurDuSort(g: GameState, joueur: PlayerId, spell: CardInstance): number {
  const record = [g.players[joueur], ...Object.values(g.players)].flatMap((p) => p?.castHistory?.spells ?? []).find((r) => r.cardId === spell.instanceId);
  return record?.manaValue ?? (spell.faceDown ? 0 : (g.cardData[spell.cardId]?.manaValue ?? 0));
}


/** Le sort lancé correspond-il au filtre (sans compter le rang) ? */
/** Le nombre de types de carte (205.2a) d'une ligne de type. */
export const nombreDeTypes = (ligne: string): number => (ligne.split(/—|\/\//)[0]!.match(/\b(?:Artifact|Battle|Creature|Enchantment|Instant|Kindred|Tribal|Land|Planeswalker|Sorcery)\b/g) ?? []).length;

export function castFilterMatches(f: CastFilter, spell: CastRecord): boolean {
  if (f.anyOf && !f.anyOf.some((x) => castFilterMatches(x, spell))) return false;
  if (f.notColors && f.notColors.some((c) => spell.colors.includes(c))) return false;
  if (f.zone && spell.zone !== f.zone) return false;
  const type = spell.typeLine.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t}\\b`).test(type);
  if (f.types.length > 0 && !f.types.some(has)) return false;
  if (f.tousTypes && !f.tousTypes.every(has)) return false;
  if (f.notTypes.some(has)) return false;
  if (f.minTypes !== undefined && nombreDeTypes(spell.typeLine) < f.minTypes) return false;
  if (f.legendary && !has("legendary")) return false;
  if (f.notLegendary && has("legendary")) return false;
  if (f.monocolored && spell.colors.length !== 1) return false;
  if (f.toutesCouleurs && !f.toutesCouleurs.every((x) => spell.colors.includes(x))) return false;
  if (f.minCouleurs && spell.colors.length < f.minCouleurs) return false;
  if (f.nbCouleurs !== undefined && spell.colors.length !== f.nbCouleurs) return false;
  if (f.maxManaValue !== undefined && spell.manaValue > f.maxManaValue) return false;
  if (f.historic && !has("artifact") && !has("legendary") && !has("saga")) return false;
  if (f.colors && !f.colors.some((c) => spell.colors.includes(c))) return false;
  if (f.multicolored && spell.colors.length < 2) return false;
  if (f.colorless && spell.colors.length > 0) return false;
  if (f.subtypes) {
    const sub = (spell.typeLine.split("—")[1] ?? "").split("//")[0]!;
    const changeling = !!spell.changeling && RE_CREATURE_KINDRED.test(spell.typeLine);
    if (!f.subtypes.some((s) => new RegExp(`\\b${s}\\b`, "i").test(sub) || (changeling && isCreatureSubtype(s)))) return false;
  }
  if (f.minManaValue !== undefined && spell.manaValue < f.minManaValue) return false;
  if (f.manaValues && !f.manaValues.includes(spell.manaValue)) return false;
  if (f.from === "hand" && !spell.fromHand) return false;
  if (f.from === "notHand" && spell.fromHand) return false;
  if (f.hasX && !spell.hasX) return false;
  return true;
}


/** Couleurs d'un coût de mana (« {1}{W/U} » : blanc et bleu). */
export function colorsOfCost(cost: string): string[] {
  return ["W", "U", "B", "R", "G"].filter((c) => new RegExp(`\\{[^}]*${c}[^}]*\\}`).test(cost));
}


/** Valeur de mana d'un coût imprimé (X compte pour 0). */
export function manaValueOfCost(cost: string): number {
  let total = 0;
  for (const [, sym] of cost.matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(sym!)) total += parseInt(sym!, 10);
    else if (/^[XYZ]$/i.test(sym!)) continue;
    else if (/^2\//.test(sym!)) total += 2;
    else total += 1;
  }
  return total;
}


export interface TriggeredAbility {
  /** Texte de la capacité, tel qu'imprimé. */
  text: string;
  condition: TriggerCondition;
  effects: SpellEffects;
  /** « if ~ is untapped » : la capacité ne se déclenche que si la source est dégagée. */
  ifUntapped: boolean;
  /** Mana Vault : « if this artifact is tapped ». */
  ifTapped?: boolean;
  /** « You may … » : le contrôleur choisit à la résolution. */
  optional: boolean;
  /** « You may pay {1}. If you do, … » : le mana à payer pour accepter. */
  payMana?: string;
  /** Plafond du X de `payMana` : « where X is less than or equal to the amount of life you gained » ("event"), « X can't be greater than the amount of life you lost this turn ». Absent : X libre (107.3). */
  payMax?: Amount;
  /** « may pay 1 life. If they do, … » : les points de vie à payer pour accepter. */
  payLife?: number;
  /**
   * « … unless that player pays {1} », « sacrifice ~ unless you discard a card », entretien cumulatif :
   * le payeur peut payer pour empêcher l'effet. `perAge` : le coût est multiplié par les marqueurs d'âge.
   */
  unless?: Unless;
  /** « This ability triggers only once each turn. » */
  oncePerTurn?: boolean;
  /** Acrobatic Cheerleader : « This ability triggers only once. » */
  uneSeuleFois?: true;
  /** Terrasymbiosis : « Do this only once each turn » : l'effet n'a lieu qu'une fois par tour ; décliner le « you may » ne compte pas. */
  onceIfDone?: boolean;
  /** Deathmist Raptor : la capacité fonctionne depuis le cimetière (113.6) et non depuis le champ de bataille. */
  fromGraveyard?: boolean;
  /** Firemane Angel : « if ~ is in your graveyard or on the battlefield » : avec `fromGraveyard`, la capacité fonctionne aussi depuis le champ de bataille. */
  alsoOnBattlefield?: boolean;
  /** Cosima : cette capacité ne se déclenche que si la source est exilée (et les autres, que si elle est sur le champ de bataille). */
  exiledOnly?: boolean;
  /** Mirrodin Besieged : seulement si ce choix nommé a été fait en arrivant (`chosenType` de la source). */
  onlyChosen?: string;
  /** Condition vérifiée au déclenchement et à la résolution (« if an opponent controls more lands than you », Land Tax). */
  /** `noMonarch` : « if there is no monarch » ; `defenderMonarch` : « if that player is the monarch » (le joueur attaqué). */
  /** `controlsCommander` : « if you control your commander » (Lieutenant). */
  /** Condition « intervening if » : « if you control a creature with power 4 or greater » (Ornery Dilophosaur), vérifiée au déclenchement ; l'effet la revérifie à la résolution (603.4). */
  ifControls?: { filter: PermanentFilter; atLeast: number; another?: boolean };
  /**
   * Bloodchief Ascension : « if an opponent lost 2 or more life this turn » (`opponentLostLife`), « if this enchantment has three or more quest counters on it » (`selfCounters`).
   * Vérifiée au déclenchement et à la résolution (603.4).
   */
  ifState?: { /** Norn's Decree : « if one or more players being attacked are poisoned ». */ attackedPoisoned?: boolean; /** Carpet of Flowers : « if you haven't added mana with this ability this turn » (la source n'a pas encore ajouté de mana ce tour, au déclenchement et à la résolution). */ noManaAddedThisTurn?: boolean; /** Wakka : « if a counter was put on ~ this turn » (la source a reçu des marqueurs ce tour, au déclenchement et à la résolution). */ selfCounterThisTurn?: boolean; /** Délire, seuil, « you've gained 3 or more life this turn » : toute condition lue par `parseStaticCondition`, vérifiée au déclenchement et à la résolution (603.4). */ condition?: StaticCondition; opponentLostLife?: number; selfCounters?: { kind: string; atLeast: number }; castNoncreature?: boolean; /** Eshki Dragonclaw : « if you've cast both a creature spell and a noncreature spell this turn ». */ castBoth?: boolean; /** Young Hero Role : « if its toughness is 3 or less » (la source, au déclenchement et à la résolution). */ selfStat?: { stat: "power" | "toughness"; max?: number; min?: number }; /** Écho : le permanent est passé sous votre contrôle depuis le début de votre dernier entretien. */ echoDue?: boolean; /** Ancient Cellarspawn : le sort de l'événement a coûté moins de mana que sa valeur de mana. */ castUnderpaid?: boolean; /** Liberator, Urza's Battlethopter : « if the amount of mana spent to cast that spell is greater than ~'s power » (la force de la source, au déclenchement et à la résolution). */ castSpentOverPower?: true | /** Incrément : la force ou l'endurance. */ "ouEndurance"; /** Évolution (702.100a) : la créature arrivée a une force ou une endurance plus grande que la source. */ evolve?: boolean; /** Vitesse maximale (702.179f). */ maxSpeed?: boolean; /** Animate Dead : « if it's on the battlefield » (la source n'a pas quitté le champ de bataille). */ selfOnBattlefield?: boolean; /** Renommée : la source n'est pas encore renommée. */ notRenowned?: boolean; /** Captain Marvel, Apex Avenger : « if it's not a Kree » (la carte de l'événement n'a pas ce type de créature). */ eventNotSubtype?: string; /** Avengers Assemble! : « if you attacked with a Hero this turn or a Hero entered the battlefield under your control this turn » (sous-types ; l'un ou l'autre). */ heroTurn?: { attacked?: string; entered?: string }; /** Kytheon : « if ~ and at least two other creatures attacked this combat » (créatures déclarées attaquantes, 508.1). */ selfAttackedWith?: number; /** Âme liée (702.95a) : « if you control both … and both are unpaired » (`self` : à l'arrivée de la source, il faut aussi une autre créature non appariée ; `event` : la créature arrivée et la source). */ soulbond?: "self" | "event"; /** Fusion (701.42) : « if you both own and control ~ and a creature named … ». */ meld?: { partner: string; partnerType: string } };
  /** Conditions lues par la relecture (`triggers-si.ts`) : « if Y » (au déclenchement et à la résolution, 603.4), « while Y » (au déclenchement seulement). */
  si?: import("./triggers-si.js").SiDeclencheur[];
  /** Une des lectures d'une capacité à deux événements (« enters or deals combat damage ») : un même événement ne la déclenche qu'une fois. */
  variante?: true;
  /**
   * Persistance, Résurrection (702.79a, 702.93a) : « if it had no -1/-1 counters on it » : la créature morte n'avait aucun marqueur
   * de cette sorte (dernière information connue). Vérifiée au déclenchement ; à la résolution, l'information connue est la même (603.4, 603.10a).
   */
  ifNoCounters?: string;
  /** Otherworldly Escort : « When this creature dies, if it's not a Spirit » (sous-types en partant, 603.10a). */
  ifDiedNotSubtype?: string;
  /** Jason Bright : « if its power was different from its base power » (la créature morte). */
  ifPowerChanged?: boolean;
  /** « if it had counters on it » (Host of the Hereafter, Buzzard-Wasp Colony) : la créature morte avait au moins un marqueur (dernière information connue). */
  ifHadCounters?: boolean;
  /** Slurrk, Reyhan : « if it had a +1/+1 counter on it » : au moins un marqueur de cette sorte (dernière information connue). */
  ifHadCounterKind?: string;
  /** Cass, Hand of Vengeance : « if it was enchanted or equipped » (au moins une Aura ou un Équipement attaché en mourant). */
  ifWasAttached?: boolean;
  /** Kicker (702.33d) : « When ~ enters, if it was kicked, … » : seulement si le permanent a été lancé avec son kicker (vérifié au déclenchement, 603.4). */
  ifKicked?: boolean;
  /** « When ~ enters, if evidence was collected, … » : le coût supplémentaire facultatif du sort a été payé (603.4). */
  ifExtra?: true;
  /** Plusieurs kickers (702.33b) : « if it was kicked with its {W} kicker ». */
  ifKickedWith?: string;
  /** « if it was kicked twice » : au moins autant de paiements du kicker. */
  ifKickedTimes?: number;
  /** « When ~ enters, if {B}{B} was spent to cast it, … » (cycle des Incarnations) : au moins ces symboles de mana dépensés pour le lancer (« BB »). */
  ifManaSpent?: string;
  /** « Whenever you cast a spell, if mana from a Treasure was spent to cast it » (Smaug), « When ~ enters, if mana from a Treasure was spent to cast it » (Marut) : intervening if sur le mana dépensé, par sorte de source (603.4). */
  ifManaSpentCond?: ManaSpentCond;
  /** Plaxmanta, Court Hussar : « sacrifice it unless {G} was spent to cast it » : la capacité ne se déclenche que si ce mana n'a PAS été dépensé pour le lancer. */
  ifManaNotSpent?: string;
  /** Boromir, Warden of the Tower : « Whenever an opponent casts a spell, if no mana was spent to cast it, … » : aucun mana dépensé pour le sort de l'événement. */
  ifEventNoMana?: boolean;
  /** Boreal Outrider : « if {S} of any of that spell's colors was spent to cast it » : du mana de neige d'une couleur du sort de l'événement. */
  ifEventSnowColor?: boolean;
  /** « When this creature enters, if its surge cost was paid, … » (Reckless Bushwhacker). */
  ifCastAlt?: CastAltKind;
  /** Rocket-Powered Goblin Glider : « When this Equipment enters, if it was cast from your graveyard, … ». */
  ifCastFromGraveyard?: boolean;
  onlyIf?: "noSpellsLastTurn" | "twoSpellsLastTurn" | "opponentMoreLands" | "opponentMoreCreatures" | "opponentMoreLife" | "uniqueName" | "noMonarch" | "wasMonarchAtStart" | "defenderMonarch" | "controlsCommander" | "creatureDied" | "defenderMoreLands" | "greatestArtifact" | "defenderYou" | "opponentsSilent" | "eventPlayerMoreCreatures" | "eventPlayerMoreLands";
}


export interface PermanentAbilities {
  triggers: TriggeredAbility[];
  /** Capacités activées dont le coût est compris (leurs effets peuvent l'être en partie). */
  activated: ActivatedAbility[];
  statics: StaticAbility[];
  /** Lignes que le moteur ne sait pas gérer. */
  unknown: string[];
}
