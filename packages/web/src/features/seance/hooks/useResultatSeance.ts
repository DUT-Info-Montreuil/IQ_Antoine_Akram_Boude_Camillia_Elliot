import { useQuery } from "@tanstack/react-query"
import { useRef, useState } from "react"
import type { ContexteSeance } from "@razzia/web/features/seance/contexte"
import { EVENTS } from "@razzia/common/constants"
import { STATUS, type Status } from "@razzia/common/types/game/status"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { quizQuery } from "@razzia/web/features/quiz/queries"

/**
 * Résultat après la question en séance (E5b, SCRUM-33).
 *
 * MOCK en attendant SCRUM-111 : le moteur ignore encore modeAffichage et passe
 * toujours par le classement. Le front saute donc lui-même le classement
 * (« Question suivante ») et le résultat (mode AUCUN) en renvoyant
 * manager:advance. À retirer quand le moteur le fera.
 */
export const useResultatSeance = (
  contexte: ContexteSeance,
  gameId: string | null,
) => {
  const { socket } = useSocket()
  const quiz = useQuery({
    ...quizQuery(contexte.quiz ?? 0),
    enabled: Boolean(contexte.seance && contexte.quiz),
  })
  const [nbReponses, setNbReponses] = useState(0)
  const [connectes, setConnectes] = useState(0)
  const sauterClassement = useRef(false)
  const mode = quiz.data?.modeAffichage

  useEvent(EVENTS.GAME.PLAYER_ANSWER, setNbReponses)

  const avancer = () => {
    if (gameId) {
      socket.emit(EVENTS.MANAGER.ADVANCE, { gameId })
    }
  }

  /** Vrai si le statut reçu ne doit pas être affiché. */
  const intercepter = (name: Status, data: unknown) => {
    if (!contexte.seance) {
      return false
    }

    if (name === STATUS.SELECT_ANSWER) {
      setNbReponses(0)
      setConnectes((data as { totalPlayer: number }).totalPlayer)
    }

    const sauter =
      (name === STATUS.SHOW_RESPONSES && mode === "AUCUN") ||
      (name === STATUS.SHOW_LEADERBOARD && sauterClassement.current)

    sauterClassement.current = name === STATUS.SHOW_RESPONSES && sauter

    if (sauter) {
      avancer()
    }

    return sauter
  }

  const questionSuivante = () => {
    sauterClassement.current = true
    avancer()
  }

  return {
    intercepter,
    avancer,
    questionSuivante,
    nbReponses,
    connectes,
    avecStatistiques: mode !== "CLASSEMENT",
  }
}
