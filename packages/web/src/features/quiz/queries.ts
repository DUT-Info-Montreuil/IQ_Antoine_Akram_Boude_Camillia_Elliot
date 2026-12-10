import { queryOptions } from "@tanstack/react-query"
import { StatusCodes } from "http-status-codes"
import type {
  ExpressionSaisie,
  QuizSaisie,
  ReponseTestExpression,
} from "@razzia/web/features/quiz/types"
import { API_COURS_MOCK } from "@razzia/web/features/cours/queries"
import {
  expressionsHttp,
  expressionsMock,
  quizHttp,
  quizMock,
} from "@razzia/web/features/quiz/api"
import { erreurLocale } from "@razzia/web/features/quiz/expressions"
import { ApiError } from "@razzia/web/lib/api"

const source = API_COURS_MOCK ? quizMock : quizHttp

const sourceExpressions = API_COURS_MOCK ? expressionsMock : expressionsHttp

export const quizKeys = {
  detail: (idQuiz: number) => ["quiz", idQuiz] as const,
}

export const quizQuery = (idQuiz: number) =>
  queryOptions({
    queryKey: quizKeys.detail(idQuiz),
    queryFn: () => source.obtenir(idQuiz),
  })

export const creerQuiz = ({
  idCours,
  saisie,
}: {
  idCours: number
  saisie: QuizSaisie
}) => source.creer(idCours, saisie)

export const modifierQuiz = ({
  idQuiz,
  saisie,
}: {
  idQuiz: number
  saisie: QuizSaisie
}) => source.modifier(idQuiz, saisie)

export const supprimerQuiz = (idQuiz: number) => source.supprimer(idQuiz)

/** Teste une expression sur des exemples (mock ou POST /api/quiz/expressions/test). */
export const testerExpression = ({
  motif,
  exemples,
}: {
  motif: string
  exemples: string[]
}) => sourceExpressions.tester(motif, exemples)

export interface TestDesExpressions {
  /** Réponse de chaque expression, null si vide ou refusée. */
  resultatsParExpression: Array<ReponseTestExpression | null>
  /** Clé d'erreur de chaque expression refusée (localement ou par un 400), sinon null. */
  erreurs: Array<string | null>
}

interface Essai {
  reponse: ReponseTestExpression | null
  erreur: string | null
}

const essayer = async (motif: string, exemples: string[]): Promise<Essai> => {
  if (!motif.trim()) {
    return { reponse: null, erreur: null }
  }

  const locale = erreurLocale(motif)

  if (locale) {
    return { reponse: null, erreur: locale }
  }

  try {
    return {
      reponse: await testerExpression({ motif, exemples }),
      erreur: null,
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === StatusCodes.BAD_REQUEST) {
      return { reponse: null, erreur: error.key }
    }

    throw error
  }
}

/**
 * Un appel par expression non vide, en parallèle (le contrat teste un motif à
 * la fois). Une expression que le front sait déjà invalide ou non supportée
 * par RE2 n'est pas envoyée : son erreur locale lui est rattachée, comme celle
 * d'un 400. Une autre erreur (réseau, 401, 403…) fait échouer tout le test.
 */
export const testerExpressions = async ({
  expressions,
  exemples,
}: {
  expressions: ExpressionSaisie[]
  exemples: string[]
}): Promise<TestDesExpressions> => {
  const essais = await Promise.all(
    expressions.map((e) => essayer(e.motif, exemples)),
  )

  return {
    resultatsParExpression: essais.map((e) => e.reponse),
    erreurs: essais.map((e) => e.erreur),
  }
}
