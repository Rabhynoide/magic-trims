/** « Aujourd'hui, 17:48 », « Hier, 22:14 », « Vendredi, 21:40 », « 20/12, 20:55 » (année ajoutée si ce n'est pas la même). */
export function dateRelative(quand: number, maintenant = Date.now()): string {
  const d = new Date(quand);
  const jour = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000;
  const reference = new Date(maintenant);
  const ecart = jour(reference) - jour(d);
  const heure = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (ecart === 0) return `Aujourd'hui, ${heure}`;
  if (ecart === 1) return `Hier, ${heure}`;
  if (ecart > 1 && ecart < 7) {
    const nom = d.toLocaleDateString("fr-FR", { weekday: "long" });
    return `${nom[0]!.toUpperCase()}${nom.slice(1)}, ${heure}`;
  }
  const annee = d.getFullYear() === reference.getFullYear() ? {} : { year: "numeric" as const };
  return `${d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", ...annee })}, ${heure}`;
}
