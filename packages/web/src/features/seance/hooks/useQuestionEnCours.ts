import { useEffect, useState } from "react"
import type { Phase } from "@razzia/web/features/seance/question"
import { EVENTS } from "@razzia/common/constants"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import { secondesAffichees } from "@razzia/web/features/seance/reprise"

const PAS_DECOMPTE_MS = 250

/**
 * Secondes restantes. En réponse, le serveur envoie game:cooldown chaque
 * seconde : sa valeur l'emporte dès qu'elle arrive. Entre deux envois (et
 * pendant une coupure, SCRUM-26), on décompte localement à partir de la
 * dernière valeur reçue. En lecture, le serveur n'envoie rien.
 */
export const useTempsRestant = (phase: Phase, duree: number) => {
  const [repere, setRepere] = useState(() => ({
    serveur: duree,
    recuA: Date.now(),
  }))
  const [restant, setRestant] = useState(duree)

  useEvent(EVENTS.GAME.COOLDOWN, (secondes) => {
    if (phase === "reponse") {
      setRepere({ serveur: secondes, recuA: Date.now() })
      setRestant(secondes)
    }
  })

  // Toutes les 250 ms, mais l'état ne change (et l'écran ne se redessine) que
  // quand la seconde affichée change.
  useEffect(() => {
    const minuteur = setInterval(() => {
      const valeur = secondesAffichees({ ...repere, maintenant: Date.now() })

      setRestant((avant) => (avant === valeur ? avant : valeur))
    }, PAS_DECOMPTE_MS)

    return () => clearInterval(minuteur)
  }, [repere])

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
