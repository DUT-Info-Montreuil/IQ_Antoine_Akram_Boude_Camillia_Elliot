import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { EVENTS } from "@razzia/common/constants"
import { STATUS, type StatusDataMap } from "@razzia/common/types/game/status"
import GameWrapper from "@razzia/web/features/game/components/GameWrapper"
import {
  socketClient,
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useSocketConnection } from "@razzia/web/features/game/hooks/useSocketConnection"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import {
  GAME_STATE_COMPONENTS,
  isKeyOf,
} from "@razzia/web/features/game/utils/constants"
import {
  createStatus,
  type Status,
} from "@razzia/web/features/game/utils/createStatus"

const DELAI_CLOTURE_MS = 2000

const PlayerGamePage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { gameId: gameIdParam } = useParams({ from: "/party/$gameId" })
  const { status, updatePlayer, resetPlayer } = usePlayerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const syncedRef = useRef(false)
  const statutDiffere = useRef<Status<StatusDataMap> | null>(null)
  const minuteurCloture = useRef<ReturnType<typeof setTimeout>>(undefined)

  useSocketConnection()

  useEffect(() => {
    if (!isConnected) {
      syncedRef.current = false

      return
    }

    if (syncedRef.current) {
      return
    }

    syncedRef.current = true

    const { joinTicket } = usePlayerStore.getState()

    if (joinTicket) {
      socket.emit(EVENTS.PLAYER.LOGIN, { ticket: joinTicket })

      return
    }

    socket.emit(EVENTS.PLAYER.RECONNECT, { gameId: gameIdParam })
  }, [isConnected, gameIdParam, socket])

  useEvent(
    EVENTS.GAME.SUCCESS_JOIN,
    ({ gameId: joinedGameId, username, gameMode }) => {
      updatePlayer({
        gameId: joinedGameId,
        gameMode,
        joinTicket: null,
        player: { username, points: 0 },
        status: createStatus(STATUS.WAIT, { text: "game:waitingForPlayers" }),
      })

      // IQ (SCRUM-64) : inscrit d'office au quiz suivant de la séance. On met
      // l'URL à jour pour qu'un rechargement rejoigne la nouvelle partie.
      if (joinedGameId !== gameIdParam) {
        localStorage.setItem("game_id", joinedGameId)
        void navigate({
          to: "/party/$gameId",
          params: { gameId: joinedGameId },
          replace: true,
        })
      }
    },
  )

  useEvent(
    EVENTS.PLAYER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      gameMode,
      status: reconnectStatus,
      player,
      currentQuestion,
    }) => {
      // L'état du serveur fait foi : on oublie un statut différé par la clôture.
      clearTimeout(minuteurCloture.current)
      statutDiffere.current = null
      updatePlayer({
        gameId: reconnectGameId,
        gameMode,
        status: createStatus(reconnectStatus.name, reconnectStatus.data),
        player,
      })
      setQuestionStates(currentQuestion)
    },
  )

  // IQ (SCRUM-31) : à la clôture (fin du temps ou clôture par l'enseignant),
  // le serveur envoie directement le résultat. Un étudiant encore sur la
  // question voit d'abord « Temps écoulé », puis le statut suivant.
  useEffect(() => () => clearTimeout(minuteurCloture.current), [])

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (!(name in GAME_STATE_COMPONENTS)) {
      return
    }

    const statut: Status<StatusDataMap> = createStatus(name, data)

    if (statutDiffere.current) {
      statutDiffere.current = statut

      return
    }

    const surLaQuestion =
      usePlayerStore.getState().status?.name === STATUS.SELECT_ANSWER

    if (surLaQuestion && name !== STATUS.SELECT_ANSWER) {
      statutDiffere.current = statut
      updatePlayer({
        status: createStatus(STATUS.WAIT, { text: "game:questionClose" }),
      })
      minuteurCloture.current = setTimeout(() => {
        updatePlayer({ status: statutDiffere.current })
        statutDiffere.current = null
      }, DELAI_CLOTURE_MS)

      return
    }

    updatePlayer({ status: statut })
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    localStorage.removeItem("game_pin")
    localStorage.removeItem("game_id")
    navigate({ to: "/" })
    resetPlayer()
    setQuestionStates(null)
    toast.error(t(message))
  })

  if (!gameIdParam) {
    return null
  }

  const CurrentComponent =
    status && isKeyOf(GAME_STATE_COMPONENTS, status.name)
      ? GAME_STATE_COMPONENTS[status.name]
      : null

  if (!status) {
    return null
  }

  return (
    <GameWrapper statusName={status.name}>
      {CurrentComponent && <CurrentComponent data={status.data as never} />}
    </GameWrapper>
  )
}

export const Route = createFileRoute("/party/$gameId")({
  component: PlayerGamePage,
  onLeave: ({ params: { gameId } }) => {
    socketClient.emit(EVENTS.PLAYER.LEAVE, { gameId })
  },
})
