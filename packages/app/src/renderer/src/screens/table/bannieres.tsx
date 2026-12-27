import { useEffect, useRef, useState } from "react";
import { parseSpellEffects, stackAbilityEffects, stackTrigger, fixerNombresDeCibles, apresSaut, choisiesPourMot, rangCible, specAt, targetGroup, exilePermissionHolds, flattenModes, autoPassBanner, payXMax, stateFromView, permanentLabel, CREATURE_TYPES, type GameView, type VisibleCardView } from "@magic-trims/core";
import { ManaText } from "../../components/ManaText";
import { cardName, abilityText, abilitySourceName } from "../../cards";
import { playItems, emplacementsVue } from "../../menus";
import { ui, useUi } from "../../ui-store";
import { session, useSession } from "../../session";
import { act, opponents, hasPriority } from "./utils";

/**
 * Une de mes capacités déclenchées attend ses cibles : on ouvre le choix des
 * cibles tout seul (Annuler le rouvre au prochain changement de la partie).
 */
export function useTriggerTargets(view: GameView): { waitingName: string | null; reopen: () => void } {
  const waiting = view.stack.find(
    (c): c is VisibleCardView => !c.hidden && Boolean(c.ability?.needsTargets) && (c.ability?.targetChooser ?? c.controllerId) === view.viewerId,
  );
  const asking = useRef<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!waiting?.instanceId || asking.current === waiting.instanceId) return;
    const ability = waiting.ability!;
    // Une copie de capacité activée (Lithoform Engine, Rings of Brighthearth) attend aussi ses cibles.
    const triggerEffects = stackAbilityEffects(view.cardData[waiting.cardId], ability);
    // Modes ciblés (Titan of Industry) : les cibles des modes choisis s'ajoutent.
    const specs = triggerEffects ? emplacementsVue(view, fixerNombresDeCibles(flattenModes(triggerEffects, waiting.modes?.chosen).targets, ability.nombresDeCibles), waiting.controllerId) : [];
    if (specs.length === 0) return;
    asking.current = waiting.instanceId;
    const id = waiting.instanceId;
    void ui.chooseTargets(`Capacité de ${abilitySourceName(view, waiting)}`, id, specs).then((targets) => {
      if (targets) void act({ type: "chooseTargets", cardId: id, targets });
    });
  }, [waiting?.instanceId, retry]);
  return {
    waitingName: waiting ? abilitySourceName(view, waiting) : null,
    reopen: () => {
      asking.current = null;
      setRetry((n) => n + 1);
    },
  };
}

/**
 * Une de mes copies de sort (« You may choose new targets for the copy ») attend :
 * garder les mêmes cibles, ou en choisir de nouvelles.
 */
export function CopyTargetsBanner(props: { view: GameView }) {
  const { view } = props;
  const copy = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.newTargets) && (c.retargetBy ?? c.controllerId) === view.viewerId);
  if (!copy) return null;
  const data = view.cardData[copy.cardId];
  const face = data?.faces?.[copy.faceIndex];
  const name = face?.name ?? data?.name ?? "?";
  const id = copy.instanceId;
  // Redirect, Misdirection : un sort (pas une copie) dont je change les cibles.
  const label = copy.ability ? `Capacité de ${abilitySourceName(view, copy)}` : copy.retargetBy ? name : `Copie de ${name}`;
  const keep = () => void act({ type: "chooseTargets", cardId: id, targets: copy.targets ?? [] });
  const change = async () => {
    // Deflecting Swat : une capacité (activée ou déclenchée) relit ses propres cibles.
    const effects = copy.ability ? stackAbilityEffects(data, copy.ability) : data ? parseSpellEffects(face?.oracleText ?? data.oracleText, name) : undefined;
    // Mysterious Stranger : une copie lancée sans cibles les choisit toutes (601.2c).
    const specs = copy.freshTargets ? (effects?.targets ?? []) : (copy.targets ?? []).flatMap((_, i) => specAt(effects?.targets ?? [], rangCible(copy.targets!, i)) ?? []).map((s) => ({ ...s, upTo: false, anyNumber: false }));
    const chosen = await ui.chooseTargets(label, id, specs);
    if (chosen) void act({ type: "chooseTargets", cardId: id, targets: chosen });
  };
  return (
    <div className="targeting-banner" role="status">
      <span>
        {copy.ability ? "Capacité de " : copy.retargetBy ? "Sort " : "Copie de "}
        <strong>{copy.ability ? abilitySourceName(view, copy) : name}</strong> : {copy.mustChange ? "choisis une autre cible si possible." : "tu peux lui choisir de nouvelles cibles."}
      </span>
      {!copy.freshTargets && <button onClick={keep}>Garder les cibles</button>}
      <button onClick={() => void change()}>{copy.freshTargets ? "Choisir les cibles" : "Changer les cibles"}</button>
    </div>
  );
}

/** Miracle : ma première carte piochée ce tour peut être révélée (seul moi le vois). */
export function MiracleBanner(props: { view: GameView }) {
  const { view } = props;
  const offer = view.players[view.viewerId]?.miracleOffer;
  const card = offer && offer.turn === view.turn.number ? view.players[view.viewerId]?.zones.hand.find((c) => c.instanceId === offer.cardId) : undefined;
  if (!offer || !card) return null;
  return (
    <div className="targeting-banner" role="status">
      <span>
        Miracle : tu peux révéler <strong>{cardName(view, card)}</strong> pour la lancer à son coût de miracle (sinon, ta prochaine action y renonce).
      </span>
      <button onClick={() => void act({ type: "revealMiracle", cardId: offer.cardId })}>Révéler</button>
    </div>
  );
}

/** L'automatisme en cours (touches 2, 6, 0) : seule ma vue le reçoit ; « Annuler » = touche 5. */
export function AutoPassBanner(props: { view: GameView }) {
  const text = autoPassBanner(props.view, props.view.viewerId);
  if (!text) return null;
  return (
    <div className="targeting-banner" role="status" data-testid="auto-pass-banner">
      <span>{text}</span>
      <button onClick={() => void act({ type: "setAutoPass", mode: null })}>Annuler</button>
    </div>
  );
}

/**
 * Une de mes capacités facultatives (« you may ») attend ma réponse : Oui ou
 * Non (avec le choix de la créature à sacrifier pour l'exploitation).
 */
export function DecisionBanner(props: { view: GameView }) {
  const { view } = props;
  const deciderOf = (c: VisibleCardView) => c.ability?.decider ?? c.controllerId;
  const waiting = view.stack.find(
    (c): c is VisibleCardView => !c.hidden && Boolean(c.ability?.awaitingDecision) && deciderOf(c as VisibleCardView) === view.viewerId,
  );
  const others = view.stack.find(
    (c): c is VisibleCardView => !c.hidden && Boolean(c.ability?.awaitingDecision) && deciderOf(c as VisibleCardView) !== view.viewerId,
  );
  if (!waiting) {
    if (!others) return null;
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[deciderOf(others)]?.name} décide pour la capacité de <strong>{abilitySourceName(view, others)}</strong>.
        </span>
      </div>
    );
  }
  const ability = waiting.ability!;
  const sourceName = abilitySourceName(view, waiting);
  const shownText = abilityText(view, waiting);
  const trigger = stackTrigger(view.cardData[waiting.cardId], ability);
  const sacrifice = trigger?.effects.effects.find((e) => e.type === "sacrifice");
  const id = waiting.instanceId!;
  // « … unless that player pays » : on demande d'abord au payeur.
  const unless = trigger?.unless && ability.unlessPaid === undefined ? trigger.unless : undefined;
  const accept = async () => {
    if (unless?.discard && unless.discardRandom) return void act({ type: "decideOptional", cardId: id, accept: true });
    if (unless?.discard) {
      const chosen = await ui.chooseTargets(sourceName, id, [{ label: unless.discardType ? `carte de type ${unless.discardType} de ta main à défausser` : "carte de ta main à défausser", hand: true, choice: true }]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    // « … unless you return / sacrifice un permanent » : le payeur choisit sur la table.
    if (unless?.permanent && (unless.permanent.count ?? 1) > 1) return void act({ type: "decideOptional", cardId: id, accept: true });
    if (unless?.permanent) {
      const chosen = await ui.chooseTargets(sourceName, id, [{ label: `${permanentLabel(unless.permanent.filter)} à ${unless.permanent.action === "sacrifice" ? "sacrifier" : unless.permanent.action === "exile" ? "exiler" : "remettre dans ta main"}`, permanent: unless.permanent.filter, choice: true }]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    // « … unless you exile a card from your graveyard » : le payeur choisit la carte (« the top creature card » est automatique).
    if (unless?.exileGraveyard && !unless.exileGraveyard.top) {
      const chosen = await ui.chooseTargets(sourceName, id, [{ label: "carte de ton cimetière à exiler", graveyard: { types: [], whose: "you" }, choice: true }]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    if (unless) return void act({ type: "decideOptional", cardId: id, accept: true });
    if (sacrifice && sacrifice.type === "sacrifice") {
      const chosen = await ui.chooseTargets(sourceName, id, [
        { label: `${permanentLabel(sacrifice.filter)} à sacrifier`, permanent: sacrifice.filter, choice: true },
      ]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    // « You may pay {X} » : X libre (Decree of Justice), ou plafonné (Well of Lost Dreams : la quantité de l'événement).
    if (trigger?.payMana && /\{X\}/i.test(trigger.payMana)) {
      const g = stateFromView(view);
      const max = payXMax(g, g.cards[id]!, trigger);
      const value = await ui.ask(max === undefined ? "Valeur de X" : `Valeur de X (0 à ${max})`, String(max ?? 1), "number");
      if (value === null) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, x: Math.max(0, Math.min(max ?? 100, Math.floor(Number(value) || 0))) });
    }
    void act({ type: "decideOptional", cardId: id, accept: true });
  };
  return (
    <div className="targeting-banner" role="status">
      <span>
        <strong>{sourceName}</strong> :{" "}
        <ManaText text={unless
          ? `« ${shownText} » : payer ${[unless.mana ? `${unless.mana}${unless.xPower ? ` (X = force de ${sourceName})` : unless.xHand ? " (X = cartes dans ta main)" : unless.domainReduction ? ` (moins {${unless.domainReduction}} par type de terrain de base que tu contrôles)` : ""}` : "", unless.life ? `${unless.life} PV` : "", unless.discard ? (unless.discardRandom ? "une carte défaussée au hasard" : unless.orLife ? `une carte défaussée ou ${unless.orLife} PV` : "une carte défaussée") : "", unless.permanent ? `${unless.permanent.action === "sacrifice" ? "sacrifier" : unless.permanent.action === "exile" ? "exiler" : "remettre dans ta main"} un(e) ${permanentLabel(unless.permanent.filter)}` : "", unless.exileGraveyard ? (unless.exileGraveyard.top ? `exiler la carte ${unless.exileGraveyard.type ?? ""} du dessus de ton cimetière` : "exiler une carte de ton cimetière") : "", unless.removeCounter ? `retirer un marqueur ${unless.removeCounter}` : "", unless.waterbend ? `maîtrise de l'eau ${unless.waterbend} (en engageant artefacts et créatures ou en mana)` : "", unless.blight ? `mettre ${unless.blight > 1 ? `${unless.blight} marqueurs` : "un marqueur"} -1/-1 sur une créature que tu contrôles` : "", unless.evidence ? `rassembler des preuves ${unless.evidence}` : ""].filter(Boolean).join(", ")}${unless.perAge ? " par marqueur d'âge" : ""} pour l'empêcher ?`
          : ability.text === "Exploit" ? "exploitation, sacrifier une créature ?" : trigger?.effects.effects.some((e) => e.type === "miracleCast") ? `lancer cette carte pour son coût de miracle (tu paieras le coût ensuite) ? Réponds Oui ou Non avant de payer ou de passer.` : `« ${shownText} »${trigger?.payMana ? ` (payer ${trigger.payMana})` : ""}${trigger?.payLife ? ` (payer ${trigger.payLife} PV)` : ""}. Tu le fais ?`} />
      </span>
      <span className="decision-buttons">
        {trigger?.effects.effects.some((e) => e.type === "returnSelfToBattlefield" && e.faceChoice) ? (
          <>
            <button data-raccourci="oui" onClick={() => void act({ type: "decideOptional", cardId: id, accept: true })}>Oui, face visible</button>
            <button onClick={() => void act({ type: "decideOptional", cardId: id, accept: true, faceDown: true })}>Oui, face cachée</button>
          </>
        ) : unless?.discard && unless.orLife ? (
          <>
            <button data-raccourci="oui" onClick={() => void accept()}>Défausser une carte</button>
            <button onClick={() => void act({ type: "decideOptional", cardId: id, accept: true })}>Payer {unless.orLife} PV</button>
          </>
        ) : (
          <button data-raccourci="oui" onClick={() => void accept()}>Oui</button>
        )}
        <button data-raccourci="non" onClick={() => void act({ type: "decideOptional", cardId: id, accept: false })}>Non</button>
      </span>
    </div>
  );
}

/** Bandeau du choix des cibles, avec Annuler (ou Échap). */
export function TargetingBanner() {
  const { targeting } = useUi();
  useEffect(() => {
    if (!targeting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") ui.cancelTargeting();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [targeting]);
  if (!targeting) return null;
  const index = targeting.index;
  const next = apresSaut(targeting.specs, index);
  const spec = targeting.specs[index]!;
  const prises = choisiesPourMot(targeting.specs, index, targeting.chosen).length;
  // Les cibles dans un cimetière ou en exil se choisissent dans la fenêtre de choix (plusieurs d'un coup si elles forment un groupe).
  const modal = Boolean(spec.graveyard || spec.suspended || spec.exiledOfEvent || spec.exiledWithSource || spec.exiledOfOpponent);
  const group = modal ? targetGroup(targeting.specs, index) : null;
  const where = spec.player ? (spec.permanent ? "une carte ou sur « Cibler » à côté d'un joueur" : "« Cibler » à côté d'un joueur") : spec.spell ? "un sort de la pile" : "une carte";
  return (
    <div className="targeting-banner" role="status">
      <span>
        <strong>{targeting.sourceName}</strong> : choisis{" "}
        {spec.choice ? `un(e) ${spec.label}` : spec.label === "n'importe quelle cible" ? "n'importe quelle cible" : `une cible (${spec.label})`}
        {spec.anyNumber ? `, autant de cibles que tu veux (${prises} choisie${prises > 1 ? "s" : ""})` : group ? `, ${group.min === group.count ? group.count : `jusqu'à ${group.count}`} d'un coup` : targeting.specs.length > 1 ? `, cible ${index + 1} sur ${targeting.specs.length}` : ""}. {group ? "Coche-les dans la fenêtre, puis valide." : `Clique sur ${where}.`}
      </span>
      {next !== null && <button data-testid="cible-passer" onClick={() => ui.skipTargets()}>{next < targeting.specs.length ? (spec.anyNumber && prises > 0 ? "Cible suivante" : "Passer cette cible") : targeting.chosen.length > 0 ? "Terminé" : spec.choice ? "Aucune" : "Sans cible"}</button>}
      <button onClick={() => ui.cancelTargeting()}>Annuler</button>
    </div>
  );
}

/**
 * Conduit des mondes : « vous pouvez lancer cette carte ». Après la résolution, la carte reste au
 * cimetière avec une permission ; ce bandeau propose de la lancer d'un clic (mêmes choix que le menu).
 */
export function CastPermissionBanner(props: { view: GameView }) {
  const { view } = props;
  const state = stateFromView(view);
  const me = view.viewerId;
  const offers = (view.players[me]?.zones.graveyard ?? []).filter((c): c is VisibleCardView => {
    if (c.hidden || !c.instanceId) return false;
    const inst = state.cards[c.instanceId];
    return !!inst?.castPermission?.alone && (inst.castPermission.caster ?? inst.ownerId) === me && exilePermissionHolds(state, inst);
  });
  if (offers.length === 0 || !hasPriority(view, me)) return null;
  return (
    <>
      {offers.map((c) => {
        const item = playItems(view, c).find((i) => !i.separator);
        return (
          <div key={c.instanceId} className="targeting-banner" role="status">
            <span>
              Tu peux lancer <strong>{cardName(view, c)}</strong> depuis ton cimetière ({state.cards[c.instanceId!]!.castPermission!.reason}) : ce sera ton seul sort du tour.
            </span>
            {item?.onClick && <button onClick={() => void item.onClick!()}>Lancer {cardName(view, c)}</button>}
          </div>
        );
      })}
    </>
  );
}

/** Règle 608.2g : cascade, suspension : la carte exilée se lance maintenant, sans payer son coût, ou pas du tout. */
export function PendingCastBanner(props: { view: GameView }) {
  const { view } = props;
  const pending = view.pendingCast;
  if (!pending) return null;
  const card = Object.values(view.players).flatMap((p) => [...p.zones.exile, ...p.zones.library, ...p.zones.hand, ...p.zones.graveyard]).find((c): c is VisibleCardView => !c.hidden && c.instanceId === pending.cardId);
  if (!card) return null;
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>{view.players[pending.playerId]?.name} décide s'il lance {cardName(view, card)} sans payer son coût.</span>
      </div>
    );
  }
  const item = playItems(view, card).find((i) => !i.separator);
  // 608.2g : les autres cartes à lancer pendant la même résolution (Jace, Architect of Thought −8) peuvent passer d'abord.
  const visible = Object.values(view.players).flatMap((p) => p.zones.exile).filter((c): c is VisibleCardView => !c.hidden);
  const others = (pending.castFirst ?? []).map((id) => visible.find((c) => c.instanceId === id)).filter((c): c is VisibleCardView => !!c);
  return (
    <div className="targeting-banner" role="status">
      <span>
        {pending.must ? "Tu dois lancer" : "Tu peux lancer"} <strong>{cardName(view, card)}</strong> sans payer son coût{pending.must ? ", si c'est possible" : ", maintenant ou jamais"}.
      </span>
      {item?.onClick && <button className="primary" onClick={() => void item.onClick!()}>Lancer {cardName(view, card)}</button>}
      {others.map((other) => {
        const first = playItems(view, other).find((i) => !i.separator);
        return first?.onClick ? <button key={other.instanceId} onClick={() => void first.onClick!()}>Lancer d'abord {cardName(view, other)}</button> : null;
      })}
      <button onClick={() => void act({ type: "declineCast", cardId: pending.cardId })}>{pending.must ? "Impossible à lancer" : "Ne pas la lancer"}</button>
    </div>
  );
}

/** Psychic Paper : en s'attachant, l'Équipement fait choisir un nom de carte de créature et un type de créature à son contrôleur. */
export function NameTypeBanner(props: { view: GameView }) {
  const { view } = props;
  const pending = view.nameTypeChoice;
  if (!pending) return null;
  const card = Object.values(view.players).flatMap((p) => p.zones.battlefield).find((c): c is VisibleCardView => !c.hidden && c.instanceId === pending.cardId);
  const name = card ? cardName(view, card) : "l'Équipement";
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>{view.players[pending.playerId]?.name} choisit un nom et un type de créature ({name}).</span>
      </div>
    );
  }
  const choose = async () => {
    const chosen = await ui.ask("Nom d'une carte de créature (en anglais, tel qu'imprimé)", "");
    if (!chosen?.trim()) return;
    const type = await ui.askChoice("Type de créature choisi", CREATURE_TYPES.map((t) => ({ value: t })), "Human");
    if (!type) return;
    void act({ type: "chooseNameType", cardId: pending.cardId, name: chosen.trim(), creatureType: type });
  };
  return (
    <div className="targeting-banner" role="status" data-testid="name-type-banner">
      <span>
        <strong>{name}</strong> s'attache : choisis un nom de carte de créature et un type de créature.
      </span>
      <button className="primary" onClick={() => void choose()}>Choisir le nom et le type</button>
    </div>
  );
}

/**
 * Table en ligne : un joueur est déconnecté depuis un moment, les autres votent pour l'attendre ou mettre
 * fin à la partie (majorité ; une égalité fait attendre).
 */
export function VoteBanner(props: { view: GameView }) {
  const vote = useSession().vote;
  if (!vote) return null;
  const me = props.view.viewerId;
  const names = vote.absent.map((p) => p.name).join(", ");
  const mine = vote.votes[me];
  const counts = { attendre: 0, terminer: 0 };
  for (const v of Object.values(vote.votes)) if (v) counts[v]++;
  const canVote = vote.voters.includes(me);
  return (
    <div className="targeting-banner" role="status" data-testid="vote-deconnexion">
      <span>
        <strong>{names}</strong> {vote.absent.length > 1 ? "sont déconnectés" : "est déconnecté"}. Attendre ou mettre fin à la partie ?{" "}
        <span className="vote-compte">
          Votes : {counts.attendre} pour attendre, {counts.terminer} pour terminer ({vote.voters.length} votant{vote.voters.length > 1 ? "s" : ""}).
        </span>
      </span>
      {canVote && (
        <div className="vote-boutons">
          <button disabled={mine === "attendre"} onClick={() => session.voteDisconnect("attendre")}>
            Attendre
          </button>
          <button disabled={mine === "terminer"} onClick={() => session.voteDisconnect("terminer")}>
            Mettre fin à la partie
          </button>
        </div>
      )}
    </div>
  );
}
