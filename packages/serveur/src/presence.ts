import type { MemberPresence, OnlineMember } from "@magic-trims/core";
import type { TableInfo } from "./tables.js";

/** Un battement d'appli plus vieux que ce délai : le membre n'est plus en ligne. */
export const PRESENCE_TTL_MS = 60_000;

interface Beat {
  at: number;
  active: boolean;
}

/**
 * Présence des membres, en mémoire (rien n'est sauvegardé : un redémarrage du serveur la vide, les applis la
 * rétablissent au battement suivant). L'appli bat toutes les 20 s en disant si elle a servi récemment.
 * « En partie » se déduit des tables : le membre y est assis et connecté, même sans battement.
 */
export class Presence {
  private readonly beats = new Map<string, Beat>();

  constructor(private readonly now: () => number = Date.now) {}

  beat(memberId: string, active: boolean): void {
    this.beats.set(memberId, { at: this.now(), active });
  }

  /** États des membres d'un groupe ; les tables sont celles du groupe. */
  list(members: { id: string; name: string }[], tables: TableInfo[], me: string): OnlineMember[] {
    const now = this.now();
    for (const [id, b] of this.beats) if (now - b.at > PRESENCE_TTL_MS) this.beats.delete(id);
    return members.map((m) => {
      const seat = tables.find((t) => !t.finished && t.players.some((p) => p.account === m.id && p.connected));
      const beat = this.beats.get(m.id);
      let presence: MemberPresence = beat ? (beat.active ? "en-ligne" : "absent") : "hors-ligne";
      if (seat) presence = seat.started ? "en-partie" : beat?.active === false ? "absent" : "en-ligne";
      return {
        name: m.name,
        me: m.id === me,
        presence,
        ...(seat ? { table: { id: seat.id, started: seat.started } } : {}),
      };
    });
  }
}
