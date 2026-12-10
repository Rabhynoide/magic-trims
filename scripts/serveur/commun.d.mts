// Types de commun.mjs pour verifier-bots.mts (les scripts .mjs restent lançables par Node seul).
export function ok(msg: string): void;
export function ko(msg: string): void;
export function nombreEchecs(): number;
export function bilan(): never;
export function api(base: URL, method: string, path: string, options?: { token?: string; body?: unknown }): Promise<{ status: number; json: any }>;
export function sante(base: URL): Promise<{ ok: true; version: string; engine: number; protocol: number; tables: number; maxTables: number }>;
export function connexionDiscord(base: URL, appareil: string, groupeVoulu?: string): Promise<{ token: string; deviceId: string; member: { name: string }; groupe: { id: string; name: string } }>;
export function retirerAppareil(base: URL, token: string, deviceId: string, appareil: string): Promise<void>;
