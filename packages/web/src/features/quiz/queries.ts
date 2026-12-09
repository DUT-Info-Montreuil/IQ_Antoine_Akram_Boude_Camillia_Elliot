import { queryOptions } from "@tanstack/react-query"
import type { QuizSaisie } from "@razzia/web/features/quiz/types"
import { API_COURS_MOCK } from "@razzia/web/features/cours/queries"
import {
  expressionsHttp,
  expressionsMock,
  quizHttp,
  quizMock,
} from "@razzia/web/features/quiz/api"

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
