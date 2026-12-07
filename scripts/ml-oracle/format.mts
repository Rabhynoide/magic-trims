// Format commun : genres de tâche, invites (prompts) et version. Partagé par le générateur, le validateur et le notebook (copie dans invites.json).
export const FORMAT_VERSION = 1;
export const TASKS = ["sort", "declencheur", "activee", "statique"] as const;
export type Tache = (typeof TASKS)[number];
export const CONSIGNES: Record<Tache, string> = {
  sort: "Convertis ce texte Oracle de sort Magic en JSON {targets, effects, ...} lu par le moteur Magic Trims.",
  declencheur: "Convertis cette capacité déclenchée Magic en JSON {condition, effects, ...} lu par le moteur Magic Trims.",
  activee: "Convertis cette capacité activée Magic en JSON {cost, effects, ...} lu par le moteur Magic Trims.",
  statique: "Convertis cette capacité statique Magic en JSON lu par le moteur Magic Trims.",
};
export const invite = (task: Tache, input: string) => `${CONSIGNES[task]}\n\nTexte : ${input}`;
