/** Résultat après la question, au projecteur (CU 2.1, écran E5b, SCRUM-33). */

/**
 * Statistiques d'un lancement, contrat du dossier de conception
 * (GET /api/lancements/{id}/statistiques et statut SHOW_STATS).
 */
export interface Statistiques {
  idLancement: number | null
  /** Indices des bonnes propositions. */
  bonneReponse: number[]
  /** Étudiants qui ont répondu. */
  nbReponses: number
  /** Étudiants entièrement justes ; null si inconnu. */
  nbCorrectes: number | null
  /** Nombre de fois où chaque proposition a été cochée. */
  repartition: Array<{ option: number; nombre: number }>
}

/**
 * MOCK en attendant SHOW_STATS (SCRUM-111) : reconstruit les statistiques à
 * partir de l'écran Razzia SHOW_RESPONSES, qui ne donne que le nombre de
 * coches par proposition. nbReponses vient du dernier game:playerAnswer.
 * Sans le back, nbCorrectes n'est exact qu'avec une seule bonne réponse.
 */
export const statistiquesDepuisReponses = (
  reponses: {
    responses: Record<number, number>
    solutions?: number[]
    answers: string[]
  },
  nbReponses: number,
): Statistiques => {
  const repartition = reponses.answers.map((_, option) => ({
    option,
    nombre: reponses.responses[option] ?? 0,
  }))
  const solutions = reponses.solutions ?? []
  const nbCorrectes =
    solutions.length === 1 ? (reponses.responses[solutions[0]] ?? 0) : null
  const plusCochee = Math.max(0, ...repartition.map((r) => r.nombre))

  return {
    idLancement: null,
    bonneReponse: solutions,
    nbReponses: Math.max(nbReponses, plusCochee),
    nbCorrectes,
    repartition,
  }
}

/** Pourcentage entier, 0 sans réponse. */
export const pourcentage = (nombre: number, total: number) =>
  total > 0 ? Math.round((nombre * 100) / total) : 0
