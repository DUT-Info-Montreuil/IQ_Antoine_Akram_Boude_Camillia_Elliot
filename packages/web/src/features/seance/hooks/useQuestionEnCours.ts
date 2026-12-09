import { useEffect, useState } from "react"
import type { Phase } from "@razzia/web/features/seance/question"
import { EVENTS } from "@razzia/common/constants"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"

/**
 * Secondes restantes. En réponse, le serveur envoie game:cooldown chaque
 * seconde : il fait foi. En lecture, il n'envoie rien : on décompte localement.
 */
export const useTempsRestant = (phase: Phase, duree: number) => {
  const [restant, setRestant] = useState(duree)

  useEvent(EVENTS.GAME.COOLDOWN, (secondes) => {
    if (phase === "reponse") {
      setRestant(secondes)
    }
  })

  useEffect(() => {
    if (phase !== "lecture") {
      return undefined
    }

    const minuteur = setInterval(() => {
      setRestant((valeur) => Math.max(0, valeur - 1))
    }, 1000)

    return () => clearInterval(minuteur)
  }, [phase])

  return restant
}

/**
 * Numéro de la question (1 / 4). GameWrapper, qui le tient à jour chez Razzia,
 * n'est pas affiché pendant la question en séance : on écoute donc aussi
 * game:updateQuestion.
 */
export const useNumeroQuestion = () => {
  const { questionStates, setQuestionStates } = useQuestionStore()

  useEvent(EVENTS.GAME.UPDATE_QUESTION, setQuestionStates)

  return questionStates
}
