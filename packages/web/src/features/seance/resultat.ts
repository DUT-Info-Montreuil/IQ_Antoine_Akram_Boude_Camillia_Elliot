/** Résultat après la question, au projecteur (CU 2.1, écran E5b, SCRUM-33). */
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"

/** Statistiques envoyées par le moteur avec le statut SHOW_STATS. */
export type Statistiques = Pick<
  ManagerStatusDataMap["SHOW_STATS"],
  | "solutions"
  | "repartition"
  | "pourcentages"
  | "totalReponses"
  | "totalJoueurs"
>

/** Pourcentage entier, 0 sans réponse. */
export const pourcentage = (nombre: number, total: number) =>
  total > 0 ? Math.round((nombre * 100) / total) : 0

/**
 * Part des étudiants qui ont « mis dans le mille ». Avec une seule bonne
 * réponse, c'est la part de sa proposition ; avec plusieurs, la répartition ne
 * suffit pas (null) : il faudrait le nombre de réponses entièrement justes.
 */
export const partCorrecte = ({
  solutions,
  repartition,
  totalReponses,
}: Statistiques) =>
  solutions.length === 1
    ? pourcentage(repartition.at(solutions[0]) ?? 0, totalReponses)
    : null
