import { de } from "../../francais";
import { useSyncExternalStore } from "react";
import { starEnemies, isArchenemy, counterLabel, manaRestrictionLabel, playableIds, MANA_LABELS, MANA_TYPES, type CardView, type GameView, type PlayerId, type VisibleCardView, type CardData, type Zone } from "@magic-trims/core";
import { illustration } from "../../accueil/illustration";
import { cardData, cardName, manaSymbolUrl } from "../../cards";
import { commanderCards } from "../../commander-cards";
import { useStackTargets } from "../../components/StackTargets";
import { libraryTopItems } from "../../menus";
import { session, useSession } from "../../session";
import { useSignaledBy } from "../../signals";
import { ui, useUi } from "../../ui-store";
import { useAttendus } from "./attendus";
import { DungeonBadge } from "./choix-cartes";
import { estCoequipier, numeroEquipe } from "./equipes";
import { act, cibleJoueur, hasPriority, sameSide, useDrop, type ZoneTarget } from "./utils";

/** Commandants d'un joueur, pour son portrait : carte, et exemplaire visible s'il y en a un (zoom au survol). */
export function useCommandants(view: GameView, playerId: PlayerId): { data: CardData; vue?: VisibleCardView }[] {
  useSyncExternalStore(commanderCards.subscribe, () => commanderCards.version);
  const noms = useSession().lobby?.players.find((j) => j.id === playerId)?.deck?.commanders ?? [];
  const visibles: { data: CardData; vue: VisibleCardView }[] = [];
  for (const joueur of Object.values(view.players)) {
    for (const zone of Object.values(joueur.zones)) {
      for (const c of zone) {
        if (c.hidden || !c.isCommander || c.ownerId !== playerId) continue;
        const data = view.cardData[c.cardId];
        if (data) visibles.push({ data, vue: c });
      }
    }
  }
  visibles.sort((a, b) => a.vue.instanceId.localeCompare(b.vue.instanceId));
  // Commandant en main ou en bibliothèque : la vue ne le dit pas, le salon donne son nom.
  if (visibles.length >= noms.length && visibles.length > 0) return visibles.slice(0, 2);
  return noms.flatMap((nom) => {
    const vu = visibles.find((v) => v.data.name === nom);
    if (vu) return [vu];
    const data = commanderCards.get(`1 ${nom}`);
    return data ? [{ data }] : [];
  });
}

function survolCarte(view: GameView, card: CardView | undefined) {
  if (!card || card.hidden || !view.cardData[card.cardId]) return {};
  return {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => ui.hoverCard(card, e.currentTarget),
    onMouseLeave: () => ui.cancelZoom(),
  };
}

/** Portrait : illustration du ou des commandants, points de vie dessous. */
function Portrait(props: { view: GameView; playerId: PlayerId; cible: ReturnType<typeof cibleJoueur>; onAgrandir?: (() => void) | undefined }) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const commandants = useCommandants(view, playerId);
  const ciblable = props.cible === "ciblable";
  const libelle = playerId === view.viewerId ? "Te cibler" : `Cibler ${p.name}`;
  return (
    <span
      className={`portrait ${props.cible ? `cible-${props.cible}` : ""}`}
      data-testid="portrait"
      // Hors choix de ce joueur, cliquer le portrait d'un adversaire agrandit son champ de bataille.
      onClick={!ciblable && props.onAgrandir ? () => props.onAgrandir!() : undefined}
      // Cible légale : le portrait devient le bouton (souris et clavier) ; le clic remonte au bandeau, qui choisit ce joueur.
      {...(ciblable
        ? {
            role: "button",
            tabIndex: 0,
            "aria-label": libelle,
            onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              e.currentTarget.click();
            },
          }
        : {})}
    >
      {commandants.map((c, i) => {
        const art = illustration(c.data);
        return art ? <img key={i} src={art} alt={c.vue ? cardName(view, c.vue) : c.data.name} draggable={false} {...(ciblable ? {} : survolCarte(view, c.vue))} /> : null;
      })}
      <span className="portrait-pv" title={`${p.life} points de vie`} data-testid="pv">
        {p.life}
        <small>PV</small>
      </span>
      {ciblable && <span className="portrait-viser" aria-hidden="true">{libelle}</span>}
      {props.cible === "choisi" && <span className="portrait-choisi" title="Cible choisie">✓</span>}
    </span>
  );
}

const ICONES = {
  hand: <path d="M4 7l7-2 3 12-7 2zM14 6l6 2-3 11-3-1" />,
  library: <path d="M6 4h10v14H6zM9 21h10V8" />,
  graveyard: <path d="M6 20V10a6 6 0 0 1 12 0v10zM12 9v6M9.5 11.5h5" />,
  exile: <path d="M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM6.5 6.5l11 11" />,
  command: <path d="M4 18h16M4 15l-1-8 5 4 4-6 4 6 5-4-1 8z" />,
  phasedOut: <path d="M12 4a8 8 0 1 0 0 16M15 5l2 1M19 9l1 2M20 14l-1 2M17 18l-2 1" />,
  schemes: <path d="M6 3h12v18H6zM12 8v5M12 16v.5" />,
};

function Icone(props: { nom: keyof typeof ICONES }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONES[props.nom]}
    </svg>
  );
}

/** Puce d'une zone d'un adversaire : compte, clic pour voir, survol pour la carte du dessus connue. */
function Puce(props: {
  view: GameView;
  playerId: PlayerId;
  zone: Zone;
  icone: keyof typeof ICONES;
  titre: string;
  texte: React.ReactNode;
  apercu?: CardView | undefined;
  jouable?: boolean;
  testid?: string | undefined;
  onClick: (e: React.MouseEvent) => void;
}) {
  const drop = useDrop({ zone: props.zone, playerId: props.playerId }, props.view);
  return (
    <button
      type="button"
      className={`puce puce-${props.icone} ${props.jouable ? "playable" : ""} ${drop.className}`}
      data-zone={props.zone}
      data-owner={props.playerId}
      data-testid={props.testid}
      title={props.titre}
      aria-label={props.titre}
      {...drop.handlers}
      {...survolCarte(props.view, props.apercu)}
      onClick={(e) => {
        ui.cancelZoom();
        props.onClick(e);
      }}
    >
      <Icone nom={props.icone} />
      {props.texte}
    </button>
  );
}

/** Zones d'un adversaire en puces (les siennes restent des cases 2 × 2 à côté de son champ de bataille). */
function PucesZones(props: { view: GameView; playerId: PlayerId; onOpenZone: (t: ZoneTarget) => void }) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const jouables = playableIds(view);
  const jouable = (cartes: CardView[]) => cartes.some((c) => c.instanceId && jouables.has(c.instanceId));
  const ouvrir = (zone: Zone) => () => props.onOpenZone({ zone, playerId });
  const mainVisible = p.zones.hand.some((c) => !c.hidden);
  const dessus = p.zones.library[0];
  const dessusConnu = dessus && !dessus.hidden ? dessus : undefined;
  const commune = { view, playerId };
  const taxe = p.zones.command.flatMap((c) => (!c.hidden && c.isCommander ? [2 * (p.commanderCasts[c.instanceId] ?? 0)] : []));
  const nomsCommandement = p.zones.command.map((c) => cardName(view, c)).join(", ");
  return (
    <div className="bandeau-puces">
      {mainVisible ? (
        <Puce {...commune} zone="hand" icone="hand" testid="voir-main" texte={p.zones.hand.length} titre={`Voir la main ${de(p.name)} (${p.zones.hand.length} carte(s))`} onClick={ouvrir("hand")} />
      ) : (
        <span className="puce" data-zone="hand" data-owner={playerId} title={`${p.zones.hand.length} carte(s) en main`}>
          <Icone nom="hand" />
          {p.zones.hand.length}
        </span>
      )}
      <Puce
        {...commune}
        zone="library"
        icone="library"
        texte={<>{p.zones.library.length}{dessusConnu && <small>dessus</small>}</>}
        titre={dessusConnu ? `Bibliothèque : ${p.zones.library.length} cartes, dessus : ${cardName(view, dessusConnu)}` : `Bibliothèque : ${p.zones.library.length} cartes`}
        apercu={dessusConnu}
        jouable={dessusConnu ? jouable([dessusConnu]) : false}
        onClick={(e) => {
          const items = libraryTopItems(view, playerId);
          if (items.length) ui.openMenu(e.clientX, e.clientY, items);
        }}
      />
      <Puce {...commune} zone="graveyard" icone="graveyard" texte={p.zones.graveyard.length} titre={`Cimetière : ${p.zones.graveyard.length}, clic pour voir`} apercu={p.zones.graveyard.at(-1)} jouable={jouable(p.zones.graveyard)} onClick={ouvrir("graveyard")} />
      <Puce {...commune} zone="exile" icone="exile" texte={p.zones.exile.length} titre={`Exil : ${p.zones.exile.length}, clic pour voir`} apercu={p.zones.exile.at(-1)} jouable={jouable(p.zones.exile)} onClick={ouvrir("exile")} />
      {p.zones.command.length > 0 && (
        <Puce
          {...commune}
          zone="command"
          icone="command"
          texte={taxe.length > 0 ? taxe.map((t) => `+${t}`).join(" ") : p.zones.command.length}
          titre={`Zone de commandement : ${nomsCommandement}${taxe.length > 0 ? ` (taxe ${taxe.join(" et ")})` : ""}`}
          apercu={p.zones.command[0]}
          jouable={jouable(p.zones.command)}
          onClick={ouvrir("command")}
        />
      )}
      {(p.zones.schemes?.length ?? 0) > 0 && (
        <span className="puce" data-testid="pioche-machinations" title="Pioche de machinations : la première est mise en marche au début de la première phase principale de son propriétaire (904.9)">
          <Icone nom="schemes" />
          {p.zones.schemes.length}
        </span>
      )}
      {(p.zones.phasedOut?.length ?? 0) > 0 && (
        <Puce {...commune} zone="phasedOut" icone="phasedOut" texte={p.zones.phasedOut.length} titre={`Hors phase : ${p.zones.phasedOut.length}`} onClick={ouvrir("phasedOut")} />
      )}
    </div>
  );
}

/**
 * Bandeau d'un joueur : portrait et PV, nom, état, badges, zones (adversaires) et blessures de commandant.
 * Sur sa propre table (`mine`), il se lit en colonne sous les zones.
 */
export function Bandeau(props: {
  view: GameView;
  playerId: PlayerId;
  compact: boolean;
  onOpenZone: (t: ZoneTarget) => void;
  agrandi?: boolean | undefined;
  onAgrandir?: (() => void) | undefined;
}) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const isMe = playerId === view.viewerId;
  const priority = hasPriority(view, playerId);
  const attendu = useAttendus(view).includes(playerId);
  const eliminated = view.outcome.eliminated[playerId];
  const { targeting } = useUi();
  const stackTargets = useStackTargets();
  const signaledBy = useSignaledBy("player", playerId);
  // Le salon reste tenu à jour pendant la partie : c'est lui qui dit qui a perdu la connexion.
  const absent = useSession().lobby?.players.some((j) => j.id === playerId && !j.isBot && !j.connected) ?? false;
  const cible = cibleJoueur(view, targeting, playerId);
  const playerTarget = cible === "ciblable";
  const sonTour = !eliminated && sameSide(view, view.turn.activePlayerId, playerId);
  const attaquants = attaquantsDe(view, playerId);

  return (
    <header
      className={`player-header bandeau ${stackTargets.players.has(playerId) ? "stack-targeted" : ""} ${signaledBy.length > 0 ? "signaled" : ""} ${playerTarget ? "ciblable" : ""}`}
      data-player-id={playerId}
      data-signale={signaledBy.length > 0 ? signaledBy.join(", ") : undefined}
      onClick={playerTarget ? () => ui.pickTarget({ kind: "player", id: playerId }) : undefined}
      onMouseDown={(e) => {
        // Clic molette sur l'en-tête : montre ce joueur aux autres.
        if (e.button !== 1) return;
        e.preventDefault();
        session.signal({ kind: "player", id: playerId });
      }}
    >
      <Portrait view={view} playerId={playerId} cible={cible} onAgrandir={props.onAgrandir} />
      <div className="bandeau-milieu">
        <div className="bandeau-titre">
          <strong className="player-name">{p.name}</strong>
          {attaquants > 0 && <span className="etat etat-attaque">Attaqué : {attaquants}</span>}
          {!isMe && sonTour && <span className="etat etat-tour">Son tour</span>}
          {props.onAgrandir && (
            <button
              className="agrandir"
              data-testid="agrandir"
              aria-pressed={props.agrandi === true}
              title={props.agrandi ? "Réduire son champ de bataille (Échap)" : "Agrandir son champ de bataille"}
              aria-label={props.agrandi ? `Réduire le champ de bataille ${de(p.name)}` : `Agrandir le champ de bataille ${de(p.name)}`}
              onClick={(e) => {
                e.stopPropagation();
                props.onAgrandir!();
              }}
            >
              {props.agrandi ? "✕" : "⤢"}
            </button>
          )}
          {priority && <span className="badge badge-priority">priorité</span>}
          {attendu && !priority && !absent && (
            <span className="badge badge-priority" title="La table attend une décision de ce joueur." data-testid="joueur-attendu">
              attendu
            </span>
          )}
          {p.poison > 0 && (
            <span className="badge badge-warn" title="Marqueurs poison : 10 font perdre la partie.">
              poison {p.poison}
            </span>
          )}
          {Object.entries(p.counters).map(([kind, n]) => (
            <span key={kind} className="badge">
              {counterLabel(kind)} {n}
            </span>
          ))}
          <Badges view={view} playerId={playerId} />
          {eliminated && <span className="badge badge-warn">éliminé ({eliminated})</span>}
          {absent && !eliminated && !view.outcome.winners && (
            <span className="badge badge-warn" title="Ce joueur a perdu la connexion : la partie l'attend." data-testid="joueur-deconnecte">
              déconnecté
            </span>
          )}
          <ManaPoolView view={view} playerId={playerId} />
          {!targeting && !isMe && !eliminated && !view.outcome.eliminated[view.viewerId] && !view.spectator && !view.outcome.winners && (
            <button
              className="link small aider"
              title="Aide (assist) : proposer de payer une part du coût générique de son prochain sort avec l'aide, depuis ta réserve de mana."
              onClick={async (e) => {
                e.stopPropagation();
                const value = await ui.askNumber(`Aider ${p.name} : combien de mana générique payer au plus (0 pour retirer) ?`, 2, 0);
                if (value !== null) void act({ type: "offerAssist", playerId, amount: value });
              }}
            >
              aider
            </button>
          )}
        </div>
        {props.compact && <PucesZones view={view} playerId={playerId} onOpenZone={props.onOpenZone} />}
      </div>
      <CommanderDamage view={view} playerId={playerId} />
    </header>
  );
}

/** Nombre de créatures qui attaquent ce joueur (ou un planeswalker ou une bataille qu'il protège). */
export function attaquantsDe(view: GameView, playerId: PlayerId): number {
  const siens = new Set(view.players[playerId]!.zones.battlefield.map((c) => `perm:${c.instanceId}`));
  return Object.values(view.combat?.attackers ?? {}).filter((d) => d === playerId || siens.has(d)).length;
}

function Badges(props: { view: GameView; playerId: PlayerId }) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const salon = useSession().lobby;
  const tags: string[] = [];
  if (view.settings.mode !== "supervillainRumble" && isArchenemy(view, playerId)) tags.push("archenemy");
  const mode = view.settings.mode;
  if (mode === "teams" || mode === "twoHeadedGiant" || mode === "archenemy") {
    if (mode !== "archenemy") tags.push(`équipe ${numeroEquipe(view, playerId, salon)}`);
    if (estCoequipier(view, playerId)) tags.push("coéquipier");
  }
  if (mode === "star" && playerId === view.viewerId) {
    tags.push(
      `ennemis : ${starEnemies(view as never, playerId)
        .map((id) => view.players[id]!.name)
        .join(", ")}`,
    );
  }
  return (
    <>
      {tags.map((t) => (
        <span key={t} className="badge">
          {t}
        </span>
      ))}
      {view.turnControl?.controlledId === playerId && (
        <span className="badge badge-warn" title="Un effet comme Mindslaver : le contrôleur prend toutes les décisions de ce joueur pendant ce tour, avec ses cartes et ses ressources.">
          tour contrôlé par {view.players[view.turnControl.controllerId]?.name ?? "un joueur"}
        </span>
      )}
      {view.monarch === playerId && (
        <span className="badge badge-ok" title="Monarque : pioche une carte au début de son étape de fin.">
          ♛ monarque
        </span>
      )}
      {view.initiative === playerId && (
        <span className="badge badge-ok" title="Initiative : s'aventure dans Undercity au début de son entretien ; un joueur dont les créatures le blessent au combat la prend.">
          initiative
        </span>
      )}
      {(p.dungeon || p.completedDungeons?.length) && <DungeonBadge player={p} />}
      {p.ring && (
        <span
          className="badge badge-ok"
          title={`L'Anneau l'a tenté ${p.ring.tempted} fois (niveau ${Math.min(4, p.ring.tempted)})${(() => {
            const bearer = p.zones.battlefield.find((c) => c.instanceId === p.ring!.bearer);
            return bearer ? ` ; porteur : ${cardName(view, bearer)}` : "";
          })()}`}
        >
          💍 Anneau {Math.min(4, p.ring.tempted)}
        </span>
      )}
      {p.speed !== undefined && (
        <span className={`badge${p.speed >= 4 ? " badge-ok" : ""}`} title="Vitesse : augmente de 1 une fois par tour quand un adversaire perd des points de vie pendant son tour (au plus 4, vitesse maximale).">
          vitesse {p.speed}{p.speed >= 4 ? " (max)" : ""}
        </span>
      )}
      {p.untilNextTurn?.protection && (
        <span className="badge badge-ok" title="Jusqu'à son prochain tour : ni ciblé, ni blessé">
          protection contre tout
        </span>
      )}
      {p.untilNextTurn?.lifeCantChange && (
        <span className="badge badge-ok" title="Jusqu'à son prochain tour, ses points de vie ne peuvent pas changer">
          PV figés
        </span>
      )}
      {p.assistOffer && p.assistOffer.turn === view.turn.number && (
        <span className="badge badge-ok" title="Aide (assist) : cet autre joueur paiera une part du coût générique de son prochain sort avec l'aide.">
          aide {de(view.players[p.assistOffer.from]?.name ?? "?")} : {"{"}{p.assistOffer.amount}{"}"}
        </span>
      )}
    </>
  );
}

/**
 * Réserve de mana. La sienne : clic pour ajouter, clic droit pour dépenser.
 * Celle des autres : seulement le mana présent.
 */
function ManaPoolView(props: { view: GameView; playerId: PlayerId }) {
  const { view, playerId } = props;
  const pool = view.players[playerId]!.manaPool;
  if (!pool) return null;
  const reserved = view.players[playerId]!.restrictedMana ?? [];
  const isMe = playerId === view.viewerId;
  const shown = MANA_TYPES.filter((m) => pool[m] > 0);
  const vie = isMe && view.players[playerId]!.lifeForMana === view.turn.number;
  if (shown.length === 0 && reserved.length === 0 && !vie) return null;
  return (
    <span className="mana-pool" title="Réserve de mana">
      {shown.map((m) => (
        <span
          key={m}
          className={`mana ${pool[m] > 0 ? "has" : ""}`}
          aria-label={`Mana ${MANA_LABELS[m]} : ${pool[m]}`}
        >
          <img src={manaSymbolUrl(m)} alt={m} />
          {pool[m] > 0 && <span className="mana-count">{pool[m]}</span>}
        </span>
      ))}
      {vie && (
        // Channel : payer 1 PV pour ajouter {C}, à tout moment où une capacité de mana peut être activée (jusqu'à la fin du tour).
        <button className="mana-life" data-testid="payer-pv-mana" title="Payer 1 point de vie pour ajouter {C} (jusqu'à la fin du tour)" onClick={() => void act({ type: "payLifeForMana" })}>
          1 PV → <img src={manaSymbolUrl("C")} alt="C" />
        </button>
      )}
      {reserved.length > 0 && (
        <span className="mana-reserved" title="Mana réservé à certains sorts">
          {reserved.map((r) => `{${r.mana}}`).join("")} ({[...new Set(reserved.map((r) => manaRestrictionLabel(r)))].join(", ")})
        </span>
      )}
    </span>
  );
}

/** Blessures de combat reçues de chaque commandant, par petits visages : comptées par le moteur, jamais modifiables. */
function CommanderDamage(props: { view: GameView; playerId: PlayerId }) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const commanders: VisibleCardView[] = [];
  for (const other of Object.values(view.players)) {
    if (other.id === playerId) continue;
    if (view.settings.sharedTeamLife && view.teams.some((t) => t.includes(other.id) && t.includes(playerId))) continue;
    for (const cards of Object.values(other.zones)) {
      for (const c of cards) if (!c.hidden && c.isCommander) commanders.push(c);
    }
  }
  const recus = commanders.filter((c) => (p.commanderDamage[c.instanceId] ?? 0) > 0);
  if (recus.length === 0) return null;
  return (
    <div className="commander-damage">
      {recus.map((c) => {
        const dmg = p.commanderDamage[c.instanceId] ?? 0;
        // Deux adversaires jouent le même commandant : le nom du joueur les distingue.
        const joueur = view.players[c.ownerId]?.name ?? "?";
        const homonyme = commanders.some((autre) => autre !== c && cardName(view, autre) === cardName(view, c));
        const art = illustration(cardData(view, c));
        return (
          <span
            key={c.instanceId}
            className={`cmd-chip ${dmg >= view.settings.commanderDamageLimit ? "lethal" : ""}`}
            title={`Blessures de combat reçues ${de(cardName(view, c))} (${joueur}) : ${dmg} sur ${view.settings.commanderDamageLimit}`}
            data-testid="blessures-commandant"
            {...survolCarte(view, c)}
          >
            {art && <img src={art} alt="" />}
            <span className="cmd-chip-nom">{cardName(view, c).split(",")[0]}</span>
            {homonyme && <span className="cmd-chip-joueur">({joueur})</span>}
            <span>
              {dmg}/{view.settings.commanderDamageLimit}
            </span>
          </span>
        );
      })}
    </div>
  );
}
