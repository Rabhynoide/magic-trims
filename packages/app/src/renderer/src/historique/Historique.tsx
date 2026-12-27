import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { deckStats, formatDuration, GAME_MODES, playerStats, winRate, type CardData, type GameHistoryEntry, type GameSummary } from "@magic-trims/core";
import type { LocalReplay } from "../../../shared/api";
import { illustration } from "../accueil/illustration";
import { commanderCards } from "../commander-cards";
import { messageErreur } from "../campagne/useCampagne";
import type { Espace } from "../espaces";
import { localizer } from "../localization";
import { replayStore, replayTitle } from "../replay-store";
import { session } from "../session";
import { storage } from "../storage";
import { dateRelative } from "./dates";
import "./historique.css";

type Onglet = "toutes" | "amis" | "bots";

/** Onglet ouvert par mode : retrouvé au retour d'un replay (la page est démontée pendant qu'on le regarde). */
const ongletOuvert: Partial<Record<Espace, Onglet>> = {};

/** Parties affichées d'abord, puis par tranches. */
const TRANCHE = 30;

/** Une partie de la liste : du serveur (`serveur`) ou d'un journal gardé sur ce PC (`local`). */
interface Partie {
  cle: string;
  summary: GameSummary;
  serveur?: GameHistoryEntry;
  local?: LocalReplay;
}

/** Carte d'un commandant (ou d'une carte citée) par son nom anglais, cherchée une fois puis gardée. */
const carte = (nom: string): CardData | undefined => commanderCards.get(`1 ${nom}`);

/** Nom affiché dans la langue des cartes, l'anglais à défaut. */
function nomAffiche(nom: string): string {
  const c = carte(nom);
  return (c && localizer.card(c).localized?.name) || nom;
}

const nomsDeck = (commandants: string[]) => commandants.map(nomAffiche).join(" & ") || "Deck sans commandant";

const imageCommandant = (commandants: string[]): string | null => {
  const c = commandants[0] ? carte(commandants[0]) : undefined;
  return c ? illustration(localizer.card(c)) : null;
};

/** Ouvre l'écran de replay, ou dit pourquoi la partie ne peut pas être revue. */
function ouvrirReplay(log: Parameters<typeof replayStore.open>[0] | null, titre?: string): void {
  if (!log) return;
  const erreur = replayStore.open(log, replayTitle(log.summary) || titre || "Partie");
  if (erreur) session.toast(erreur);
}

/** Page « Historique » : les parties du mode choisi, leurs statistiques, le replay et le journal. */
export function Historique(props: { espace: Espace }) {
  const campagne = props.espace === "campagne";
  const api = window.magic?.central;
  const replays = window.magic?.replay;
  const conn = storage.getCentral();
  useSyncExternalStore(localizer.subscribe, () => localizer.version);
  useSyncExternalStore(commanderCards.subscribe, () => commanderCards.version);

  const [serveur, setServeur] = useState<GameHistoryEntry[]>([]);
  const [statut, setStatut] = useState<"chargement" | "ok" | "erreur">("chargement");
  const [erreur, setErreur] = useState("");
  const [locales, setLocales] = useState<LocalReplay[] | null>(null);
  const [onglet, setOngletEtat] = useState<Onglet>(() => ongletOuvert[props.espace] ?? (campagne ? "toutes" : conn ? "amis" : "bots"));
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [limite, setLimite] = useState(TRANCHE);
  /** Partie (ou fichier) en cours de téléchargement. */
  const [occupe, setOccupe] = useState<string | null>(null);

  const choisirOnglet = (o: Onglet) => {
    ongletOuvert[props.espace] = o;
    setOngletEtat(o);
    setOuverte(null);
    setLimite(TRANCHE);
  };

  const charger = useCallback(() => {
    // En Partie libre, les parties contre des bots sont les journaux de ce PC.
    if (!campagne) void replays?.listLocal().then(setLocales, () => setLocales([]));
    if (!api || !conn) return;
    setStatut("chargement");
    void (campagne ? api.campagneHistorique(conn) : api.listGames(conn)).then((r) => {
      if (r.ok) {
        setServeur(r.value.filter((g) => !!g.campagne === campagne));
        setStatut("ok");
      } else {
        setErreur(campagne && r.status === 404 ? "le serveur du groupe doit être mis à jour pour l'historique de Campagne." : messageErreur(r));
        setStatut("erreur");
      }
    });
    // `conn` est relu dans le stockage à chaque rendu : seule sa valeur compte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, replays, campagne, conn?.url, conn?.token]);
  useEffect(charger, [charger]);

  const duServeur = serveur.map((g): Partie => ({ cle: g.id, summary: g, serveur: g }));
  const parties: Partie[] = campagne
    ? duServeur.filter((p) => onglet === "toutes" || !!p.summary.bots === (onglet === "bots"))
    : onglet === "bots"
      ? (locales ?? []).map((l): Partie => ({ cle: l.file, summary: l.summary, local: l }))
      : duServeur;

  /** Statistiques du groupe : les parties entre amis en Partie libre, toutes les parties en Campagne. */
  const resumes = serveur;
  const bots = new Set(resumes.flatMap((g) => g.players.filter((p) => p.bot).map((p) => p.name)));
  const joueurs = playerStats(resumes).filter((s) => !bots.has(s.name));
  // Partie libre : les decks du groupe ; Campagne : les tiens.
  const decks = deckStats(
    campagne ? resumes.map((g) => ({ ...g, players: g.players.filter((p) => p.member !== undefined && p.member === conn?.member.id) })) : resumes,
  );

  const revoir = async (p: Partie) => {
    setOccupe(p.cle);
    try {
      if (p.local) ouvrirReplay((await replays?.readLocal(p.local.file)) ?? null);
      else if (api && conn) {
        const r = await api.gameLog(conn, p.cle);
        if (!r.ok) session.toast(`Journal indisponible : ${r.error}`);
        else ouvrirReplay(r.value, replayTitle(p.summary));
      }
    } catch {
      session.toast("Ce fichier n'est pas un journal de partie lisible.");
    } finally {
      setOccupe(null);
    }
  };

  const ouvrirFichier = async () => {
    setOccupe("fichier");
    try {
      ouvrirReplay((await replays?.openFile()) ?? null);
    } catch {
      session.toast("Ce fichier n'est pas un journal de partie lisible.");
    } finally {
      setOccupe(null);
    }
  };

  const telecharger = async (game: GameHistoryEntry) => {
    if (!api || !conn) return;
    setOccupe(game.id);
    const jour = new Date(game.endedAt).toISOString().slice(0, 16).replace(/[T:]/g, "-");
    const r = await api.downloadGameLog(conn, game.id, `journal-partie-${jour}.json`);
    setOccupe(null);
    if (!r.ok) session.toast(`Téléchargement impossible : ${r.error}`);
    else if (r.value) session.toast(`Journal enregistré : ${r.value}`, "info");
  };

  const onglets: [Onglet, string][] = [
    ...(campagne ? ([["toutes", "Toutes"]] as [Onglet, string][]) : []),
    ["amis", "Entre amis"],
    ["bots", "Contre des bots"],
  ];
  const duGroupe = campagne || onglet === "amis";
  const charge = duGroupe ? statut === "ok" : locales !== null;

  return (
    <div className="historique" data-testid="historique">
      <section className="hi-liste">
        <div className="hi-tete">
          <h1>{campagne ? "Parties de Campagne" : "Historique"}</h1>
          <div className="hi-onglets" role="group" aria-label="Type de parties">
            {onglets.map(([id, nom]) => (
              <button key={id} data-testid={`historique-${id}`} aria-pressed={onglet === id} onClick={() => choisirOnglet(id)}>
                {nom}
              </button>
            ))}
          </div>
          <button className="hi-contour" onClick={charger} disabled={duGroupe && !!conn && statut === "chargement"}>
            Actualiser
          </button>
          {replays && (
            <button
              className="hi-contour"
              data-testid="replay-ouvrir-fichier"
              disabled={occupe !== null}
              onClick={() => void ouvrirFichier()}
              title="Un journal de partie (.json) : téléchargé de l'historique, partie contre des bots, rapport de bug"
            >
              Ouvrir un journal…
            </button>
          )}
        </div>
        {duGroupe && !conn && (
          <p className="hi-note">
            L'historique est partagé entre les membres du serveur Discord : connecte-toi avec Discord dans « Compte et réglages ». Les
            parties que tu joues ensuite sur le serveur du groupe, entre vrais joueurs, y seront inscrites toutes seules.
          </p>
        )}
        {duGroupe && conn && statut === "erreur" && <p className="central-offline">Historique indisponible : {erreur}</p>}
        {duGroupe && conn && statut === "chargement" && serveur.length === 0 && <p className="hi-note">Chargement des parties…</p>}
        <div className="hi-parties" data-testid={!campagne && onglet === "bots" ? "replays-locaux" : "parties"}>
          {charge && parties.length === 0 && (
            <p className="hi-note">{!campagne && onglet === "bots" ? "Aucune partie contre des bots sur ce PC pour l'instant." : "Aucune partie enregistrée pour l'instant."}</p>
          )}
          {parties.slice(0, limite).map((p) => (
            <CartePartie
              key={p.cle}
              partie={p}
              campagne={campagne}
              ouverte={ouverte === p.cle}
              occupe={occupe}
              onBasculer={() => setOuverte(ouverte === p.cle ? null : p.cle)}
              onRevoir={() => void revoir(p)}
              onTelecharger={() => p.serveur && void telecharger(p.serveur)}
            />
          ))}
          {parties.length > limite && (
            <button className="hi-contour" onClick={() => setLimite(limite + TRANCHE)}>
              Voir plus de parties ({parties.length - limite})
            </button>
          )}
        </div>
        <p className="hi-credit">
          {duGroupe
            ? "Le journal d'une partie aide à analyser un bug : ouvre le récapitulatif, télécharge-le et joins-le à ton signalement."
            : "Les parties contre des bots restent sur ce PC, hors de l'historique du groupe."}{" "}
          Illustrations © Wizards of the Coast.
        </p>
      </section>
      {(joueurs.length > 0 || decks.length > 0) && (
        <aside className="hi-stats" aria-label="Statistiques">
          {joueurs.length > 0 && (
            <div data-testid="stats-joueurs">
              <h2>Victoires par joueur</h2>
              {joueurs.map((s) => (
                <div key={s.name} className="hi-stat" data-testid="stat-joueur" data-joueur={s.name}>
                  <Barre nom={s.name} gagnees={s.wins} jouees={s.games} />
                  <span className="hi-detail">
                    {winRate(s.wins, s.games)} % de victoires
                    {s.kills > 0 && <>, {s.kills} élimination{s.kills > 1 ? "s" : ""}</>}
                    {s.damage > 0 && <>, {s.damage} blessures infligées</>}
                  </span>
                </div>
              ))}
            </div>
          )}
          {decks.length > 0 && (
            <div data-testid="stats-decks">
              <h2>{campagne ? "Tes decks" : "Decks du groupe"}</h2>
              {decks.map((d) => {
                const commandants = d.deck.split(" / ");
                const image = imageCommandant(commandants);
                return (
                  <div key={d.deck} className="hi-deck" data-testid="stat-deck" data-deck={d.deck}>
                    {image ? <img src={image} alt="" loading="lazy" /> : <span className="hi-sans-image" />}
                    <div>
                      <Barre nom={nomsDeck(commandants)} gagnees={d.wins} jouees={d.games} />
                      <span className="hi-detail">
                        {winRate(d.wins, d.games)} %{!campagne && <>, joué par {d.players.join(", ")}</>}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

function Barre(props: { nom: string; gagnees: number; jouees: number }) {
  return (
    <>
      <div className="hi-ligne">
        <strong>{props.nom}</strong>
        <span>
          {props.gagnees} sur {props.jouees}
        </span>
      </div>
      <div className="hi-barre">
        <div style={{ width: `${winRate(props.gagnees, props.jouees)}%` }} />
      </div>
    </>
  );
}

function CartePartie(props: {
  partie: Partie;
  campagne: boolean;
  ouverte: boolean;
  occupe: string | null;
  onBasculer(): void;
  onRevoir(): void;
  onTelecharger(): void;
}) {
  const { summary, serveur, local, cle } = props.partie;
  const recap = summary.recap;
  const journal = !!serveur && serveur.logSize > 0;
  const revoyable = local ? local.canReplay : journal;
  // Sans récapitulatif (parties anciennes), la raison de chaque élimination vient de la liste des joueurs.
  const eliminations = recap
    ? recap.eliminations.map((e) => `${e.player} : ${e.by ? `éliminé par ${e.by} (${e.source})` : e.reason}`)
    : summary.players.filter((p) => p.eliminated).map((p) => `${p.name} : ${p.eliminated}`);
  return (
    <article className="hi-partie" data-testid="partie">
      <div className="hi-joueurs">
        {summary.players.map((p) => {
          const image = imageCommandant(p.commanders);
          return (
            <div key={p.name} className={p.winner ? "hi-joueur gagnant" : "hi-joueur"}>
              {image && <img src={image} alt="" loading="lazy" />}
              <span className="hi-voile" />
              <span className="hi-nom">
                <strong>{p.name}</strong>
                <span title={nomsDeck(p.commanders)}>{nomsDeck(p.commanders)}</span>
              </span>
              {p.winner && <span className="hi-victoire">Victoire</span>}
            </div>
          );
        })}
      </div>
      <div className="hi-pied">
        <strong>{dateRelative(summary.endedAt)}</strong>
        <span className="hi-infos">
          {GAME_MODES[summary.mode]?.label ?? summary.mode}, {formatDuration(summary.durationMs)}, {summary.turns} tour{summary.turns > 1 ? "s" : ""}
          {local && !local.finished ? ", interrompue" : summary.winners.length === 0 ? ", égalité" : ""}
        </span>
        <span className="hi-actions">
          {props.campagne && serveur?.gain !== undefined && (
            <span className="hi-gain" data-testid="gain" title="Pièces que tu as gagnées">
              +{serveur.gain} <span aria-label="pièces">🪙</span>
            </span>
          )}
          <button className="hi-contour" data-testid="recap-historique" aria-expanded={props.ouverte} onClick={props.onBasculer}>
            Récapitulatif
          </button>
          <button
            className="hi-revoir"
            data-testid={local ? "replay-local" : "replay-historique"}
            disabled={!revoyable || props.occupe !== null}
            title={revoyable ? "Revoir la partie étape par étape (lecture, pause, pas à pas)" : "Cette partie ne peut pas être revue"}
            onClick={props.onRevoir}
          >
            {props.occupe === cle ? "…" : "Revoir"}
          </button>
        </span>
      </div>
      {props.ouverte && (
        <div className="hi-recap">
          <span>{summary.winners.length > 0 ? `Vainqueur : ${summary.winners.join(", ")}` : "Aucun vainqueur"}</span>
          {eliminations.map((e) => (
            <span key={e}>{e}</span>
          ))}
          {recap?.biggestTurn && (
            <span>
              Plus gros tour : {recap.biggestTurn.player}, {recap.biggestTurn.amount} blessures au tour {recap.biggestTurn.turn}
            </span>
          )}
          {recap?.mvp && (
            <span>
              Carte de la partie : {nomAffiche(recap.mvp.card)} ({recap.mvp.player}, {recap.mvp.amount} blessures)
            </span>
          )}
          {journal && (
            <button
              className="link"
              data-testid="journal-historique"
              title={`Journal de partie (${Math.max(1, Math.round(serveur.logSize / 1024))} Ko), à fournir pour analyser un bug`}
              disabled={props.occupe !== null}
              onClick={props.onTelecharger}
            >
              Télécharger le journal
            </button>
          )}
        </div>
      )}
    </article>
  );
}
