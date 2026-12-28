import { BOT_LEVELS, formatAppVersion, type CardData, type LobbyPlayer } from "@magic-trims/core";
import type { ReactNode } from "react";
import { illustration } from "../accueil/illustration";
import { Pastilles } from "../components/DeckVignettes";
import { SleeveThumb } from "../components/SleevePicker";
import { localizer } from "../localization";

/**
 * Place occupée au salon : le commandant en illustration, puis le deck, la tranche et l'état du joueur.
 * `cartes` : cartes des commandants quand l'appli les connaît déjà (sinon seuls leurs noms sont affichés).
 */
export function Siege(props: {
  joueur: LobbyPlayer;
  moi: boolean;
  cartes: (CardData | undefined)[];
  /** Nom du deck, quand on le connaît (le mien, ou un deck tiré au sort). */
  nomDeck?: string;
  /** Deck absent : texte à la place. */
  sansDeck: string;
  /** Version de l'appli de l'hôte, si celle de ce joueur diffère. */
  autreVersion?: string | undefined;
  pilote?: string | undefined;
  /** Nombre de machinations à afficher (joueurs archenemy). */
  machinations?: number;
  onExclure?: (() => void) | undefined;
  /** Choix ou rappel de l'équipe. */
  equipe?: ReactNode;
}) {
  const p = props.joueur;
  const deck = p.deck;
  const art = illustration(props.cartes[0]);
  const noms = deck?.commanders.map((nom, i) => {
    const carte = props.cartes[i];
    return carte ? (localizer.card(carte).localized?.name ?? carte.name) : nom;
  });
  const couleurs = [...new Set(props.cartes.flatMap((c) => c?.colorIdentity ?? []))];
  const pret = p.isHost || p.isBot || p.ready;
  return (
    <li className={`salon-siege${props.moi ? " salon-moi" : ""}${p.connected ? "" : " disconnected"}`}>
      {art && <img className="salon-art" src={art} alt="" />}
      <span className="salon-voile" />
      <div className="salon-roles">
        {p.isHost && <span className="salon-role">Hôte</span>}
        {p.isBot && (
          <span className="salon-role" title={p.botLevel ? BOT_LEVELS[p.botLevel].description : undefined}>
            {p.botLevel ? `Bot ${BOT_LEVELS[p.botLevel].label.toLowerCase()}` : "Bot"}
          </span>
        )}
        {props.moi && <span className="salon-role">Toi</span>}
      </div>
      {props.onExclure && (
        <button className="salon-exclure" onClick={props.onExclure} aria-label={`Exclure ${p.name}`} title="Exclure de la table">
          ✕
        </button>
      )}
      <div className="salon-pied">
        <div className="salon-infos">
          <strong className="salon-nom">{p.name}</strong>
          {deck ? (
            <div className="player-deck">
              {props.nomDeck !== undefined &&
                (p.drawnDeck !== undefined ? (
                  <strong className="drawn-deck" data-testid={`deck-tire-${p.id}`}>
                    🎲 {props.nomDeck}
                  </strong>
                ) : (
                  <strong>{props.nomDeck}</strong>
                ))}
              <span className="salon-commandants">{noms!.join(" & ")}</span>
              <span className="salon-detail">
                {couleurs.length > 0 && <Pastilles couleurs={couleurs} />}
                <SleeveThumb sleeve={p.sleeve} testId={`sleeve-${p.id}`} title="Dos de ses cartes (sleeve)" />
                <span>
                  {deck.cardCount} cartes
                  {props.machinations ? ` · ${props.machinations} machinations` : ""}
                </span>
              </span>
              <span className="salon-detail">
                {deck.bracket !== undefined && (
                  <span
                    className={`badge bracket-badge b${deck.bracket}`}
                    title="Tranche officielle de Commander estimée (Game Changers, destruction de terrains, tours supplémentaires). Les combos ne sont pas détectés : la tranche réelle peut être plus haute."
                  >
                    Tranche {deck.bracket}
                  </span>
                )}
                <span className={`badge ${deck.legal ? "badge-ok" : "badge-warn"}`} title={deck.issues.map((i) => i.message).join("\n")}>
                  {deck.legal ? "légal" : `non légal (${deck.issues.length})`}
                </span>
              </span>
            </div>
          ) : (
            <div className="player-deck">{props.sansDeck}</div>
          )}
          {props.pilote !== undefined && (
            <span className="salon-detail" title="Table en ligne : le serveur ne fait pas réfléchir les bots. L'appli de ce joueur les fait jouer, avec seulement ce que le bot voit.">
              {props.pilote}
            </span>
          )}
          {props.autreVersion !== undefined && (
            <span className="badge badge-warn" title={`Sa version : ${p.app ? formatAppVersion(p.app) : "ancienne (inconnue)"}\nHôte : ${props.autreVersion}`}>
              autre version
            </span>
          )}
          {props.equipe}
        </div>
        <span className={`salon-etat${pret && p.connected && deck ? " pret" : ""}`} data-testid={!p.isHost && !p.isBot ? `ready-${p.id}` : undefined}>
          {!p.connected ? "Déconnecté" : !p.isHost && !p.isBot ? (p.ready ? "✓ prêt" : "pas prêt") : deck ? "✓ prêt" : "Sans deck"}
        </span>
      </div>
    </li>
  );
}
