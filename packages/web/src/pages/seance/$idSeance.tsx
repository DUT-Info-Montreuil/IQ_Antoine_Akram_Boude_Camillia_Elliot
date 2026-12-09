import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { EVENTS } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useSocketConnection } from "@razzia/web/features/game/hooks/useSocketConnection"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import { createStatus } from "@razzia/web/features/game/utils/createStatus"
import AttenteSeance from "@razzia/web/features/seance/components/AttenteSeance"
import {
  lireSeanceEtudiant,
  oublierSeanceEtudiant,
  rejoindreSeance,
} from "@razzia/web/features/seance/etudiant"
import { ApiError } from "@razzia/web/lib/api"

/**
 * S2 (CU 2.2, étape 6) : connexion à la séance avec le ticket (player:login),
 * puis attente du quiz. Dès qu'un quiz est ouvert, l'étudiant y est inscrit
 * d'office (game:successJoin) et passe à l'écran de partie.
 */
const AttenteSeancePage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { updatePlayer } = usePlayerStore()
  const { setQuestionStates } = useQuestionStore()
  const [seance] = useState(lireSeanceEtudiant)
  const [inscrit, setInscrit] = useState(false)
  const connexionEnvoyee = useRef(false)
  const { t } = useTranslation()

  useSocketConnection()

  const quitter = (cle: string) => {
    oublierSeanceEtudiant()
    toast.error(t(cle))
    void navigate({ to: "/" })
  }

  useEffect(() => {
    if (!isConnected) {
      connexionEnvoyee.current = false

      return
    }

    if (connexionEnvoyee.current) {
      return
    }

    connexionEnvoyee.current = true

    if (!seance) {
      void navigate({ to: "/" })

      return
    }

    // Le ticket ne sert qu'une fois : après un rechargement ou une coupure, on
    // en redemande un (le serveur reconnaît l'inscription et garde le pseudo).
    const { joinTicket } = usePlayerStore.getState()

    updatePlayer({ joinTicket: null })

    const ticket = joinTicket
      ? Promise.resolve(joinTicket)
      : rejoindreSeance(seance.idSeance, seance.pseudo).then((r) => r.ticket)

    ticket
      .then((valeur) => socket.emit(EVENTS.PLAYER.LOGIN, { ticket: valeur }))
      .catch((erreur: unknown) => {
        quitter(
          erreur instanceof ApiError
            ? erreur.key
            : "errors:seance.rejoindreImpossible",
        )
      })
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, seance, socket])

  useEvent(EVENTS.PLAYER.SEANCE_JOINED, () => {
    setInscrit(true)
  })

  useEvent(EVENTS.GAME.SUCCESS_JOIN, ({ gameId, username, gameMode }) => {
    localStorage.setItem("game_id", gameId)
    updatePlayer({
      gameId,
      gameMode,
      joinTicket: null,
      player: { username, points: 0 },
      status: createStatus(STATUS.WAIT, { text: "game:waitingForPlayers" }),
    })
    void navigate({ to: "/party/$gameId", params: { gameId }, replace: true })
  })

  // Déjà dans le quiz (autre onglet, rechargement) : reprise de son état.
  useEvent(
    EVENTS.PLAYER.SUCCESS_RECONNECT,
    ({ gameId, gameMode, status, player, currentQuestion }) => {
      localStorage.setItem("game_id", gameId)
      updatePlayer({
        gameId,
        gameMode,
        status: createStatus(status.name, status.data),
        player,
      })
      setQuestionStates(currentQuestion)
      void navigate({ to: "/party/$gameId", params: { gameId }, replace: true })
    },
  )

  useEvent(EVENTS.GAME.RESET, quitter)

  if (!seance) {
    return null
  }

  return (
    <AttenteSeance
      pseudo={seance.pseudo}
      titreCours={seance.titreCours}
      connecte={isConnected && inscrit}
    />
  )
}

export const Route = createFileRoute("/seance/$idSeance")({
  component: AttenteSeancePage,
})
