import { de } from "../francais";
import { useEffect, useSyncExternalStore } from "react";
import "./end-screen.css";
import type { CardData, GainCampagne, GameView, PlayerId } from "@magic-trims/core";
import { illustration } from "../accueil/illustration";
import { animationPrefs } from "../animations";
import { dataImage, localizeLogMessage } from "../cards";
import { commanderCards } from "../commander-cards";
import { bilanDeFin, useBilanFerme } from "../end-screen-store";
import { localizer } from "../localization";
import { useCommandants } from "../screens/table/commandants";
import { numeroEquipe } from "../screens/table/equipes";
import { session, useSession } from "../session";
import { useEchap } from "./useEchap";

/**
 * Écran de fin de partie : bandeau « Victoire » ou « Défaite » devant la table assombrie, joueurs, carte de la partie et,
 * en Campagne, pièces et Elo. « Voir la table » le range ; « Voir le bilan » le rouvre.
 * N'affiche que des données publiques : jamais de carte cachée.
 */
export function EndScreen(props: { view: GameView; onQuit?: () => void }) {
  const { view } = props;
  const winners = view.outcome.winners;
  const level = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const closed = useBilanFerme(view.id);
  // Nouvelle partie, retour en arrière dans un replay ou départ de la table : le bilan se rouvrira.
  useEffect(() => () => bilanDeFin.rouvrir(), [view.id, winners === null]);
  useEchap(() => bilanDeFin.fermer(view.id), !!winners && !closed);
  if (!winners) return null;
  // Un replay ne se joue pas : ni revanche ni gains, et « Quitter » ferme le replay.
  const replay = props.onQuit !== undefined;
  const quitter = props.onQuit ?? (() => session.leave());
  if (closed) {
    // Joueur et replay retrouvent le bouton dans leur barre du bas ; un spectateur n'en a pas.
    if (!view.spectator || replay) return null;
    return (
      <button className="fin-rouvrir" data-testid="voir-bilan" onClick={() => bilanDeFin.rouvrir()}>
        Voir le bilan
      </button>
    );
  }

  const mine = winners.includes(view.viewerId);
  // Spectateur : ni victoire ni défaite, seulement le résultat de la partie.
  const result = winners.length === 0 ? "draw" : mine ? "victory" : view.spectator ? "neutral" : "defeat";
  const title = result === "draw" ? "Égalité" : view.spectator ? "Fin de la partie" : result === "victory" ? "Victoire !" : "Défaite";
  // Le vainqueur ne lit pas son propre nom parmi ses coéquipiers.
  const names = winners.filter((id) => id !== view.viewerId).map((id) => view.players[id]!.name).join(" et ");
  const detail = winners.length === 0 ? "Tous les joueurs sont éliminés." : result === "victory" ? "Bien joué !" : `Victoire ${de(names)}.`;
  // Illustration du bandeau : mon commandant si j'ai gagné, sinon celui du vainqueur (égalité : le mien, grisé).
  const heros = mine ? view.viewerId : (winners[0] ?? (view.players[view.viewerId] ? view.viewerId : view.turnOrder[0]!));

  return (
    <div
      className={`end-screen ${result} anim-${level}`}
      data-testid="fin-de-partie"
      role="dialog"
      aria-label="Fin de partie"
      onClick={(e) => e.target === e.currentTarget && bilanDeFin.fermer(view.id)}
    >
      <section className="fin-bande">
        <Banniere view={view} playerId={heros} />
        <div className="fin-mot">
          <h2>{title}</h2>
          <p>{detail}</p>
          {result === "victory" && winners.length > 1 && <p>Avec {names}.</p>}
        </div>
        <Bilan view={view} campagne={!view.spectator && !replay} />
      </section>
      <div className="fin-bas">
        {!view.spectator && !replay ? <Votes /> : <span />}
        <div className="fin-actions">
          <div>
            <button onClick={() => bilanDeFin.fermer(view.id)}>Voir la table</button>
            <button data-testid="fin-quitter" onClick={quitter}>
              Quitter
            </button>
          </div>
          {!view.spectator && !replay && <BoutonRevanche testid="revanche" grand />}
        </div>
      </div>
    </div>
  );
}

/** Illustration du commandant, fondue vers le bandeau ; rien si aucun commandant n'est connu (replay sans salon). */
function Banniere(props: { view: GameView; playerId: PlayerId }) {
  const [premier] = useCommandants(props.view, props.playerId);
  const art = illustration(premier?.data);
  return <div className="fin-art" style={art ? { backgroundImage: `url("${art}")` } : undefined} />;
}

function Bilan({ view, campagne }: { view: GameView; campagne: boolean }) {
  const { lobby, playerId, campaignGains } = useSession();
  const recap = view.recap;
  const winners = view.outcome.winners!;
  const ids = [...view.turnOrder, ...Object.keys(view.players).filter((id) => !view.turnOrder.includes(id))];
  const blessures = (id: PlayerId) => recap?.damage.find((d) => d.player === view.players[id]!.name)?.amount ?? 0;
  const max = Math.max(1, ...ids.map(blessures));
  const joueurs = [...ids].sort((a, b) => Number(winners.includes(b)) - Number(winners.includes(a)) || blessures(b) - blessures(a));
  const equipes = view.teams.some((t) => t.length > 1);
  const nom = (name: string) => (!view.spectator && name === view.players[view.viewerId]?.name ? "toi" : name);
  const sort = (id: PlayerId) => {
    const equipe = equipes ? `équipe ${numeroEquipe(view, id, lobby)} · ` : "";
    if (winners.includes(id)) return `${equipe}vainqueur`;
    const reason = view.outcome.eliminated[id];
    if (!reason) return equipe.replace(" · ", "");
    const e = recap?.eliminations.find((x) => x.player === view.players[id]!.name);
    return equipe + raisonElimination(view, reason, e?.by ? { by: nom(e.by), source: e.source } : undefined);
  };
  return (
    <div className="fin-detail">
      <div className="fin-colonne">
        {campagne && lobby?.config.campagne && <Gains gains={campaignGains?.gameId === view.id ? campaignGains.gains : null} playerId={playerId} />}
        <div className="fin-joueurs" data-testid="recap-degats">
          <h3>
            Joueurs <span>Blessures infligées</span>
          </h3>
          <ul data-testid="recap-eliminations">
            {joueurs.map((id) => (
              <Ligne
                key={id}
                view={view}
                playerId={id}
                nom={!view.spectator && id === view.viewerId ? "Toi" : view.players[id]!.name}
                sort={sort(id)}
                gagne={winners.includes(id)}
                mort={!winners.includes(id) && !!view.outcome.eliminated[id]}
                blessures={blessures(id)}
                part={blessures(id) / max}
              />
            ))}
          </ul>
        </div>
      </div>
      {recap && (
        <div className="fin-marquant" data-testid="recap-partie">
          {recap.mvp && <CarteDeLaPartie view={view} mvp={recap.mvp} qui={nom(recap.mvp.player)} />}
          {recap.biggestTurn && (
            <p data-testid="recap-gros-tour">
              Plus gros tour : <strong>{nom(recap.biggestTurn.player)}</strong>, {recap.biggestTurn.amount} blessures au tour {recap.biggestTurn.turn}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** « éliminé par X (carte) » quand l'auteur est connu, sinon la raison ; la carte suit la langue choisie. */
export function raisonElimination(view: GameView, reason: string, auteur?: { by: string; source?: string | undefined }): string {
  if (auteur) return `éliminé par ${auteur.by} (${localizeLogMessage(view, auteur.source ?? "")})`;
  return reason === "abandon" ? "a abandonné" : `éliminé : ${reason}`;
}

function Ligne(props: { view: GameView; playerId: PlayerId; nom: string; sort: string; gagne: boolean; mort: boolean; blessures: number; part: number }) {
  const [premier] = useCommandants(props.view, props.playerId);
  const art = illustration(premier?.data);
  return (
    <li className={props.gagne ? "gagne" : props.mort ? "mort" : ""}>
      <span className="fin-portrait" style={art ? { backgroundImage: `url("${art}")` } : undefined} />
      <span className="fin-qui" title={props.sort}>
        <strong>{props.nom}</strong> {props.sort}
      </span>
      <span className="fin-nombre">{props.blessures}</span>
      <span className="fin-barre">
        <i style={{ width: `${props.part * 100}%` }} />
      </span>
    </li>
  );
}

/** Carte qui a infligé le plus de blessures ; son image seulement si on la trouve (un jeton n'en a pas). */
export function CarteDeLaPartie({ view, mvp, qui }: { view: GameView; mvp: { card: string; amount: number }; qui: string }) {
  const version = () => commanderCards.version;
  useSyncExternalStore(commanderCards.subscribe, version, version);
  const vue: CardData | undefined = Object.values(view.cardData).find((d) => d.name === mvp.card || d.faces?.some((f) => f.name === mvp.card));
  // Partie finie, la carte n'est plus forcément visible : on la cherche par son nom (elle a blessé au vu de tous).
  // (La vue est déjà traduite ; la carte cherchée par son nom ne l'est pas.)
  const trouvee = vue ? undefined : commanderCards.get(`1 ${mvp.card}`);
  const data = vue ?? (trouvee && localizer.card(trouvee));
  const image = data ? dataImage(data) : null;
  const nom = localizeLogMessage(view, mvp.card);
  return (
    <div className="fin-mvp" data-testid="recap-mvp">
      {image && <img src={image} alt={nom} draggable={false} />}
      <span>Carte de la partie</span>
      <strong>{nom}</strong>
      <span>
        {qui}, {mvp.amount} blessures
      </span>
    </div>
  );
}

/** Partie de Campagne : pièces et Elo (versés par le serveur ; « en cours » tant qu'il n'a pas répondu). */
function Gains(props: { gains: GainCampagne[] | null; playerId: string | null }) {
  const mine = props.gains?.find((g) => g.playerId === props.playerId);
  const elo = mine?.elo;
  const delta = elo ? elo.apres - elo.avant : 0;
  return (
    <div className="fin-gains">
      <p data-testid="gains-campagne">
        {!props.gains ? (
          "Pièces : versement en cours…"
        ) : !mine ? (
          "Aucune pièce pour cette partie."
        ) : mine.issue === "abandon" ? (
          "Abandon : aucune pièce."
        ) : (
          <>
            <strong className="fin-pieces">+{mine.pieces}</strong> pièces
          </>
        )}
      </p>
      {elo && (
        <p data-testid="elo-campagne">
          Elo <strong>{`${elo.avant} → ${elo.apres}`}</strong>{" "}
          <span className={delta < 0 ? "fin-baisse" : "fin-hausse"}>
            ({delta >= 0 ? "+" : "−"}
            {Math.abs(delta)})
          </span>
          {elo.provisoire ? " · provisoire" : ""}
        </p>
      )}
    </div>
  );
}

/** Qui a demandé la revanche, une fois la première demande faite. */
function Votes() {
  const { lobby } = useSession();
  const asked = lobby?.rematch ?? [];
  if (!lobby || asked.length === 0) return <span />;
  return (
    <div className="fin-votes" role="status">
      <strong>Revanche</strong>
      {lobby.players
        .filter((p) => !p.isBot)
        .map((p) => (
          <span key={p.id} className={asked.includes(p.id) ? "oui" : ""}>
            <i aria-label={asked.includes(p.id) ? "d'accord" : "en attente"}>{asked.includes(p.id) ? "✓" : ""}</i>
            {p.name}
          </span>
        ))}
    </div>
  );
}

/** « Revanche » : sur l'écran de fin (grand bouton), puis au-dessus de « Quitter » une fois cet écran rangé (`barre.tsx`). */
export function BoutonRevanche(props: { testid: string; grand?: boolean }) {
  const { lobby, playerId } = useSession();
  // Revanche : même salon, mêmes joueurs, mêmes decks ; la partie repart quand tous les joueurs humains l'ont demandée.
  const asked = lobby?.rematch ?? [];
  const waiting = lobby ? lobby.players.filter((p) => !p.isBot && !asked.includes(p.id)) : [];
  const iAsked = playerId !== null && asked.includes(playerId);
  const attente = `en attente ${de(waiting.map((p) => p.name).join(", "))}`;
  const label = iAsked ? (props.grand ? "Revanche demandée" : `Revanche demandée (${attente})`) : asked.length > 0 ? "Accepter la revanche" : "Revanche";
  return (
    <button
      className={props.grand ? "fin-revanche" : "primary"}
      data-testid={props.testid}
      data-demandee={iAsked ? "oui" : "non"}
      disabled={iAsked}
      onClick={(e) => {
        e.stopPropagation();
        session.rematch();
      }}
    >
      {label}
      {props.grand && <small>{iAsked ? attente : "mêmes joueurs, mêmes decks"}</small>}
    </button>
  );
}
