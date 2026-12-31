import { de } from "../francais";
import { type AltKeyword, type AltKeywordCost, type CardView, type GameView, type Target } from "@magic-trims/core";
import { ALT_KEYWORD_FR, ALT_KEYWORDS, altKeywordCosts, altKeywordError, altKeywordFromGraveyard } from "@magic-trims/core";
import { ciblesDeLActivateur, blitzDonne, reductionDeBlitz, kickerDonne, coutsDeLaPermission, colorsOfCost, manaValueOfCost, modesSelonCout, optionalCostOf, areTeammates, coutSupplementaireEnX, flashbackCompose, type AdditionalCost, printedAlternativeLine, flashTapNeeded, CHOOSABLE_CARD_TYPES, CREATURE_TYPES, kickerEffects, formatMana, hasX, parseSpellEffects, auraTarget, evokeOptions, chooseTypeOf, chooseOptionsOf, entersUntappedChoice, entersTappedForRad, grantedAltCosts, raccordPossible, spliceCost, libelleRaccord, aftermathFace, kickerInfo, parsePermanentFilterText, printedAdditionalCost, flashbackCost, grantedFlashbackCost, grantedRetrace, harmonizeCost, graveyardCounterCost, disturbCost, escapeGranted, escapeCost, keywordAltCost, warpCost, warpFromGraveyard, mutateTarget, casualtyPower, hasReadAhead, grantedSpellKeywords, morphInfo, flattenModes, giftEffects, modesAtCast, modesMax, mostCommonCreatureType, stateFromView, suggestPayment, sagaChapters, permanentLabel, libelleAltPart, altPartChoix, type AltPart, TERRAINS_DE_BASE_FR, type GameAction, type ManaSource } from "@magic-trims/core";
import { cardData, cardManaOptions, cardName, manaPickOptions } from "../cards";
import { storage } from "../storage";
import { ui, type MenuItem } from "../ui-store";
import { act, CARD_TYPE_FR, chooseMaitriseEau, chooseSacrifice, extraCostLabel, extraCostSpec, giftLabel } from "./commun";
import { emplacementsVue } from "./carte";

/**
 * Règles 601.2g-h : propose au joueur de choisir les sources de mana qu'il engage (proposition automatique
 * modifiable). `undefined` : paiement laissé au moteur ; `null` : annulé.
 */
export async function chooseManaSources(view: GameView, title: string, action: GameAction, excludeId?: string): Promise<ManaSource[] | undefined | null> {
  if (!storage.getManualMana()) return undefined;
  const plan = suggestPayment(stateFromView(view), view.viewerId, action);
  // Rien à engager (la réserve suffit) ou action refusée (le moteur dira pourquoi) : pas de choix à faire.
  if (!plan || plan.sources.length === 0) return undefined;
  const sources = (view.players[view.viewerId]?.zones.battlefield ?? [])
    .filter((c) => !c.hidden && !c.tapped && c.instanceId && c.instanceId !== excludeId)
    .map((c) => ({ cardId: c.instanceId!, name: cardName(view, c), options: manaPickOptions(view, c) }))
    .filter((s) => s.options.length > 0);
  const picked = await ui.chooseManaSources({ title, cost: plan.cost, sources, initial: plan.sources });
  if (picked === null) return null;
  return picked.length > 0 ? picked : undefined;
}

/** Les cartes à désigner pour une partie d'un coût alternatif composé : dans la main, le cimetière ou parmi ses permanents. */
function altPartSpec(part: AltPart, quoi = "coût alternatif"): Parameters<typeof ui.chooseCards>[2] {
  const label = `${libelleAltPart(part)} (${quoi})`;
  switch (part.kind) {
    case "exileHand":
    case "discard":
      return { label, hand: true, choice: true };
    case "exileGraveyard":
      return { label, graveyard: { types: part.type ? [part.type.toLowerCase()] : [], whose: "you" }, choice: true };
    case "sacrifice":
    case "bounce":
      return { label, permanent: { ...part.filter, controller: "you" }, choice: true };
    case "revealHand":
    case "life":
      return { label, hand: true, choice: true };
  }
}

/** « Engager pour {G} », un choix par sorte de mana que la carte peut produire. */
export function manaItems(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  if (!id) return [];
  const options = cardManaOptions(view, card);
  return options.map((mana, i) => ({
    label: `Engager pour ${formatMana(mana)}`,
    onClick: () => void act({ type: "tapForMana", cardId: id, ...(options.length > 1 ? { choice: i } : {}) }),
  }));
}

/** Les cartes choisies pour chaque coût supplémentaire (601.2b), ou « or pay {N} » à la place ; `null` si le joueur annule. */
async function chooseExtraCosts(view: GameView, title: string, name: string, id: string, costs: AdditionalCost[], x: number | undefined): Promise<{ cards?: string[]; mana?: boolean; option?: number }[] | null> {
  const out: { cards?: string[]; mana?: boolean; option?: number }[] = [];
  for (const cost of costs) {
    if (cost.orMana) {
      const pick = await ui.chooseModes(`${title} : coût supplémentaire`, [extraCostLabel(cost), `Payer ${cost.orMana} à la place`], 1, 1);
      if (!pick) return null;
      if (pick[0] === 1) {
        out.push({ mana: true });
        continue;
      }
    }
    // « A ou B » : le joueur choisit d'abord l'option payée (601.2b).
    let option: number | undefined;
    let paid: AdditionalCost = cost;
    if (cost.kind === "choice") {
      const pick = await ui.chooseModes(`${title} : coût supplémentaire`, cost.options.map(extraCostLabel), 1, 1);
      if (!pick) return null;
      option = pick[0]!;
      paid = cost.options[option]!;
    }
    if (paid.kind === "payMana" && paid.waterbend) {
      const engages = await chooseMaitriseEau(view, name, id, paid.mana, x);
      if (!engages) return null;
      out.push({ cards: engages, ...(option !== undefined ? { option } : {}) });
      continue;
    }
    const spec = extraCostSpec(paid);
    // Preuves et collaboration : au moins une carte, le total (valeur de mana, force) est vérifié par le moteur.
    const libre = paid.kind === "collectEvidence" || paid.kind === "tapPower";
    // Flétrir X : une seule créature reçoit tous les marqueurs ; X = 0 : personne ; preuves X = 0 : rien à exiler.
    const times = paid.kind === "blight" ? (paid.count === "X" && !x ? 0 : 1) : paid.kind === "collectEvidence" ? (paid.count === "targetsMv" ? 0 : 1) : libre ? 1 : "count" in paid ? (paid.count === "X" ? x ?? 0 : paid.count === "any" ? 0 : paid.count ?? 1) : 1;
    // « Any number of » : de zéro à tous les permanents.
    const cards = spec ? await ui.chooseCards(name, id, spec, times, libre || ("count" in paid && paid.count === "any") ? 99 : times) : [];
    if (!cards) return null;
    out.push({ cards, ...(option !== undefined ? { option } : {}) });
  }
  return out;
}

/** Rétrospective (flashback), perturbation (disturb) et échappée (escape) : lancer la carte depuis le cimetière. */
export function graveyardCastItems(view: GameView, card: CardView): MenuItem[] {
  const id = card.instanceId;
  const data = cardData(view, card);
  if (!id || !data) return [];
  const state = stateFromView(view);
  const name = cardName(view, card);
  const cast = (kind: "flashback" | "disturb" | "escape" | "discard" | "aftermath" | "counters" | "harmonize", face: number, n = 0, grantedCost = false) => async () => {
    const faceData = data.faces?.[face] ?? data;
    const parsed = /\b(Instant|Sorcery)\b/.test(faceData.typeLine) ? parseSpellEffects(faceData.oracleText, faceData.name ?? data.name) : null;
    // Devil's Play ({X} dans le coût), Conflagrate (« Discard X cards ») : X d'abord, puis les coûts de la rétrospective autres que du mana (702.34a).
    const composed = kind === "flashback" && !grantedCost ? flashbackCompose(faceData.oracleText) : null;
    const manaCost = kind === "flashback" ? (grantedCost ? null : flashbackCost(data, 0)) ?? faceData.manaCost ?? "" : kind === "harmonize" ? harmonizeCost(data, 0) ?? "" : kind === "disturb" ? disturbCost(data) ?? "" : faceData.manaCost ?? data.manaCost;
    let x: number | undefined;
    if (hasX(manaCost) || coutSupplementaireEnX(composed?.extra)) {
      const value = await ui.askNumber(`${name} : valeur de X`, 1, 0);
      if (value === null) return;
      x = value;
    }
    // Lunar Hatchling : l'échappée demande aussi d'exiler un terrain que tu contrôles.
    const enPlus = composed?.extra ?? (kind === "escape" ? escapeCost(data, 0)?.extra : undefined);
    const extraCosts = enPlus ? await chooseExtraCosts(view, name, name, id, enPlus, x) : [];
    if (!extraCosts) return;
    let targets: Target[] | undefined;
    if (parsed && ciblesDeLActivateur(parsed.targets).length > 0) {
      const chosen = await ui.chooseTargets(name, id, emplacementsVue(view, ciblesDeLActivateur(parsed.targets)));
      if (!chosen) return;
      targets = chosen;
    }
    let escapeExile: string[] | undefined;
    if (kind === "escape") {
      const chosen = await ui.chooseCards(name, id, { label: "autre carte de ton cimetière à exiler", graveyard: { types: [], whose: "you" }, choice: true }, n, n);
      if (!chosen) return;
      escapeExile = chosen;
    }
    // Harmonie (702.180) : une créature dégagée à engager (facultatif) réduit le coût de sa force.
    let tapCost: string | undefined;
    if (kind === "harmonize") {
      const chosen = await ui.chooseCards(name, id, { label: "créature dégagée à engager pour réduire le coût (harmonie, facultatif)", permanent: { types: ["creature"], notTypes: [], controller: "you", state: "untapped" }, choice: true }, 0, 1);
      if (!chosen) return;
      tapCost = chosen[0];
    }
    // Dragon Man : la carte de la main défaussée en coût supplémentaire.
    let discardCost: string | undefined;
    if (kind === "discard") {
      const chosen = await ui.chooseTargets(name, id, [{ label: "carte de ta main à défausser", hand: true, choice: true }]);
      if (!chosen) return;
      discardCost = chosen[0]!.id;
    }
    const action: GameAction = { type: "castSpell", cardId: id, graveyardCast: kind, ...(grantedCost ? { grantedCost } : {}), ...(x !== undefined ? { x } : {}), ...(extraCosts.length > 0 ? { extraCosts } : {}), ...(targets ? { targets } : {}), ...(escapeExile ? { escapeExile } : {}), ...(discardCost ? { discardCost } : {}), ...(tapCost ? { tapCost } : {}) };
    const payWith = await chooseManaSources(view, `Payer ${name}`, action, id);
    if (payWith === null) return;
    void act(payWith ? { ...action, payWith } : action);
  };
  const items: MenuItem[] = [];
  const flashback = flashbackCost(data, 0);
  const extraFlashback = flashbackCompose(data.faces?.[0]?.oracleText ?? data.oracleText)?.extra.map(extraCostLabel).join(", ");
  if (flashback) items.push({ label: `Lancer ${name} en rétrospective ${flashback}${extraFlashback ? ` (${extraFlashback})` : ""}`, onClick: cast("flashback", 0) });
  // Snapcaster Mage, Past in Flames, Lier : rétrospective donnée, au coût de mana de la carte, en plus de l'imprimée s'il y en a une.
  const granted = card.hidden ? null : grantedFlashbackCost(state, state.cards[id] ?? card);
  if (granted && granted !== flashback) items.push({ label: `Lancer ${name} en rétrospective ${granted}`, onClick: cast("flashback", 0, 0, !!flashback) });
  const after = aftermathFace(data);
  if (after !== null) items.push({ label: `Lancer ${data.faces![after]!.name} depuis le cimetière (après-coup) ${data.faces![after]!.manaCost ?? ""}`, onClick: cast("aftermath", after) });
  const harmony = harmonizeCost(data, 0);
  if (harmony) items.push({ label: `Lancer ${name} en harmonie ${harmony}`, onClick: cast("harmonize", 0) });
  const disturb = disturbCost(data);
  if (disturb) items.push({ label: `Lancer ${name} en perturbation ${disturb}`, onClick: cast("disturb", 1) });
  const gyText = data.faces?.[0]?.oracleText ?? data.oracleText;
  if (/^You may cast this card from your graveyard by discarding a card in addition to paying its other costs\.?$/im.test(gyText)) {
    items.push({ label: `Lancer ${name} depuis le cimetière (défausser une carte)`, onClick: cast("discard", 0) });
  } else if (/^Jump-start\b/m.test(gyText) || (!card.hidden && card.jumpStartTurn === view.turn.number)) {
    items.push({ label: `Lancer ${name} avec saut (jump-start : défausser une carte)`, onClick: cast("discard", 0) });
  } else if (/^Retrace\b/m.test(gyText) || (!card.hidden && grantedRetrace(state, state.cards[id] ?? card))) {
    items.push({ label: `Lancer ${name} avec retracer (défausser une carte de terrain)`, onClick: cast("discard", 0) });
  }
  // Quilled Greatwurm : depuis le cimetière en retirant des marqueurs parmi ses créatures (choisis au lancement).
  const counterCost = graveyardCounterCost(data);
  if (counterCost) items.push({ label: `Lancer ${name} depuis le cimetière (retirer ${counterCost} marqueurs parmi tes créatures)`, onClick: cast("counters", 0) });
  const printedEscape = escapeCost(data, 0);
  const escape = printedEscape ? null : escapeGranted(state, view.viewerId, data.faces?.[0]?.typeLine ?? data.typeLine);
  if (printedEscape) items.push({ label: `Lancer ${name} avec échappée (${[printedEscape.mana, ...(printedEscape.extra ?? []).map(extraCostLabel)].join(", ")} et ${printedEscape.n} autres cartes exilées)`, onClick: cast("escape", 0, printedEscape.n) });
  // Desdemona : échappée donnée à cette carte jusqu'à la fin du tour.
  else if (!card.hidden && card.escapeGrant?.turn === view.turn.number) {
    items.push({ label: `Lancer ${name} avec échappée (${data.faces?.[0]?.manaCost ?? data.manaCost} et ${card.escapeGrant.exile} autres cartes exilées)`, onClick: cast("escape", 0, card.escapeGrant.exile) });
    return items;
  }
  if (escape && !/\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine)) {
    items.push({ label: `Lancer ${name} avec échappée (${data.faces?.[0]?.manaCost ?? data.manaCost} et ${escape} autres cartes exilées)`, onClick: cast("escape", 0, escape) });
  }
  return items;
}

/**
 * Jouer la carte avec les règles : « Jouer » pour un terrain, « Lancer » pour
 * un sort (une entrée par face jouable d'une carte scindée ou modale).
 * `seulementMotCle` : seulement les lancers pour sneak, mayhem, freerunning ou web-slinging (carte de son cimetière).
 */
export function playItems(view: GameView, card: CardView, topPayLife?: boolean, onlyFace?: number, seulementMotCle?: boolean): MenuItem[] {
  const id = card.instanceId;
  const data = cardData(view, card);
  if (!id || !data) return [];
  const faces = data.faces && data.faces.length > 1 ? data.faces : null;
  // Nom affiché dans la langue du client si la traduction est connue (anglais en repli).
  const entries: { face: number | undefined; name: string; oracleName: string; typeLine: string; manaCost: string; fuse?: true }[] = (faces ?? [{ name: data.name, typeLine: data.typeLine, manaCost: data.manaCost }]).map((f, i) => ({
    face: faces ? i : undefined,
    // Le texte Oracle (anglais) cite la carte par son nom anglais : c'est lui qu'il faut donner à la lecture, pas le nom traduit.
    oracleName: f.name,
    name: (faces ? data.localized?.faces?.[i]?.name : data.localized?.name) ?? f.name,
    typeLine: f.typeLine ?? data.typeLine,
    manaCost: f.manaCost || (faces ? "" : data.manaCost),
  }));
  // Fusion (702.102) : depuis la main, une entrée de plus pour lancer les deux moitiés ensemble (coût total).
  const inHand = view.players[view.viewerId]?.zones.hand.some((c) => c.instanceId === id) ?? false;
  if (faces && faces.length === 2 && inHand && faces.every((f) => /^Fuse\b/m.test(f.oracleText ?? ""))) {
    entries.push({ face: undefined, name: data.name, oracleName: data.name, typeLine: faces[0]!.typeLine ?? data.typeLine, manaCost: faces.map((f) => f.manaCost ?? "").join(""), fuse: true });
  }
  // Les dos des cartes à transformer ne se lancent pas : seulement les faces avec un coût, ou des terrains.
  // Haldan : « cast noncreature spells from among cards you exiled » : pas les faces de créature.
  const enExil = stateFromView(view).cards[id];
  const sansCreature = enExil?.zone === "exile" && !!enExil.castPermission?.nonCreature;
  return entries
    .filter((f) => !sansCreature || !/\bCreature\b/.test(f.typeLine))
    .filter((f, i) => i === 0 || f.manaCost || /\bLand\b/.test(f.typeLine))
    .filter((f) => onlyFace === undefined || (f.face ?? 0) === onlyFace)
    .flatMap((f): MenuItem[] => {
      const face = f.fuse ? { fuse: true as const } : f.face !== undefined ? { face: f.face } : {};
      // « As ~ enters, choose a creature type » : demandé en jouant la carte.
      const askType = async (): Promise<string | null | undefined> => {
        const what = chooseTypeOf(data, f.face ?? 0);
        if (!what) return undefined;
        if (what === "option") {
          const options = chooseOptionsOf(data, f.face ?? 0) ?? [];
          return ui.askChoice("Choix à l'arrivée", options.map((o) => ({ value: o, ...((TERRAINS_DE_BASE_FR[o] ?? CARD_TYPE_FR[o.toLowerCase()]) ? { label: TERRAINS_DE_BASE_FR[o] ?? CARD_TYPE_FR[o.toLowerCase()]! } : {}) })), options[0]);
        }
        if (what === "color") {
          // Terrains « Thriving » : « choose a color other than red » (seules les couleurs permises sont proposées).
          const allowed = chooseOptionsOf(data, f.face ?? 0);
          const colors = [{ value: "W", label: "Blanc" }, { value: "U", label: "Bleu" }, { value: "B", label: "Noir" }, { value: "R", label: "Rouge" }, { value: "G", label: "Vert" }].filter((c) => !allowed || allowed.includes(c.value));
          return ui.askChoice("Couleur choisie", colors, colors.some((c) => c.value === "G") ? "G" : colors[0]!.value);
        }
        // « As ~ enters, choose a card name » : demandé par le moteur à l'arrivée (614.12), pas en lançant la carte.
        if (what === "name") return undefined;
        if (what === "card") return ui.askChoice("Type de carte choisi", CHOOSABLE_CARD_TYPES.map((t) => ({ value: t, label: CARD_TYPE_FR[t] ?? t })), "creature");
        return ui.askChoice("Type de créature choisi", CREATURE_TYPES.map((t) => ({ value: t })), mostCommonCreatureType(stateFromView(view), view.viewerId));
      };
      if (/\bLand\b/.test(f.typeLine)) {
        const play = (untap: boolean) => async () => {
          const chosenType = await askType();
          if (chosenType === null) return;
          void act({ type: "playLand", cardId: id, ...face, ...(chosenType ? { chosenType } : {}), ...(untap ? { untap } : {}) });
        };
        // « You may reveal an Elemental card / pay 2 life. If you don't, it enters tapped. »
        const state = stateFromView(view);
        const instance = state?.cards[id];
        const offer = state && instance ? entersUntappedChoice(state, view.viewerId, instance, f.face ?? 0) : null;
        if (offer) {
          const how = offer.life ? `payer ${offer.life} PV` : `révéler une carte ${offer.reveal}`;
          return [
            { label: `Jouer ${f.name} dégagé (${how})`, disabled: !offer.possible, onClick: play(true) },
            { label: `Jouer ${f.name} engagé`, onClick: play(false) },
          ];
        }
        // Mariposa Military Base : « You may have this land enter tapped. If you do, you get two rad counters. »
        const rad = state && instance ? entersTappedForRad(state.cardData[instance.cardId], f.face ?? 0) : undefined;
        if (rad) {
          return [
            { label: `Jouer ${f.name}`, onClick: play(false) },
            { label: `Jouer ${f.name} engagé (recevoir ${rad} marqueurs de radiation)`, onClick: play(true) },
          ];
        }
        return [{ label: `Jouer ${f.name}`, onClick: play(false) }];
      }
      // Victime et conspiration : imprimées ou données par un permanent (Ashad, the Lone Cyberman ; Rassilon, the War President).
      const grantState = stateFromView(view);
      const grantCard = grantState?.cards[id];
      const history = grantState?.players[view.viewerId]?.castHistory;
      const spellGrants = grantState && grantCard ? grantedSpellKeywords(grantState, view.viewerId, f.typeLine, grantCard.zone, history?.turn === grantState.turn.number ? history.spells : [], { colorless: colorsOfCost(f.manaCost ?? "").length === 0 && data.colors.length === 0, manaValue: manaValueOfCost(f.manaCost ?? ""), colors: data.faces?.[f.face ?? 0] ? colorsOfCost(f.manaCost ?? "") : data.colors, oracleText: data.faces?.[f.face ?? 0]?.oracleText ?? data.oracleText, commandant: !!grantCard.isCommander }) : [];
      // Ian Chesterton, Threefold Signal (réplique), Zinnia (rejeton).
      const kickDonne = kickerDonne(spellGrants, f.manaCost ?? "");
      const grantedCasualty = spellGrants.map((k) => /^Casualty (\d+)$/.exec(k)).find(Boolean);
      const offeringQuality = /^([A-Za-z]+) offering\b/im.exec(data.faces?.[f.face ?? 0]?.oracleText ?? data.oracleText)?.[1];
      const casualtyN = casualtyPower(data, f.face ?? 0) ?? (grantedCasualty ? parseInt(grantedCasualty[1]!, 10) : null);
      const cast = (alternative: boolean, evoke?: true | "granted", exileColor?: string, kicked?: boolean | "multi" | "casualty" | "conspire" | "offering" | number[], castAlt?: "dash" | "blitz" | "spectacle" | "surge" | "mutate" | "prototype" | "emerge" | "prowl" | "bestow" | "warp" | "impending" | AltKeyword, promise?: boolean, grantedAlt?: "free" | "life" | { cost: "mana" | "energy"; par: string }, motCle?: { cout: AltKeywordCost; rang: number }, payOptional?: boolean, blitzOffert?: true) => async () => {
          let x: number | undefined;
          // Kicker {X} (Verdeloth) : X se choisit aussi quand seul le kicker en contient un.
          const kickX = kicked === true && hasX(kickerInfo(data, f.face ?? 0)?.mana ?? "");
          // Shoals : X est la valeur de mana de la carte exilée, déduite plus bas.
          const shoal = alternative && !!exileColor && /mana value X from your hand rather than pay/i.test((faces ? faces[f.face ?? 0]?.oracleText : data.oracleText) ?? "");
          // Sournoiserie, course libre… : le X du coût payé (107.3b : sans X dans ce coût, X vaut 0).
          if ((hasX(motCle ? motCle.cout.mana : f.manaCost) && !shoal && !grantedAlt) || kickX) {
            const value = await ui.askNumber(`${cardName(view, card)} : valeur de X`, 1, 0);
            if (value === null) return;
            x = value;
          }
          // Les cibles des effets que le moteur applique (quand l'hôte fait respecter les règles).
          const faceData = faces ? faces[f.face ?? 0] : data;
          // Raccord (splice onto Arcane) : les cartes de la main dont le texte s'ajoute au sort.
          const splice: string[] = [];
          // Un raccord payé en cartes (Veil of Secrecy) : les cartes désignées, envoyées à la fin de `altPay`.
          const splicePay: string[] = [];
          let spellText = f.fuse
            ? faces!.map((h) => (h.oracleText ?? "").split("\n").filter((l) => !/^Fuse\b/i.test(l)).join("\n").replaceAll(h.name, data.name)).join("\n")
            : (faceData?.oracleText ?? data.oracleText);
          if (/\b(?:Arcane|Instant|Sorcery)\b/.test(f.typeLine)) {
            const hand = view.players[view.viewerId]?.zones.hand ?? [];
            for (const c of hand) {
              const d = c.instanceId && c.instanceId !== id ? cardData(view, c) : undefined;
              const cost = spliceCost(d);
              if (!d || !cost || !c.instanceId || !raccordPossible(cost, f.typeLine)) continue;
              if (!confirm(`Raccorder ${cardName(view, c)} (${libelleRaccord(cost)}) à ${f.name} ?`)) continue;
              for (const part of cost.parts) {
                const n = altPartChoix(part);
                if (n === 0) continue;
                const chosen = await ui.chooseCards(cardName(view, c), id, altPartSpec(part, "raccord"), n, n);
                if (!chosen) return;
                splicePay.push(...chosen);
              }
              splice.push(c.instanceId);
              spellText += "\n" + d.oracleText.split("\n").filter((l) => !/^Splice onto \w/i.test(l)).join("\n").replaceAll(d.name, f.oracleName);
            }
          }
          const parsed =
            /\b(Instant|Sorcery)\b/.test(f.typeLine)
              ? parseSpellEffects(spellText, f.oracleName, { alternative })
              : printedAlternativeLine(spellText)
                ? parseSpellEffects(printedAlternativeLine(spellText)!, f.oracleName, { alternative })
                : null;
          // Toxic Deluge : X PV payés en coût supplémentaire.
          if (parsed?.payLifeX && x === undefined) {
            const value = await ui.askNumber(`${cardName(view, card)} : valeur de X (PV à payer)`, 1, 0);
            if (value === null) return;
            x = value;
          }
          // Modes avec des cibles (Ashling's Command), un coût (Spree) ou un commandant (Akroma's Will) : choisis d'abord, leurs cibles suivent.
          let modes: number[] | undefined;
          if (parsed?.modes && modesAtCast(parsed)) {
            const withCommander = view.players[view.viewerId]?.zones.battlefield.some((c) => !c.hidden && c.isCommander) ?? false;
            // Collaboration : « choose both instead » : le coût facultatif payé impose tous les modes, sans choix.
            const spec = modesSelonCout(parsed.modes, !!payOptional);
            const picked = spec !== parsed.modes ? spec.list.map((_, i) => i) : await ui.chooseModes(`Modes ${de(f.name)}`, spec.list.map((m) => m.label), spec.min, modesMax(spec, withCommander, !!kicked), spec.repeat);
            if (!picked) return;
            modes = picked;
          }
          // Cadeau (702.174) : l'adversaire à qui il est promis ; les cibles de « If the gift was promised » ne se choisissent que dans ce cas.
          let gift: string | undefined;
          if (promise) {
            const foes = Object.values(view.players).filter((p) => !areTeammates(view, p.id, view.viewerId) && !p.hasConceded);
            if (foes.length === 1) gift = foes[0]!.id;
            else if (foes.length > 1) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "adversaire à qui promettre le cadeau", player: true, opponent: true, choice: true }]);
              if (!chosen) return;
              gift = chosen[0]!.id;
            }
          }
          const flat = parsed && modes ? flattenModes(parsed, modes) : parsed;
          const effects = flat ? giftEffects(flat, gift !== undefined) : flat;
          // Coût supplémentaire : la créature à sacrifier (Village Rites…).
          let sacrifice: string | undefined;
          const altSacrifice = alternative ? effects?.alternativeSacrifice : undefined;
          if (effects?.sacrifice || altSacrifice) {
            const chosen = await chooseSacrifice(cardName(view, card), id, (altSacrifice ?? effects?.sacrifice)!);
            if (!chosen) return;
            sacrifice = chosen;
          }
          // Kicker (702.33) : combien de fois (multikicker), et le permanent à sacrifier ou à engager pour un kicker autre qu'en mana.
          const kickInfo = kicked && kicked !== "casualty" && kicked !== "conspire" && kicked !== "offering" && !Array.isArray(kicked) ? (kickerInfo(data, f.face ?? 0) ?? kickDonne) : null;
          // Victime (casualty N) : la créature de force N ou plus à sacrifier (le sort est copié).
          let casualty: string | undefined;
          if (kicked === "casualty") {
            const chosen = await chooseSacrifice(cardName(view, card), id, { types: ["creature"], notTypes: [], controller: "you", minPower: casualtyN ?? 0 });
            if (!chosen) return;
            casualty = chosen;
          }
          // Offrande (702.48) : le permanent de la qualité voulue à sacrifier ; le sort peut alors se lancer à vitesse d'éphémère.
          let offering: string | undefined;
          if (kicked === "offering") {
            const filtre = parsePermanentFilterText(`${offeringQuality ?? ""} you control`);
            const chosen = await chooseSacrifice(cardName(view, card), id, filtre ?? { types: [], notTypes: [], controller: "you" });
            if (!chosen) return;
            offering = chosen;
          }
          let kickCount: number | undefined;
          if (kicked === "multi") {
            const value = await ui.askNumber(kickInfo?.squad ? "Combien de fois payer l'escouade ?" : "Combien de fois payer le multikicker ?");
            if (value === null) return;
            kickCount = value;
          }
          if (kickInfo?.sacrifice && !effects?.sacrifice) {
            const filter = parsePermanentFilterText(kickInfo.sacrifice);
            if (!filter) return;
            const chosen = await chooseSacrifice(cardName(view, card), id, { ...filter, controller: "you" });
            if (!chosen) return;
            sacrifice = chosen;
          }
          // Coût supplémentaire : le permanent dégagé à engager (New Blood, Kicker—Tap an untapped Vampire you control).
          let tapCost: string | undefined;
          const tapFilter = effects?.tapCost ?? (kickInfo?.tap && !kickInfo.replicate ? parsePermanentFilterText(kickInfo.tap) : null);
          // Réplique « Tap an untapped Dalek you control » (Exterminate!) : un permanent différent à engager par paiement.
          const replicateTap: string[] = [];
          const replicateFilter = kickInfo?.replicate && kickInfo.tap ? parsePermanentFilterText(kickInfo.tap) : null;
          if (replicateFilter) {
            const chosen = await ui.chooseCards(cardName(view, card), id, { label: `${permanentLabel(replicateFilter)} dégagé(e) à engager`, permanent: { ...replicateFilter, controller: "you", state: "untapped" }, choice: true }, kickCount ?? 1, kickCount ?? 1);
            if (!chosen) return;
            replicateTap.push(...chosen);
          }
          // Escouade à coût en cartes (702.157a) : les cartes de la main à défausser ou du cimetière à exiler, pour chaque paiement.
          const squadCards: string[] = [];
          const squadPer = kickInfo?.squad ? (kickInfo.discard ?? kickInfo.exileGraveyard ?? 0) : 0;
          if (squadPer > 0) {
            const total = squadPer * (kickCount ?? 1);
            const chosen = await ui.chooseCards(cardName(view, card), id, kickInfo?.discard ? { label: "carte de ta main à défausser (escouade)", hand: true, choice: true } : { label: "carte de ton cimetière à exiler (escouade)", graveyard: { types: [], whose: "you" }, choice: true }, total, total);
            if (!chosen) return;
            squadCards.push(...chosen);
          }
          // Conspiration (702.78a) : deux créatures dégagées que l'on contrôle qui partagent une couleur avec le sort.
          const conspire: string[] = [];
          if (kicked === "conspire") {
            const chosen = await ui.chooseCards(cardName(view, card), id, { label: "créature de sa couleur à engager pour la conspiration", permanent: { types: ["creature"], notTypes: [], controller: "you", state: "untapped" }, choice: true }, 2, 2);
            if (!chosen) return;
            conspire.push(...chosen);
          }
          if (tapFilter) {
            const chosen = await chooseSacrifice(cardName(view, card), id, { ...tapFilter, controller: "you" }, "engager");
            if (!chosen) return;
            tapCost = chosen;
          }
          // Coûts supplémentaires (Makeshift Mauler, Deprive, Spark Harvest…) : les cartes à choisir pour chacun, ou « or pay {N} » à la place.
          // Immoral Bargain : « sacrifice X creatures » : X est annoncé en lançant le sort (107.3a).
          const facultatif = payOptional ? optionalCostOf(faceData?.oracleText ?? data.oracleText, f.typeLine, f.oracleName) : null;
          // Falco Spara, Squee, Dubious Monarch : les coûts que demande la permission de lancer la carte hors de la main.
          const permise = stateFromView(view).cards[id];
          const additionalCosts = [...(effects?.additionalCosts ?? printedAdditionalCost(spellText)?.additional ?? []), ...(kicked === true ? kickInfo?.extra ?? [] : []), ...(permise ? coutsDeLaPermission(stateFromView(view), permise, view.viewerId, f.face ?? 0) : []), ...(payOptional && facultatif ? [facultatif.cost] : [])];
          if (coutSupplementaireEnX(additionalCosts) && x === undefined) {
            const value = await ui.askNumber(`${cardName(view, card)} : valeur de X (coût supplémentaire)`, 1, 0);
            if (value === null) return;
            x = value;
          }
          const extraCosts = await chooseExtraCosts(view, f.name, cardName(view, card), id, additionalCosts, x);
          if (!extraCosts) return;
          // Sephara : coût alternatif « payer {W} et engager quatre créatures dégagées » : les permanents à engager.
          const altTap: string[] = [];
          if (alternative && effects?.alternativeTap) {
            const { filter, count } = effects.alternativeTap;
            const chosen = await ui.chooseCards(cardName(view, card), id, { label: `${permanentLabel(filter)} dégagé(e) à engager (coût alternatif)`, permanent: { ...filter, state: "untapped" }, choice: true }, count, count);
            if (!chosen) return;
            altTap.push(...chosen);
          }
          // Escalade (702.120) : une créature dégagée à engager par mode choisi au-delà du premier.
          const escalateTap: string[] = [];
          if (parsed?.escalate?.tap && modes && modes.length > 1) {
            const need = modes.length - 1;
            const chosen = await ui.chooseCards(cardName(view, card), id, { label: `${permanentLabel(parsed.escalate.tap)} dégagé(e) à engager`, permanent: { ...parsed.escalate.tap, state: "untapped" }, choice: true }, need, need);
            if (!chosen) return;
            escalateTap.push(...chosen);
          }
          let targets: Target[] | undefined;
          // Kicker (702.33g) : les cibles d'une partie qui n'a lieu que si le sort est kické (ou seulement s'il ne l'est pas) en dépendent.
          const kickOptions = Array.isArray(kicked) ? kickerInfo(data, f.face ?? 0)?.options : undefined;
          const kickedNow = !!kicked && kicked !== "casualty" && kicked !== "conspire" && kicked !== "offering";
          const aimed = effects ? kickerEffects(effects, { extraPaid: !!payOptional, kicked: kickedNow, kickCount: kickedNow ? kickCount ?? (Array.isArray(kicked) ? kicked.length : 1) : 0, ...(kickOptions && Array.isArray(kicked) ? { kickedWith: kicked.flatMap((i) => (kickOptions[i] ? [kickOptions[i]!] : [])) } : {}) }) : effects;
          if (aimed && aimed.targets.length > 0) {
            const chosen = await ui.chooseTargets(cardName(view, card), id, emplacementsVue(view, ciblesDeLActivateur(aimed.targets)));
            if (!chosen) return;
            targets = chosen;
          }
          // Évocation « Exile a green card from your hand » : la carte à exiler.
          let evokeExile: string | undefined;
          if (exileColor) {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "carte de ta main à exiler (de la bonne couleur)", hand: true, choice: true }]);
            if (!chosen) return;
            evokeExile = chosen[0]!.id;
            if (shoal) {
              const exiled = view.players[view.viewerId]?.zones.hand.find((c) => c.instanceId === evokeExile);
              x = (exiled ? cardData(view, exiled)?.manaValue : undefined) ?? 0;
            }
          }
          // Coût alternatif composé (Gush, Sunscour, Snag, Fireblast…) : les cartes qui paient chaque partie, dans l'ordre.
          const altPay: string[] = [];
          const partiesDues = motCle?.cout.parts ?? (alternative ? effects?.alternativeParts : undefined);
          if (partiesDues) {
            for (const part of partiesDues) {
              const n = altPartChoix(part);
              if (n === 0) continue;
              const chosen = await ui.chooseCards(cardName(view, card), id, altPartSpec(part), n, n);
              if (!chosen) return;
              altPay.push(...chosen);
            }
          }
          // Invigorate : l'adversaire qui gagne les PV du coût alternatif.
          let lifeOpponent: string | undefined;
          if (alternative && effects?.alternativeOpponentLife) {
            const foes = Object.values(view.players).filter((p) => !areTeammates(view, p.id, view.viewerId) && !p.hasConceded);
            if (foes.length > 1) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: `adversaire qui gagne ${effects.alternativeOpponentLife} PV`, player: true, opponent: true, choice: true }]);
              if (!chosen) return;
              lifeOpponent = chosen[0]!.id;
            }
          }
          const chosenType = await askType();
          if (chosenType === null) return;
          // Bataille : son contrôleur choisit l'adversaire qui la protège.
          let protector: string | undefined;
          if (/\bBattle\b/.test(f.typeLine)) {
            const foes = Object.values(view.players).filter((p) => !areTeammates(view, p.id, view.viewerId) && !p.hasConceded);
            if (foes.length === 1) protector = foes[0]!.id;
            else if (foes.length > 1) {
              const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "adversaire qui protège la bataille", player: true, opponent: true, choice: true }]);
              if (!chosen) return;
              protector = chosen[0]!.id;
            }
          }
          // Saga avec lecture anticipée : le chapitre de départ.
          let chapter: number | undefined;
          const chapters = sagaChapters(data, f.face ?? 0);
          if (chapters > 0 && (grantState ? hasReadAhead(grantState, view.viewerId, faceData?.oracleText ?? data.oracleText) : /\bRead ahead\b/i.test(faceData?.oracleText ?? data.oracleText))) {
            const value = await ui.askNumber(`Lecture anticipée : chapitre de départ (1 à ${chapters})`, 1, 1, chapters);
            if (value === null) return;
            chapter = value;
          }
          // Improvise : les artefacts engagés pour payer le coût générique.
          const improvise: string[] = [];
          const grantedImprovise = view.players[view.viewerId]?.nextSpellGrants?.turn === view.turn.number && view.players[view.viewerId]!.nextSpellGrants!.grants.includes("Improvise") || spellGrants.includes("Improvise");
          if (grantedImprovise || /^Improvise\b/m.test(faceData?.oracleText ?? data.oracleText)) {
            const mine = view.players[view.viewerId]?.zones.battlefield.filter((c) => !c.hidden && !c.tapped && /\bArtifact\b/.test((cardData(view, c)?.typeLine ?? ""))).length ?? 0;
            if (mine > 0) {
              const n = await ui.askNumber(`Improvise : combien d'artefacts engager (0 à ${mine}) ?`, 0, 0, mine);
              if (n === null) return;
              const chosen = await ui.chooseCards(cardName(view, card), id, { label: "artefact à engager", permanent: { types: ["artifact"], notTypes: [], controller: "you", state: "untapped" }, choice: true }, n, n);
              if (!chosen) return;
              improvise.push(...chosen);
            }
          }
          // Fouille (delve) : les cartes de son cimetière exilées pour payer {1} chacune.
          const delve: string[] = [];
          if (spellGrants.includes("Delve") || /^Delve\b/m.test(faceData?.oracleText ?? data.oracleText)) {
            const mine = (view.players[view.viewerId]?.zones.graveyard ?? []).filter((c) => c.instanceId !== id).length;
            // Une seule fenêtre : de 0 à toutes les cartes de son cimetière, cochées puis validées d'un coup.
            if (mine > 0) {
              const chosen = await ui.chooseCards(cardName(view, card), id, { label: "carte de ton cimetière à exiler (fouille)", graveyard: { types: [], whose: "you" }, choice: true }, 0, mine);
              if (!chosen) return;
              delve.push(...chosen);
            }
          }
          // Gorex : « you may exile any number of creature cards from your graveyard. This spell costs {2} less … » : les cartes exilées en coût additionnel.
          const exileCost: string[] = [];
          const exileCostMatch = /you may exile any number of ([a-z]+) cards from your graveyard\. This spell costs \{\d+\} less to cast for each card exiled this way/i.exec(faceData?.oracleText ?? data.oracleText);
          if (exileCostMatch) {
            const type = exileCostMatch[1]!.toLowerCase();
            const mine = (view.players[view.viewerId]?.zones.graveyard ?? []).filter((c) => c.instanceId !== id && new RegExp(`\\b${type}\\b`, "i").test(cardData(view, c)?.typeLine ?? "")).length;
            if (mine > 0) {
              const chosen = await ui.chooseCards(cardName(view, card), id, { label: `carte de ${type} de ton cimetière à exiler (coût additionnel)`, graveyard: { types: [type], whose: "you" }, choice: true }, 0, mine);
              if (!chosen) return;
              exileCost.push(...chosen);
            }
          }
          // Convoke : les créatures engagées pour payer {1} ou un mana de leur couleur.
          const convoke: string[] = [];
          if ((/^Convoke\b/m.test(faceData?.oracleText ?? data.oracleText) || spellGrants.includes("Convoke"))) {
            const mine = view.players[view.viewerId]?.zones.battlefield.filter((c) => !c.hidden && !c.tapped && /\bCreature\b/.test(cardData(view, c)?.typeLine ?? "")).length ?? 0;
            if (mine > 0) {
              const n = await ui.askNumber(`Convoke : combien de créatures engager (0 à ${mine}) ?`, 0, 0, mine);
              if (n === null) return;
              const chosen = await ui.chooseCards(cardName(view, card), id, { label: "créature à engager", permanent: { types: ["creature"], notTypes: [], controller: "you", state: "untapped" }, choice: true }, n, n);
              if (!chosen) return;
              convoke.push(...chosen);
            }
          }
          // Une aura : ce qu'elle va enchanter.
          const aura = !effects ? auraTarget(f.typeLine, faceData?.oracleText ?? data.oracleText) : null;
          if (aura?.permanent || aura?.player || aura?.graveyard) {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [aura]);
            if (!chosen) return;
            targets = chosen;
          }
          // Aide (assist) : la part payée par le joueur qui l'a proposée.
          let assist: { playerId: string; amount: number } | undefined;
          const offer = view.players[view.viewerId]?.assistOffer;
          if (offer && offer.turn === view.turn.number && /^Assist\b/m.test(faceData?.oracleText ?? data.oracleText)) {
            const n = await ui.askNumber(`Aide ${de(view.players[offer.from]?.name ?? "?")} : combien de mana générique lui faire payer (0 à ${offer.amount}) ?`, offer.amount, 0, offer.amount);
            if (n === null) return;
            if (n > 0) assist = { playerId: offer.from, amount: n };
          }
          // Émergence : la créature à sacrifier (le coût baisse de sa valeur de mana).
          if (castAlt === "emerge") {
            const chosen = await chooseSacrifice(cardName(view, card), id, { types: ["creature"], notTypes: [], controller: "you" });
            if (!chosen) return;
            sacrifice = chosen;
          }
          // Grâce : la créature à enchanter.
          if (castAlt === "bestow") {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [{ label: "créature à enchanter", permanent: { types: ["creature"], notTypes: [] } }]);
            if (!chosen) return;
            targets = chosen;
          }
          // Mutation : la créature non-Humain (qu'on possède) sur laquelle muter.
          if (castAlt === "mutate") {
            const chosen = await ui.chooseTargets(cardName(view, card), id, [mutateTarget()]);
            if (!chosen) return;
            targets = chosen;
          }
          // Tegwyll's Scouring hors vitesse de rituel : les créatures volantes à engager pour le lancer comme s'il avait le flash.
          const etatFlash = stateFromView(view);
          const flash = etatFlash.cards[id] ? flashTapNeeded(etatFlash, view.viewerId, etatFlash.cards[id]!, face.face ?? 0) : null;
          let flashTap: string[] | undefined;
          if (flash) {
            const chosen = await ui.chooseCards(cardName(view, card), id, { label: `${permanentLabel(flash.filter)} dégagée(s) à engager (flash)`, permanent: { ...flash.filter, controller: "you", state: "untapped" }, choice: true }, flash.count, flash.count);
            if (!chosen) return;
            flashTap = chosen;
          }
          const castAction: GameAction = {
            type: "castSpell",
            cardId: id,
            ...face,
            ...(x !== undefined ? { x } : {}),
            ...(targets ? { targets } : {}),
            ...(sacrifice ? { sacrifice } : {}),
            ...(tapCost ? { tapCost } : {}),
            ...(extraCosts.length > 0 ? { extraCosts } : {}),
            ...(altTap.length > 0 ? { altTap } : {}),
            ...(flashTap ? { flashTap } : {}),
            ...(altPay.length + splicePay.length > 0 ? { altPay: [...altPay, ...splicePay] } : {}),
            ...(escalateTap.length > 0 ? { escalateTap } : {}),
            ...(alternative ? { alternative } : {}),
            ...(castAlt ? { castAlt } : {}),
            ...(blitzOffert ? { grantedCost: true } : {}),
            ...(motCle && motCle.rang > 0 ? { grantedCost: true } : {}),
            ...(assist ? { assist } : {}),
            ...(splice.length > 0 ? { splice } : {}),
            ...(chapter !== undefined ? { chapter } : {}),
            ...(evoke ? { evoke } : {}),
            ...(kicked && kicked !== "casualty" && kicked !== "conspire" && kicked !== "offering" && !Array.isArray(kicked) ? { kicked: true } : {}),
            ...(replicateTap.length > 0 ? { replicateTap } : {}),
            ...(squadCards.length > 0 ? { squadCards } : {}),
            ...(conspire.length > 0 ? { conspire } : {}),
            ...(Array.isArray(kicked) ? { kickers: kicked } : {}),
            ...(casualty ? { casualty } : {}),
            ...(offering ? { offering } : {}),
            ...(kickCount ? { kickCount } : {}),
            ...(gift ? { gift } : {}),
            ...(payOptional ? { payOptional } : {}),
            ...(evokeExile ? { evokeExile } : {}),
            ...(lifeOpponent ? { lifeOpponent } : {}),
            ...(topPayLife ? { topPayLife } : {}),
            ...(typeof grantedAlt === "object" ? { grantedAlt: grantedAlt.cost, grantedBy: grantedAlt.par } : grantedAlt ? { grantedAlt } : {}),
            ...(chosenType ? { chosenType } : {}),
            ...(protector ? { protector } : {}),
            ...(modes ? { modes } : {}),
            ...(improvise.length > 0 ? { improvise } : {}),
            ...(delve.length > 0 ? { delve } : {}),
            ...(exileCost.length > 0 ? { exileCost } : {}),
            ...(convoke.length > 0 ? { convoke } : {}),
          };
          const payWith = await chooseManaSources(view, `Payer ${f.name}`, castAction, id);
          if (payWith === null) return;
          void act(payWith ? { ...castAction, payWith } : castAction);
      };
      // Sneak, mayhem, freerunning, web-slinging (118.9) : le coût imprimé et celui que donne un permanent ; grisé quand la condition manque.
      const motsCles = (): MenuItem[] => {
        const state = stateFromView(view);
        const instance = state.cards[id];
        if (!instance || (topPayLife ?? false)) return [];
        // Timeline Culler : « You may cast this card from your graveyard using its warp ability » (702.185a ne vaut sinon que depuis la main).
        if (card.zone === "graveyard" && warpFromGraveyard(data)) {
          const w = warpCost(data.faces?.[f.face ?? 0]?.oracleText ?? data.oracleText);
          if (w) return [{ label: `Lancer ${f.name} avec distorsion (warp) ${w.mana}${w.parts.map((p) => ` et ${libelleAltPart(p)}`).join("")} (depuis le cimetière)`, onClick: cast(false, undefined, undefined, undefined, "warp") }];
        }
        return ALT_KEYWORDS.flatMap((kind) => {
          if (card.zone === "graveyard" ? !altKeywordFromGraveyard(state, view.viewerId, instance, f.face ?? 0, kind) : kind === "mayhem") return [];
          return altKeywordCosts(state, view.viewerId, instance, f.face ?? 0, kind).slice(0, 2).map((cout, rang) => ({
            label: `Lancer ${f.name} avec ${ALT_KEYWORD_FR[kind]}${[cout.mana !== "{0}" || cout.parts.length === 0 ? ` ${cout.mana}` : "", ...cout.parts.map((p) => ` ${libelleAltPart(p)}`)].filter(Boolean).join(" et")}${card.zone === "graveyard" ? " (depuis le cimetière)" : ""}`,
            disabled: altKeywordError(state, view.viewerId, instance, kind) !== null,
            onClick: cast(false, undefined, undefined, undefined, kind, undefined, undefined, { cout, rang }),
          }));
        });
      };
      if (seulementMotCle) return f.fuse ? [] : motsCles();
      if (f.fuse) return [{ label: `Lancer ${f.name} fusionnée ${f.manaCost}`, onClick: cast(false) }];
      const items: MenuItem[] = [{ label: `Lancer ${f.name}${f.manaCost ? ` ${f.manaCost}` : ""}`, onClick: cast(false) }];
      // Coût alternatif (Baleful Mastery) : une seconde entrée.
      const faceText = (faces ? faces[f.face ?? 0]?.oracleText : data.oracleText) ?? "";
      const altEffects = /\b(Instant|Sorcery)\b/.test(f.typeLine) ? parseSpellEffects(faceText, f.oracleName) : printedAlternativeLine(faceText) ? parseSpellEffects(printedAlternativeLine(faceText)!, f.oracleName) : undefined;
      const alt = altEffects?.alternativeCost;
      if (alt && altEffects?.alternativeIf === "commander") items.push({ label: `Lancer ${f.name} sans payer son coût (si tu contrôles un commandant)`, onClick: cast(true) });
      // Surcharge (Cyclonic Rift) : « target » devient « each », sans cible à choisir.
      else if (alt && altEffects?.overload) items.push({ label: `Lancer ${f.name} avec surcharge ${alt}`, onClick: cast(true) });
      // Pourfendre (Path of Peril) : le texte entre crochets est retiré.
      else if (alt && altEffects?.cleave) items.push({ label: `Lancer ${f.name} en pourfendant ${alt} (sans le texte entre crochets)`, onClick: cast(true) });
      // Éveil (Planar Outburst) : le terrain ciblé devient une créature 0/0 avec N marqueurs +1/+1.
      else if (alt && altEffects?.awaken) items.push({ label: `Lancer ${f.name} avec éveil ${altEffects.awaken} ${alt}`, onClick: cast(true) });
      // Gush, Sunscour, Snag, Fireblast, Land Grant… : un coût alternatif composé (mana, PV, cartes à exiler, défausser, sacrifier ou renvoyer).
      else if (alt && altEffects?.alternativeParts) items.push({ label: `Lancer ${f.name} en ${[alt !== "{0}" ? `payant ${alt}` : "", altEffects.alternativeLife ? `payant ${altEffects.alternativeLife} PV` : "", ...altEffects.alternativeParts.map(libelleAltPart)].filter(Boolean).join(" et ")} (coût alternatif)`, onClick: cast(true, undefined, altEffects.alternativeExileColor) });
      // Snuff Out : 4 PV à la place du coût de mana, si l'on contrôle un Marais.
      else if (alt && altEffects?.alternativeLife && !altEffects.alternativeExileColor) items.push({ label: `Lancer ${f.name} en payant ${altEffects.alternativeLife} PV (coût alternatif)`, onClick: cast(true) });
      // Invigorate : un adversaire gagne des PV à la place du coût de mana.
      else if (alt && altEffects?.alternativeOpponentLife) items.push({ label: `Lancer ${f.name} en faisant gagner ${altEffects.alternativeOpponentLife} PV à un adversaire (coût alternatif)`, onClick: cast(true) });
      else if (alt && altEffects?.alternativeOthersLife) items.push({ label: `Lancer ${f.name} en faisant gagner ${altEffects.alternativeOthersLife} PV à chaque autre joueur (coût alternatif)`, onClick: cast(true) });
      // Force of Vigor : exiler une carte de la couleur demandée de sa main à la place du coût de mana.
      // Flare of Fortitude : sacrifier une créature à la place du coût de mana.
      else if (alt && altEffects?.alternativeTap) items.push({ label: `Lancer ${f.name} en payant ${alt} et en engageant ${altEffects.alternativeTap.count} ${permanentLabel(altEffects.alternativeTap.filter)} (coût alternatif)`, onClick: cast(true) });
      else if (alt && altEffects?.alternativeSacrifice) items.push({ label: `Lancer ${f.name} en sacrifiant ${permanentLabel(altEffects.alternativeSacrifice)} (coût alternatif)`, onClick: cast(true) });
      else if (alt && altEffects?.alternativeExileColor) items.push({ label: `Lancer ${f.name} en ${altEffects.alternativeLife ? `payant ${altEffects.alternativeLife} PV et en ` : ""}exilant une carte de ta main (coût alternatif)`, onClick: cast(true, undefined, altEffects.alternativeExileColor) });
      // Legates, Mogg Salvage, Patrician's Scorn : gratuit si la condition de la carte tient (vérifiée par le moteur).
      else if (alt && altEffects?.alternativeIfCond) items.push({ label: `Lancer ${f.name} sans payer son coût de mana (si la condition de la carte tient)`, onClick: cast(true) });
      else if (alt) items.push({ label: `Lancer ${f.name} pour ${alt} (coût alternatif)`, onClick: cast(true) });
      // Omniscience, One with the Multiverse, Demon of Fate's Design : coût alternatif donné par un permanent.
      if (!topPayLife) {
        const state = stateFromView(view);
        const instance = state.cards[id];
        for (const grant of instance ? grantedAltCosts(state, view.viewerId, instance, f.typeLine) : []) {
          const by = cardName(view, grant.source as unknown as CardView);
          if (grant.cost === "free") items.push({ label: `Lancer ${f.name} sans payer son coût de mana (${by})`, onClick: cast(false, undefined, undefined, undefined, undefined, undefined, "free") });
          else if (grant.cost === "mana" || grant.cost === "energy") {
            const prix = grant.cost === "mana" ? grant.mana || "{0}" : "{E}".repeat(grant.energy ?? 0);
            items.push({ label: `Lancer ${f.name} pour ${prix} à la place de son coût de mana (${by})`, onClick: cast(false, undefined, undefined, undefined, undefined, undefined, { cost: grant.cost, par: grant.source.instanceId }) });
          } else items.push({ label: `Lancer ${f.name} en payant des PV égaux à sa valeur de mana (${by})`, onClick: cast(false, undefined, undefined, undefined, undefined, undefined, "life") });
        }
      }
      // Kicker : le coût supplémentaire facultatif, payé en lançant le sort.
      // Ian Chesterton : réplique donnée, de coût égal au coût de mana du sort.
      const kicker = kickerInfo(data, f.face ?? 0) ?? kickDonne;
      // Offrande (702.48a) : « Artifact offering » : sacrifier un permanent de cette qualité réduit le coût de son coût de mana et permet de la lancer à vitesse d'éphémère.
      if (offeringQuality) items.push({ label: `Lancer ${f.name} avec offrande (sacrifier un permanent « ${offeringQuality} » : coût réduit, à vitesse d'éphémère)`, onClick: cast(false, undefined, undefined, "offering") });
      if (casualtyN !== null) items.push({ label: `Lancer ${f.name} avec victime ${casualtyN} (sacrifier une créature pour le copier)`, onClick: cast(false, undefined, undefined, "casualty") });
      // Conspiration (702.78a) : imprimée ou donnée (Rassilon, the War President).
      if ((/^Conspire\b/m.test(data.faces?.[f.face ?? 0]?.oracleText ?? data.oracleText) || spellGrants.includes("Conspire"))) {
        items.push({ label: `Lancer ${f.name} avec conspiration (engager deux créatures de sa couleur pour le copier)`, onClick: cast(false, undefined, undefined, "conspire") });
      }
      if (kicker?.replicate) items.push({ label: `Lancer ${f.name} avec réplique ${kicker.mana ?? `(engager un ${kicker.tap ?? "permanent"} par paiement)`} (une copie par paiement)`, onClick: cast(false, undefined, undefined, "multi") });
      else if (kicker?.offspring) items.push({ label: `Lancer ${f.name} avec rejeton ${kicker.mana} (un jeton copie 1/1)`, onClick: cast(false, undefined, undefined, true) });
      else if (kicker?.squad) items.push({ label: `Lancer ${f.name} avec escouade ${[kicker.mana, kicker.discard ? `défausser ${kicker.discard} carte(s)` : "", kicker.exileGraveyard ? `exiler ${kicker.exileGraveyard} cartes de ton cimetière` : ""].filter(Boolean).join(", ")} (un jeton copie par paiement)`, onClick: cast(false, undefined, undefined, "multi") });
      else if (kicker?.multi) items.push({ label: `Lancer ${f.name} avec multikicker ${kicker.mana} (autant de fois que voulu)`, onClick: cast(false, undefined, undefined, "multi") });
      else if (kicker?.buyback) items.push({ label: `Lancer ${f.name} avec rachat ${kicker.mana ?? (kicker.extra ? `(${kicker.extra.map((c) => extraCostLabel(c)).join(", ")})` : `(sacrifier un(e) ${kicker.sacrifice})`)}`, onClick: cast(false, undefined, undefined, true) });
      // Plusieurs kickers (702.33b) : l'un, l'autre ou les deux.
      else if (kicker?.options) {
        kicker.options.forEach((cost, i) => items.push({ label: `Lancer ${f.name} avec kicker ${cost}`, onClick: cast(false, undefined, undefined, [i]) }));
        items.push({ label: `Lancer ${f.name} avec les deux kickers (${kicker.options.join(" et ")})`, onClick: cast(false, undefined, undefined, kicker.options.map((_, i) => i)) });
      } else if (kicker?.mana) items.push({ label: `Lancer ${f.name} avec kicker ${kicker.mana}`, onClick: cast(false, undefined, undefined, true) });
      else if (kicker?.sacrifice) items.push({ label: `Lancer ${f.name} avec kicker (sacrifier un(e) ${kicker.sacrifice})`, onClick: cast(false, undefined, undefined, true) });
      else if (kicker?.extra) items.push({ label: `Lancer ${f.name} avec kicker ${kicker.mana ?? ""} (${kicker.extra.map(extraCostLabel).join(", ")})`, onClick: cast(false, undefined, undefined, true) });
      else if (kicker?.tap) items.push({ label: `Lancer ${f.name} avec kicker (engager un(e) ${kicker.tap} dégagé(e))`, onClick: cast(false, undefined, undefined, true) });
      // Cadeau (702.174) : promis à un adversaire en lançant le sort.
      const giftLine = /^Gift (an? [^(\n]+?)\s*(?:\(|$)/m.exec(faceText);
      if (giftLine) items.push({ label: `Lancer ${f.name} en promettant un cadeau (${giftLabel(giftLine[1]!)})`, onClick: cast(false, undefined, undefined, undefined, undefined, true) });
      // Coût supplémentaire facultatif (601.2b) : blight, preuves, collaboration, mana, révéler un Dragon… ; les effets « if the additional cost was paid » en dépendent.
      const optionalCost = optionalCostOf(faceText, f.typeLine, f.oracleName);
      if (optionalCost) items.push({ label: `Lancer ${f.name} en payant le coût supplémentaire facultatif (${extraCostLabel(optionalCost.cost)})`, onClick: cast(false, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true) });
      // Précipitation, blitz, spectacle, déferlement : coûts alternatifs de mot-clé.
      const words = { dash: "précipitation (dash)", blitz: "blitz", spectacle: "spectacle", surge: "déferlement (surge)", mutate: "mutation", prototype: "prototype", emerge: "émergence (emerge)", prowl: "rôder (prowl)", bestow: "grâce (bestow)", warp: "distorsion (warp)", impending: "imminence (impending)" } as const;
      for (const kind of ["dash", "blitz", "spectacle", "surge", "mutate", "prototype", "emerge", "prowl", "bestow", "warp", "impending"] as const) {
        const cost = keywordAltCost(data, f.face ?? 0, kind);
        // Distorsion à coût composé (Timeline Culler : « Warp—{B}, Pay 2 life ») : les PV figurent dans l'entrée.
        const autres = kind === "warp" ? (warpCost(data.faces?.[f.face ?? 0]?.oracleText ?? data.oracleText)?.parts ?? []).map((p) => ` et ${libelleAltPart(p)}`).join("") : "";
        if (cost) items.push({ label: `Lancer ${f.name} avec ${words[kind]} ${cost}${autres}`, onClick: cast(false, undefined, undefined, undefined, kind) });
      }
      // Henzie : le blitz donné, au coût de mana de la carte, en plus d'un blitz imprimé (au choix du joueur, 118.9a).
      if (card.zone === "hand") {
        const etat = stateFromView(view);
        const offert = blitzDonne(etat, view.viewerId, f.typeLine, f.manaCost, hasX(f.manaCost) ? 20 : 0);
        const reduction = offert ? reductionDeBlitz(etat, view.viewerId) : 0;
        if (offert) items.push({ label: `Lancer ${f.name} avec blitz ${offert} (donné par un permanent${reduction > 0 ? `, réduit de {${reduction}}` : ""})`, onClick: cast(false, undefined, undefined, undefined, "blitz", undefined, undefined, undefined, undefined, true) });
      }
      items.push(...motsCles());
      // Morph, mégamorphe : lancée face cachée pour {3}.
      if (card.zone === "hand" && morphInfo(data, f.face ?? 0)) {
        items.push({ label: `Lancer ${f.name} face cachée pour {3} (${morphInfo(data, f.face ?? 0)!.disguise ? "déguisement" : morphInfo(data, f.face ?? 0)!.mega ? "mégamorphe" : "morph"})`, onClick: () => void act({ type: "castMorph", cardId: id }) });
      }
      // Évocation : la sienne, et celle que donne Ashling (sacrifiée en arrivant).
      if (card.zone === "hand") {
        const evoke = evokeOptions(stateFromView(view), view.viewerId, data, f.face ?? 0, true);
        const label = (c: { mana: string; exileColor?: string }) => (c.exileColor ? "en exilant une carte de ta main" : `pour ${c.mana}`);
        if (evoke.printed) items.push({ label: `Évoquer ${f.name} ${label(evoke.printed)}`, onClick: cast(false, true, evoke.printed.exileColor) });
        if (evoke.granted && evoke.granted.mana !== evoke.printed?.mana) {
          items.push({ label: `Évoquer ${f.name} pour ${evoke.granted.mana} (donné par un autre permanent)`, onClick: cast(false, "granted") });
        }
      }
      return items;
    });
}
