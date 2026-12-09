import type { Answer, Player, Question } from "@razzia/common/types/game"
import { NO_TIME_LIMIT } from "@razzia/common/constants"
import { QUESTION_SCORING } from "@razzia/socket/services/scoring"
import { SECOND_MS } from "@razzia/socket/utils/sleep"

export type ScoredPlayer = Player & {
  lastCorrect: boolean
  lastPoints: number
}

export const countAnswers = (answers: Answer[]): Record<number, number> => {
  const answerIds = answers.flatMap((answer) => answer.answerIds)

  return answerIds.reduce<Record<number, number>>((acc, id) => {
    acc[id] = (acc[id] ?? 0) + 1

    return acc
  }, {})
}

/**
 * IQ (SCRUM-32) : temps compté à qui n'a pas répondu, pour le départage des
 * ex æquo : toute la durée de la question (sans limite de temps : le plus long
 * temps de réponse reçu), jamais moins que les joueurs qui ont répondu.
 */
const tempsSansReponse = (question: Question, answers: Answer[]) => {
  const plusLong = Math.max(0, ...answers.map((a) => a.tempsReponseMs ?? 0))

  if (question.time === NO_TIME_LIMIT || !Number.isFinite(question.time)) {
    return plusLong
  }

  return Math.max(question.time * SECOND_MS, plusLong)
}

/**
 * IQ (SCRUM-32) : ordre du classement. Plus de points d'abord ; à points
 * égaux, le temps de réponse cumulé le plus court (dossier, CU 2.3) ; à
 * égalité parfaite, l'ordre d'arrivée dans la partie (tri stable).
 */
export const comparerJoueurs = (a: Player, b: Player) =>
  b.points - a.points || (a.tempsCumuleMs ?? 0) - (b.tempsCumuleMs ?? 0)

/**
 * IQ (SCRUM-32) : rang de chaque joueur d'un classement déjà trié. Deux
 * joueurs à égalité parfaite (mêmes points, même temps cumulé) partagent le
 * même rang, le suivant prend le rang de sa place (1, 2, 2, 4).
 */
export const calculerRangs = (classement: Player[]): number[] => {
  const rangs: number[] = []

  classement.forEach((joueur, index) => {
    const egalitePrecedent =
      index > 0 && comparerJoueurs(classement[index - 1], joueur) === 0

    rangs.push(egalitePrecedent ? rangs[index - 1] : index + 1)
  })

  return rangs
}

export const scoreQuestion = (
  question: Question,
  players: Player[],
  answers: Answer[],
): ScoredPlayer[] => {
  const sansReponse = tempsSansReponse(question, answers)

  const scored = players.map((player) => {
    const playerAnswer = answers.find((a) => a.playerId === player.id)

    player.tempsCumuleMs =
      (player.tempsCumuleMs ?? 0) +
      (playerAnswer ? (playerAnswer.tempsReponseMs ?? 0) : sansReponse)

    // IQ : points de classement déjà calculés par ScoreService (barème,
    // rapidité, pénalité), gardés tels quels : ce sont ceux de la base.
    if (playerAnswer?.pointsFixes) {
      const points = Math.round(playerAnswer.points)
      const isCorrect = points > 0

      player.points = Math.max(0, player.points + points)
      player.streak = isCorrect ? player.streak + 1 : 0

      return { ...player, lastCorrect: isCorrect, lastPoints: points }
    }

    const scoreMultiplier = (() => {
      if (!playerAnswer) {
        return 0
      }

      const scoring = QUESTION_SCORING[question.type]

      return scoring(question, playerAnswer.answerIds)
    })()

    const points = Math.round((playerAnswer?.points ?? 0) * scoreMultiplier)
    const isCorrect = scoreMultiplier > 0
    const penalty = !isCorrect && playerAnswer ? (question.penalty ?? 0) : 0

    player.points = Math.max(0, player.points + points - penalty)
    player.streak = isCorrect ? player.streak + 1 : 0

    return {
      ...player,
      lastCorrect: isCorrect,
      // IQ (SCRUM-36) : 0 et non -0 sans pénalité (affiché à l’étudiant).
      lastPoints: isCorrect ? points : 0 - penalty,
    }
  })

  return scored.sort(comparerJoueurs)
}
