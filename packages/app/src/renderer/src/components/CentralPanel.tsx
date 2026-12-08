import { useEffect, useState } from "react";
import type { CentralDevice, CentralDiscordGroup } from "@magic-trims/core";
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

/** Après Discord : choix du groupe (serveur Discord), puis du joueur (nouveau ou ancien compte à reprendre). */
function DiscordChoice(props: { community: Community; discordName: string; groups: CentralDiscordGroup[] }) {
  const { community, groups } = props;
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const group = groups.find((g) => g.id === groupId);
  const [name, setName] = useState("");
  const [claim, setClaim] = useState("");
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
  const chosen = group.existing ?? (claim || name.trim() || group.nick || props.discordName);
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
        <>
          {group.claimable.length > 0 && (
            <label className="field">
              Reprendre un ancien joueur (tes decks et parties)
              <select value={claim} onChange={(e) => setClaim(e.target.value)}>
                <option value="">Non, nouveau joueur</option>
                {group.claimable.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!claim && (
            <label className="field">
              Ton nom dans le groupe
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={group.nick ?? props.discordName} />
            </label>
          )}
        </>
      )}
      <div className="row">
        <button type="submit" disabled={community.busy}>
          {community.busy ? "Connexion…" : `Rejoindre « ${group.name} »`}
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
export function CentralPanel(props: { community: Community; name: string }) {
  const { community, name } = props;
  const [url, setUrl] = useState(community.settings?.url ?? "");
  const [code, setCode] = useState("");
  /** Le serveur n'a pas Discord : ancien mode avec le code du groupe. */
  const [codeMode, setCodeMode] = useState(false);
  const settings = community.settings;

  return (
    <div className="play-block central-panel">
      <h3>
        Groupe d'amis <span className="badge">facultatif</span>
      </h3>
      {settings ? (
        <>
          <p className="hint">
            Groupe <strong>« {settings.group.name} »</strong>, en tant que <strong>{settings.member.name}</strong>.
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
          <Devices community={community} />
          <div className="row">
            <button className="link danger" onClick={community.disconnect}>
              Quitter le groupe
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
            Un serveur central permet de partager vos decks entre amis. Demande l'adresse du serveur à celui qui l'héberge, puis
            connecte-toi avec Discord : l'accès au groupe vient de ton appartenance à son serveur Discord.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (codeMode) void community.connect(url, code, name).then((ok) => ok && setCode(""));
              else void community.startDiscord(url).then((discordOk) => !discordOk && setCodeMode(true));
            }}
          >
            <label className="field">
              Adresse du serveur
              <input
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setCodeMode(false);
                }}
                placeholder="ex. magic-trims-central.toto.workers.dev"
              />
            </label>
            {codeMode && (
              <>
                <p className="hint">Ce serveur n'a pas la connexion Discord : utilise le code du groupe.</p>
                <label className="field">
                  Code du groupe
                  <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ex. K7Q2M-9XRTA" />
                </label>
              </>
            )}
            <button type="submit" disabled={(codeMode && !name) || !url.trim() || (codeMode && !code.trim()) || community.busy}>
              {community.busy ? "Connexion…" : codeMode ? "Rejoindre le groupe" : "Se connecter avec Discord"}
            </button>
            {codeMode && !name && <p className="hint">Choisis d'abord ton nom.</p>}
          </form>
        </>
      )}
    </div>
  );
}
