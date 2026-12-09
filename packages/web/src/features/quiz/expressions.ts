import type {
  ExpressionSaisie,
  ReponseTestExpression,
} from "@razzia/web/features/quiz/types"
import { normaliserReponse } from "@razzia/web/features/quiz/validation"

/** Résultat du test d'un exemple de réponse sur toutes les expressions. */
export interface ResultatExemple {
  texte: string
  nettoye: string
  /** Numéros (à partir de 1) des expressions qui reconnaissent l'exemple. */
  reconnuePar: number[]
  /** Points de la meilleure expression reconnue, null si « À corriger ». */
  points: number | null
}

interface Combinaison {
  expressions: ExpressionSaisie[]
  /** Réponse du test de chaque expression, null si elle n'a pas pu être testée. */
  resultatsParExpression: Array<ReponseTestExpression | null>
  exemples: string[]
}

/**
 * Combine les réponses de POST /api/quiz/expressions/test (un appel par
 * expression) : chaque exemple rapporte les points de la meilleure expression
 * qui le reconnaît (CU 1.3), sinon il reste à corriger à la main. Une
 * expression en erreur est ignorée.
 */
export const combinerResultats = ({
  expressions,
  resultatsParExpression,
  exemples,
}: Combinaison): ResultatExemple[] =>
  exemples.map((texte, indexExemple) => {
    const reconnuePar = expressions.flatMap((_, indexExpression) =>
      resultatsParExpression[indexExpression]?.resultats[indexExemple]?.reconnu
        ? [indexExpression + 1]
        : [],
    )
    const points = reconnuePar.map((numero) => expressions[numero - 1].points)

    return {
      texte,
      nettoye: normaliserReponse(texte),
      reconnuePar,
      points: points.length === 0 ? null : Math.max(...points),
    }
  })
