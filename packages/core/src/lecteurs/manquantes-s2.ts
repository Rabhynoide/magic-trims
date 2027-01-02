/**
 * Cartes Commander manquantes, lot S2 (rang EDHREC 1384 à 8836) : ce que les autres lecteurs ne lisaient pas.
 *
 * Comme `manquantes-s1.ts` : relecture d'un texte resté non lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/manquantes-s2.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpS2 } from "../effects-types-effets-45.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpS2): Effect => ({ type: "manquantesS2", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? (parseInt(mot, 10) || 0);

/** Des phrases lues l'une après l'autre (au plus une avec des cibles, qui doit être la première à en avoir). */
function suite(lire: Lire, ...phrases: string[]): SpellEffects | null {
  const parties = phrases.map((p) => lire(p));
  if (!parties.every(complet)) return null;
  const avecCibles = parties.filter((p) => p.targets.length > 0);
  if (avecCibles.length > 1) return null;
  return lu(parties.flatMap((p) => p.effects), avecCibles[0]?.targets ?? []);
}

const joueur: TargetSpec = { label: "joueur", player: true };
const cimetierePermanents = (label: string, plus: Partial<NonNullable<TargetSpec["graveyard"]>> = {}): TargetSpec => ({
  label,
  graveyard: { types: ["creature", "artifact", "enchantment", "land", "planeswalker", "battle"], whose: "you", ...plus },
});

/** « Airbend … » : l'exil puis la permission de le relancer pour {2}. */
function airbend(lire: Lire, cible: string): SpellEffects | null {
  const exil = lire(`Exile ${cible}.`);
  const modele = lire("Airbend up to one target creature.").effects.find((e) => e.type === "permissionExil");
  return complet(exil) && modele ? lu([...exil.effects, modele], exil.targets) : null;
}

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Stargaze.
  [/^Look at twice X cards from the top of your library\. Put X cards from among them into your hand and the rest into your graveyard\. You lose X life\.$/i, (_m, lire) => {
    const r = lire("You lose X life.");
    return complet(r) ? lu([lot({ op: "regarderDoubleX" }), ...r.effects]) : null;
  }],
  // Brought Back.
  [/^Choose up to two target permanent cards in your graveyard that were put there from the battlefield this turn\. Return them to the battlefield tapped\.$/i, () => {
    const t = { ...cimetierePermanents("carte de permanent mise au cimetière ce tour", { fromBattlefieldThisTurn: true }), upTo: true, distinct: true };
    return lu([{ type: "fromGraveyard", target: 0, to: "battlefield", tapped: true }, { type: "fromGraveyard", target: 1, to: "battlefield", tapped: true }], [t, t]);
  }],
  // Cosmic Rebirth.
  [/^Choose target permanent card in your graveyard\. If it has mana value (\d+) or less, you may put it onto the battlefield\. If you don't put it onto the battlefield, put it into your hand\.$/i, (m) =>
    lu([lot({ op: "renaitreOuReprendre", cible: 0, max: parseInt(m[1]!, 10) })], [cimetierePermanents("carte de permanent de ton cimetière")])],
  // Swallowed by Leviathan.
  [/^Choose target spell\. Surveil (\d+), then counter the chosen spell unless its controller pays (\{1\} for each card in your graveyard)\.$/i, (m, lire) => {
    const a = lire(`Surveil ${m[1]!}.`);
    const b = lire(`Counter target spell unless its controller pays ${m[2]!}.`);
    return complet(a) && complet(b) ? lu([...a.effects, ...b.effects], b.targets) : null;
  }],
  // Command the Dreadhorde.
  [/^Choose any number of target creature and\/or planeswalker cards in graveyards\. ~ deals damage to you equal to the total mana value of those cards\. Put them onto the battlefield under your control\.$/i, () =>
    lu([lot({ op: "armeeDesMorts" })], [{ label: "carte de créature ou de planeswalker d'un cimetière", anyNumber: true, upTo: true, graveyard: { types: ["creature", "planeswalker"], whose: "any" } }])],
  // Officious Interrogation.
  [/^Choose any number of target players\. Investigate X times, where X is the total number of creatures those players control\.$/i, () =>
    lu([lot({ op: "enqueterParCreatures" })], [{ ...joueur, anyNumber: true, upTo: true, distinct: true }])],
  // Mutinous Massacre.
  [/^(Choose odd or even\. Destroy each creature with mana value of the chosen quality\.) Then (gain control of all creatures until end of turn\. Untap them\. They gain haste until end of turn\.)$/i, (m, lire) =>
    suite(lire, m[1]!, majuscule(m[2]!))],
  // Settle the Wreckage.
  [/^Exile all attacking creatures target player controls\. That player may search their library for that many basic land cards, put those cards onto the battlefield tapped, then shuffle\.$/i, () =>
    lu([lot({ op: "exilerAttaquantsEtTerrains", cible: 0 })], [joueur])],
  // Turnabout.
  [/^Choose artifact, creature, or land\. Tap all untapped permanents of the chosen type target player controls, or untap all tapped permanents of that type that player controls\.$/i, (_m, lire) => {
    const choix = [["artifacts", "Engager les artefacts", "Tap all untapped"], ["creatures", "Engager les créatures", "Tap all untapped"], ["lands", "Engager les terrains", "Tap all untapped"], ["artifacts", "Dégager les artefacts", "Untap all tapped"], ["creatures", "Dégager les créatures", "Untap all tapped"], ["lands", "Dégager les terrains", "Untap all tapped"]] as const;
    const lus = choix.map(([quoi, label, verbe]) => ({ label, r: lire(`${verbe} ${quoi} target player controls.`) }));
    if (!lus.every((c) => complet(c.r))) return null;
    return lu([{ type: "choixDuJoueur", who: "you", options: lus.map((c) => ({ label: c.label, effets: c.r.effects })) }], lus[0]!.r.targets);
  }],
  // Chance for Glory.
  [/^(Creatures you control gain indestructible\.) (Take an extra turn after this one\. At the beginning of that turn's end step, you lose the game\.)$/i, (m, lire) => suite(lire, m[1]!, m[2]!)],
  // The Ring Goes South.
  [/^(The Ring tempts you\.) Then reveal cards from the top of your library until you reveal X land cards, where X is the number of legendary creatures you control\. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "revelerTerrainsLegendaires" })]) : null;
  }],
  // Turntimber Symbiosis.
  [/^Look at the top (\w+) cards of your library\. You may put a creature card from among them onto the battlefield\. If that card has mana value (\d+) or less, it enters with (\w+) additional \+1\/\+1 counters on it\. Put the rest on the bottom of your library in a random order\.$/i, (m) =>
    lu([lot({ op: "symbiose", n: nombre(m[1]!), max: parseInt(m[2]!, 10), bonus: nombre(m[3]!) })])],
  // Rowan's Grim Search.
  [/^If (?:~|this spell) was bargained, (look at the top four cards of your library), then (put up to two of them back on top of your library in any order and the rest into your graveyard\.)$/i, (m, lire) => {
    const a = lire(`${majuscule(m[1]!)}. ${majuscule(m[2]!)}`);
    return complet(a) ? lu([lot({ op: "siMarchande", effets: a.effects })]) : null;
  }],
  // Scheming Symmetry.
  [/^Choose two target players\. Each of them searches their library for a card, then shuffles and puts that card on top\.$/i, (_m, lire) => {
    const r = lire("Search your library for a card, then shuffle and put that card on top.");
    const e = r.effects.find((x) => x.type === "search");
    if (!complet(r) || !e) return null;
    return lu([0, 1].map((i) => ({ ...e, who: { target: i } }) as Effect), [{ ...joueur, distinct: true }, { ...joueur, distinct: true, otherThanPrevious: true }]);
  }],
  // Winnowing.
  [/^For each player, you choose a creature that player controls\. Then each player sacrifices all other creatures they control that don't share a creature type with the chosen creature they control\.$/i, () => lu([lot({ op: "ecremer" })])],
  // Soulfire Eruption.
  [/^Choose any number of target creatures, planeswalkers, and\/or players\. For each of them, exile the top card of your library, then ~ deals damage equal to that card's mana value to that permanent or player\. You may play the exiled cards until the end of your next turn\.$/i, () =>
    lu([lot({ op: "eruption" })], [{ label: "créature, planeswalker ou joueur", anyNumber: true, upTo: true, distinct: true, player: true, permanent: { types: ["creature", "planeswalker"], notTypes: [] } }])],
  // Glen Elendra's Answer.
  [/^Counter all spells your opponents control and all abilities your opponents control\. Create a 1\/1 blue and black Faerie creature token with flying for each spell and ability countered this way\.$/i, () => lu([lot({ op: "contrerTout" })])],
  // Search for Blex.
  [/^Look at the top (\w+) cards of your library\. You may put any number of them into your hand and the rest into your graveyard\. You lose (\d+) life for each card you put into your hand this way\.$/i, (m) =>
    lu([lot({ op: "chercherAuPrix", n: nombre(m[1]!), pv: parseInt(m[2]!, 10) })])],
  // Olórin's Searing Light.
  [/^Each opponent exiles a creature with the greatest power among creatures that player controls\. Spell mastery [—-] If there are two or more instant and\/or sorcery cards in your graveyard, ~ deals damage to each opponent equal to the power of the creature they exiled\.$/i, () => lu([lot({ op: "lumiereFulgurante" })])],
  // Doomsday.
  [/^Search your library and graveyard for (\w+) cards and exile the rest\. Put the chosen cards on top of your library in any order\. (You lose half your life, rounded up\.)$/i, (m, lire) => {
    const r = lire(m[2]!);
    return complet(r) ? lu([lot({ op: "jugementDernier", n: nombre(m[1]!) }), ...r.effects]) : null;
  }],
  // Another Round.
  [/^Exile any number of creatures you control, then return them to the battlefield under their owner's control\. Then repeat this process X more times\.$/i, () => lu([lot({ op: "tourneeSupplementaire" })])],
  // Zoyowa's Justice.
  [/^The owner of target artifact or creature with mana value 1 or greater shuffles it into their library\. Then that player discovers X, where X is its mana value\.$/i, (_m, lire) => {
    const r = lire("The owner of target artifact or creature with mana value 1 or greater shuffles it into their library.");
    return complet(r) ? lu([lot({ op: "justiceDeZoyowa", cible: 0 })], r.targets) : null;
  }],
  // Avatar's Wrath : la créature choisie n'est pas une cible (choix à la résolution).
  [/^Choose up to one target creature, then airbend all other creatures\.$/i, (_m, lire) => {
    const r = lire("Exile up to one target creature.");
    return complet(r) ? lu([lot({ op: "airbendAutres", cible: 0 })], r.targets) : null;
  }],
  // Suspend.
  [/^(Exile target creature and put two time counters on it\.) If it doesn't have suspend, it gains suspend\.$/i, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) ? lu([...r.effects, lot({ op: "donnerSuspension", cible: 0 })], r.targets) : null;
  }],
  // Earthshape.
  [/^(Earthbend 3\.) Then each creature you control with power less than or equal to that land's power gains hexproof and indestructible until end of turn\. (You gain hexproof until end of turn\.)$/i, (m, lire) => {
    const a = lire(m[1]!);
    const b = lire(m[2]!);
    return complet(a) && complet(b) ? lu([...a.effects, lot({ op: "protegerSousForce", cible: 0 }), ...b.effects], a.targets) : null;
  }],
  // Kamahl's Will, premier mode.
  [/^Until end of turn, any number of target lands you control become 1\/1 Elemental creatures with vigilance, indestructible, and haste\. They're still lands\.$/i, () =>
    lu([lot({ op: "animerTerrains" })], [{ label: "terrain que tu contrôles", anyNumber: true, upTo: true, distinct: true, permanent: { types: ["land"], notTypes: [], controller: "you" } }])],
  // Kamahl's Will, second mode.
  [/^Choose target creature you don't control\. Each creature you control deals damage equal to its power to that creature\.$/i, (_m, lire) =>
    lire("Each creature you control deals damage equal to its power to target creature you don't control.")],
  // Appa.
  [/^airbend any number of other target nonland permanents you control\.$/i, (_m, lire) => airbend(lire, "any number of other target nonland permanents you control")],
  // Howlpack Piper.
  [/^You may put a creature card from your hand onto the battlefield\. If it's an? (\w+) or (\w+), untap ~\.$/i, (m) => lu([lot({ op: "poserPuisDegager", types: [m[1]!, m[2]!] })])],
  // Kellan Joins Up, Jace Reawakened.
  [/^You may exile a nonland card with mana value (\d+) or less from your hand\. If you do, it becomes plotted\.$/i, (m) => lu([lot({ op: "comploterDeMain", max: parseInt(m[1]!, 10) })])],
  // Vivien, +1.
  [/^(Create a 3\/3 green Beast creature token\.) Put your choice of a (\w+) counter, a (\w+) counter, or a (\w+) counter on it\.$/i, (m, lire) => {
    const variantes = [m[2]!, m[3]!, m[4]!].map((k) => ({ k, r: lire(`${m[1]!} Put a ${k} counter on it.`) }));
    const base = lire(m[1]!);
    if (!complet(base) || !variantes.every((v) => complet(v.r))) return null;
    const noms: Record<string, string> = { reach: "Portée", vigilance: "Vigilance", trample: "Piétinement" };
    return lu([...base.effects, { type: "choixDuJoueur", who: "you", options: variantes.map((v) => ({ label: noms[v.k.toLowerCase()] ?? v.k, effets: v.r.effects.slice(base.effects.length) })) }]);
  }],
  // Vivien, −2.
  [/^When you next cast a creature spell this turn, search your library for a creature card with lesser mana value, put it onto the battlefield, then shuffle\.$/i, () =>
    lu([{ type: "delayedTrigger", text: "Whenever you cast a creature spell, search your library for a creature card with lesser mana value, put it onto the battlefield, then shuffle.", once: true }])],
  [/^search your library for a creature card with lesser mana value, put it onto the battlefield, then shuffle\.$/i, () => lu([lot({ op: "creatureMoinsChere" })])],
  // Acererak.
  [/^for each opponent, you create a 2\/2 black Zombie creature token unless that player sacrifices a creature of their choice\.$/i, () => lu([lot({ op: "zombiesSaufSacrifice" })])],
  // Pact Weapon.
  [/^draw a card and reveal it\. The creature gets \+X\/\+X until end of turn and you lose X life, where X is that card's mana value\.$/i, () => lu([lot({ op: "armeDuPacte" })])],
  // Case of the Stashed Skeleton.
  [/^create a 2\/1 black Skeleton creature token and suspect it\.$/i, (_m, lire) => lire("Create a 2/1 black Skeleton creature token. Suspect it.")],
  // Outlaws' Merriment : le jeton est tiré au hasard parmi les trois.
  [/^choose one at random\. Create a red and white creature token with those characteristics\. • 3\/1 Human Warrior with trample and haste\. • 2\/1 Human Cleric with lifelink and haste\. • 1\/2 Human Rogue with haste and "When this token enters, it deals 1 damage to any target\."$/i, () => lu([lot({ op: "jetonAuHasard" })])],
  // Sonic.
  [/^put a \+1\/\+1 counter on each creature you control with flash or haste\.$/i, () => lu([lot({ op: "marqueurRapides" })])],
];

/** Le premier motif qui lit ce texte entier. */
function unMotif(t: string, lire: Lire): SpellEffects | null {
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (res) return res;
  }
  return null;
}

export function relireManquantesS2(oracleText: string, cardName: string, lireReste: Lire): SpellEffects | null {
  // Les phrases d'un motif sont lues comme un texte neuf : certaines ne le sont qu'en première lecture (« Creatures you control gain indestructible. »).
  const lire: Lire = (t) => parseSpellEffects(t, "~");
  if (/^•|\n•/.test(oracleText)) return null;
  const propre = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "").trim();
  const entier = unMotif(propre.replace(/\s+/g, " "), lire);
  if (entier) return entier;
  // Les autres lignes (coût, mot-clé, autre effet) sont lues à part et gardent leur place.
  const lignes = propre.split("\n").filter((l) => l.trim() !== "");
  if (lignes.length < 2) return null;
  for (let i = 0; i < lignes.length; i++) {
    const res = unMotif(lignes[i]!.trim(), lire);
    if (!res) continue;
    const parties = [lignes.slice(0, i), null, lignes.slice(i + 1)].map((p) => (p === null ? res : p.length === 0 ? null : lireReste(p.join("\n")))).filter((p) => p !== null);
    if (parties.some((p) => p.unknown.length > 0) || parties.filter((p) => p.targets.length > 0).length > 1) return null;
    return { ...res, effects: parties.flatMap((p) => p.effects), targets: parties.flatMap((p) => p.targets), unknown: [] };
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : seulement les motifs de ce module, lus sur le corps entier. */
export function corpsManquantesS2(texte: string): SpellEffects | null {
  const res = relireManquantesS2(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
