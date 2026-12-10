import { useEffect, useState } from "react";
import { CENTRAL_DEFAULT_URL, isLegacyCentralUrl, type CentralDevice, type CentralDiscordGroup } from "@magic-trims/core";
import type { Community } from "../community";
import { session } from "../session";

/** Date courte d'une dernière activité. */
const when = (ms: number) => new Date(ms).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

/** Appareils connectés au compte (un par PC) : permet d'en déconnecter un. */
function Devices({ community }: { community: Community }) {
  const settings = community.settings!;
  const [devices, setDevices] = useState<(CentralDevice & { current: boolean })[] | null>(null);
  const load = () => {
    void window.magic?.central.listDevices(settings).then((r) => setDevices(r.ok ? r.value : null));
  };
  useEffect(load, [settings.token]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!devices || devices.length === 0) return null;
  return (
    <div className="hint">
      <strong>Mes appareils</strong>
      <ul>
        {devices.map((d) => (
          <li key={d.id}>
            {d.label}
            {d.current ? " (ce PC)" : ""}, dernière activité {when(d.lastSeen)}{" "}
            {!d.current && (
              <button
                className="link danger"
                onClick={() =>
                  void window.magic?.central.removeDevice(settings, d.id).then((r) => {
                    if (!r.ok) session.toast(`Déconnexion impossible : ${r.error}`);
                    load();
                  })
                }
              >
                Déconnecter
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Après Discord : le groupe vient du serveur Discord. Déjà membre d'un seul
 * groupe : connexion directe, sans clic. Sinon, nom de joueur la première fois
 * (et choix du groupe seulement si le serveur en héberge plusieurs pour ce compte).
 */
function DiscordChoice(props: { community: Community; discordName: string; groups: CentralDiscordGroup[] }) {
  const { community, groups } = props;
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const group = groups.find((g) => g.id === groupId);
  const [name, setName] = useState("");
  const only = groups.length === 1 ? groups[0] : undefined;
  const [failed, setFailed] = useState(false);
  const automatic = failed ? null : (only?.existing ?? null);
  useEffect(() => {
    if (only && automatic) void community.finishDiscord(only.id, automatic).then((ok) => ok || setFailed(true));
  }, [only?.id, automatic]); // eslint-disable-line react-hooks/exhaustive-deps
  // En cas d'échec, le formulaire réapparaît (bouton pour réessayer, Annuler).
  if (automatic) return <p className="hint">Connexion…</p>;
  if (groups.length === 0 || !group) {
    return (
      <>
        <p className="hint">
          Connecté avec Discord en tant que <strong>{props.discordName}</strong>, mais ce compte n'est membre d'aucun groupe de ce
          serveur (serveur Discord ou rôle manquant).
        </p>
        <button className="link" onClick={community.cancelDiscord}>
          Annuler
        </button>
      </>
    );
  }
  const chosen = group.existing ?? (name.trim() || group.nick || props.discordName);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void community.finishDiscord(group.id, chosen);
      }}
    >
      <p className="hint">
        Connecté avec Discord en tant que <strong>{props.discordName}</strong>.
      </p>
      {groups.length > 1 && (
        <label className="field">
          Groupe
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {group.existing ? (
        <p className="hint">
          Tu es <strong>{group.existing}</strong> dans « {group.name} ».
        </p>
      ) : (
        <label className="field">
          Ton nom de joueur
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={group.nick ?? props.discordName} />
        </label>
      )}
      <div className="row">
        <button type="submit" disabled={community.busy}>
          {community.busy ? "Connexion…" : groups.length > 1 ? `Rejoindre « ${group.name} »` : "Valider"}
        </button>
        <button type="button" className="link" onClick={community.cancelDiscord}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/**
 * Connexion facultative au serveur central d'un groupe d'amis (partage de
 * decks). Sans elle, tout le reste de l'appli fonctionne pareil.
 */
export function CentralPanel(props: { community: Community }) {
  const { community } = props;
  const [url, setUrl] = useState(community.settings?.url ?? CENTRAL_DEFAULT_URL);
  const settings = community.settings;

  return (
    <div className="play-block central-panel">
      <h3>
        Compte Discord <span className="badge">facultatif</span>
      </h3>
      {settings ? (
        <>
          <p className="hint">
            Connecté en tant que <strong>{settings.member.name}</strong> (« {settings.group.name} »).
            <br />
            Serveur : {settings.url}
            {community.status === "error" && (
              <span className="central-offline"> ({community.expired ? "connexion expirée" : "injoignable"})</span>
            )}
            {community.status === "error" && community.error && (
              <>
                <br />
                <span className="central-offline">{community.error}</span>{" "}
                {community.expired ? (
                  <button className="link" onClick={community.disconnect}>
                    Se reconnecter
                  </button>
                ) : (
                  <button className="link" onClick={community.refresh}>
                    Réessayer
                  </button>
                )}
              </>
            )}
          </p>
          {isLegacyCentralUrl(settings.url) && (
            <p className="hint">
              <strong>Le serveur du groupe a déménagé</strong> : l'ancien serveur (Cloudflare) va fermer. Passe au nouveau serveur : tu te
              reconnectes une fois avec Discord, tes decks et l'historique du groupe y sont déjà.{" "}
              <button
                className="link"
                disabled={community.busy}
                onClick={() => {
                  community.disconnect();
                  void community.startDiscord(CENTRAL_DEFAULT_URL);
                }}
              >
                Passer au nouveau serveur
              </button>
            </p>
          )}
          <Devices community={community} />
          <div className="row">
            <button className="link danger" onClick={community.disconnect}>
              Se déconnecter
            </button>
          </div>
        </>
      ) : community.discord?.phase === "waiting" ? (
        <>
          <p className="hint">Autorise la connexion dans ton navigateur (Discord), puis reviens ici : la suite est automatique.</p>
          <button className="link" onClick={community.cancelDiscord}>
            Annuler
          </button>
        </>
      ) : community.discord?.phase === "choose" ? (
        <DiscordChoice community={community} discordName={community.discord.discordName} groups={community.discord.groups} />
      ) : (
        <>
          <p className="hint">
            Connecte-toi avec Discord pour jouer en ligne, partager tes decks et garder l'historique des parties : il suffit d'être
            membre du serveur Discord des amis.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void community.startDiscord(url);
            }}
          >
            <label className="field">
              Adresse du serveur
              <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={CENTRAL_DEFAULT_URL} />
            </label>
            <button type="submit" disabled={!url.trim() || community.busy}>
              {community.busy ? "Connexion…" : "Se connecter avec Discord"}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
