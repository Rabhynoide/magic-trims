/** « de Bruno », « d'Alice » : l'élision devant une voyelle, pour les noms de joueurs et de cartes. */
export const de = (nom: string): string => (/^[aeiouœæ]/i.test(nom.normalize("NFD")) ? `d'${nom}` : `de ${nom}`);
