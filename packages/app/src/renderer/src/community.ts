import { useCallback, useEffect, useState } from "react";
import type { CentralDiscordAuth, CentralDiscordGroup, SharedDeck } from "@magic-trims/core";
import type { CentralResult } from "../../shared/api";
import { session } from "./session";
import { storage, type CentralSettings, type SavedDeck } from "./storage";

/**
 * Groupe d'amis sur le serveur central facultatif : connexion et decks
 * partagés. Si le serveur est injoignable, seul l'onglet « Communauté »
 * l'indique ; le reste de l'appli fonctionne comme sans lui.
 */

export interface Community {
  settings: CentralSettings | null;
  status: "off" | "loading" | "ok" | "error";
  error?: string;
  /** Le serveur répond mais refuse le jeton (401) : il faut rejoindre le groupe à nouveau. */
  expired?: boolean;
  decks: SharedDeck[];
  busy: boolean;
  refresh(): void;
  connect(url: string, code: string, name: string): Promise<boolean>;
  /** Connexion Discord en cours (navigateur ouvert, puis choix du groupe et du joueur). */
  discord: DiscordLogin | null;
  /** Ouvre Discord dans le navigateur. `false` : le serveur n'a pas Discord (utiliser le code du groupe). */
  startDiscord(url: string): Promise<boolean>;
  cancelDiscord(): void;
  finishDiscord(groupId: string, name: string): Promise<boolean>;
  disconnect(): void;
  /** Partage (ou met à jour) un de mes decks. */
  share(deck: SavedDeck): Promise<void>;
  unshare(id: string): Promise<void>;
  /** Ce deck est-il partagé par moi ? */
  isSharedByMe(id: string): boolean;
  isMine(deck: SharedDeck): boolean;
}

export type DiscordLogin =
  | { phase: "waiting"; url: string; auth: CentralDiscordAuth }
  | { phase: "choose"; url: string; auth: CentralDiscordAuth; discordName: string; groups: CentralDiscordGroup[] };

/** La connexion Discord expire au bout de 15 minutes côté serveur. */
const DISCORD_WAIT_MS = 10 * 60_000;

function failure<T>(result: CentralResult<T>): string | null {
  return result.ok ? null : result.error;
}

export function useCommunity(): Community {
  const api = window.magic?.central;
  const [settings, setSettings] = useState<CentralSettings | null>(storage.getCentral());
  const [status, setStatus] = useState<Community["status"]>(settings ? "loading" : "off");
  const [error, setError] = useState<string>();
  const [expired, setExpired] = useState(false);
  const [decks, setDecks] = useState<SharedDeck[]>([]);
  const [busy, setBusy] = useState(false);
  const [discord, setDiscord] = useState<DiscordLogin | null>(null);

  // Attend que le navigateur ait terminé la connexion Discord.
  const waiting = discord?.phase === "waiting" ? discord : null;
  useEffect(() => {
    if (!waiting || !api) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > DISCORD_WAIT_MS) {
        setDiscord(null);
        session.toast("Connexion Discord expirée : recommence.");
        return;
      }
      void api.discordPoll(waiting.url, waiting.auth).then((r) => {
        if (!r.ok) {
          setDiscord(null);
          session.toast(`Connexion Discord impossible : ${r.error}`);
        } else if (r.value.status === "ready") {
          setDiscord({ phase: "choose", url: waiting.url, auth: waiting.auth, discordName: r.value.name, groups: r.value.groups });
        }
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [api, waiting]);

  const refresh = useCallback(() => {
    if (!settings) {
      setStatus("off");
      setDecks([]);
      return;
    }
    if (!api) {
      setStatus("error");
      setError("le serveur central n'est accessible que dans l'appli Windows.");
      return;
    }
    setStatus("loading");
    void api.listDecks(settings).then((r) => {
      if (r.ok) {
        setDecks(r.value);
        setExpired(false);
        setStatus("ok");
      } else {
        setError(r.error);
        setExpired(r.status === 401);
        setStatus("error");
      }
    });
  }, [api, settings]);

  useEffect(refresh, [refresh]);

  const connect = async (url: string, code: string, name: string) => {
    if (!api) {
      session.toast("Le serveur central n'est accessible que dans l'appli Windows.");
      return false;
    }
    setBusy(true);
    try {
      const r = await api.join(url, code, name);
      if (!r.ok) {
        session.toast(`Impossible de rejoindre le groupe : ${r.error}`);
        return false;
      }
      const next: CentralSettings = { url: r.value.url, token: r.value.token, member: r.value.member, group: r.value.group };
      storage.setCentral(next);
      setSettings(next);
      session.toast(`Tu as rejoint le groupe « ${r.value.group.name} ».`, "info");
      return true;
    } finally {
      setBusy(false);
    }
  };

  const startDiscord = async (url: string) => {
    if (!api) {
      session.toast("Le serveur central n'est accessible que dans l'appli Windows.");
      return true;
    }
    setBusy(true);
    try {
      const r = await api.discordStart(url);
      if (!r.ok) {
        session.toast(`Connexion impossible : ${r.error}`);
        return true;
      }
      if (!r.value.discord) return false;
      setDiscord({ phase: "waiting", url, auth: r.value.auth });
      return true;
    } finally {
      setBusy(false);
    }
  };

  const finishDiscord = async (groupId: string, name: string) => {
    if (!api || discord?.phase !== "choose") return false;
    setBusy(true);
    try {
      const r = await api.discordJoin(discord.url, discord.auth, groupId, name);
      if (!r.ok) {
        session.toast(`Impossible de rejoindre le groupe : ${r.error}`);
        return false;
      }
      const next: CentralSettings = { url: r.value.url, token: r.value.token, member: r.value.member, group: r.value.group };
      storage.setCentral(next);
      setSettings(next);
      setDiscord(null);
      session.toast(`Tu as rejoint le groupe « ${r.value.group.name} ».`, "info");
      return true;
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () => {
    storage.setCentral(null);
    setSettings(null);
  };

  const share = async (deck: SavedDeck) => {
    if (!api || !settings) return;
    setBusy(true);
    const r = await api.shareDeck(settings, { id: deck.id, name: deck.name, text: deck.text, deck: deck.deck });
    setBusy(false);
    const err = failure(r);
    if (err) return session.toast(`Partage impossible : ${err}`);
    session.toast(`« ${deck.name} » est partagé avec le groupe.`, "info");
    refresh();
  };

  const unshare = async (id: string) => {
    if (!api || !settings) return;
    setBusy(true);
    const r = await api.unshareDeck(settings, id);
    setBusy(false);
    const err = failure(r);
    if (err) return session.toast(`Retrait impossible : ${err}`);
    refresh();
  };

  const isMine = (deck: SharedDeck) => deck.owner.id === settings?.member.id;
  const isSharedByMe = (id: string) => decks.some((d) => d.id === id && isMine(d));

  return {
    settings,
    status,
    ...(error !== undefined ? { error } : {}),
    ...(expired ? { expired } : {}),
    decks,
    busy,
    refresh,
    connect,
    discord,
    startDiscord,
    cancelDiscord: () => setDiscord(null),
    finishDiscord,
    disconnect,
    share,
    unshare,
    isSharedByMe,
    isMine,
  };
}
