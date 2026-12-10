import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { EVENTS, RAISONS_CLOTURE } from "@razzia/common/constants"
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
import AnnonceQuestion from "@razzia/web/features/seance/components/AnnonceQuestion"
import AttenteSeance from "@razzia/web/features/seance/components/AttenteSeance"
import RepondreQuestion from "@razzia/web/features/seance/components/RepondreQuestion"
import {
  lireSeanceEtudiant,
  oublierSeanceEtudiant,
} from "@razzia/web/features/seance/etudiant"

const DELAI_CLOTURE_MS = 2000

const PlayerGamePage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { gameId: gameIdParam } = useParams({ from: "/party/$gameId" })
  const { status, player: joueur, updatePlayer, resetPlayer } = usePlayerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const syncedRef = useRef(false)
  const statutDiffere = useRef<Status<StatusDataMap> | null>(null)
  const minuteurCloture = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Instant jusqu'auquel l'écran de clôture reste affiché.
  const finCloture = useRef(0)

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
      finCloture.current = 0
      updatePlayer({
        gameId: reconnectGameId,
        gameMode,
        status: createStatus(reconnectStatus.name, reconnectStatus.data),
        player,
      })
      setQuestionStates(currentQuestion)
    },
  )

  // IQ (SCRUM-31) : un étudiant encore sur la question voit l'écran de
  // clôture au moins DELAI_CLOTURE_MS avant le résultat.
  useEffect(() => () => clearTimeout(minuteurCloture.current), [])

  useEvent(EVENTS.GAME.QUESTION_CLOSED, ({ raison }) => {
    if (usePlayerStore.getState().status?.name !== STATUS.SELECT_ANSWER) {
      return
    }

    finCloture.current = Date.now() + DELAI_CLOTURE_MS
    updatePlayer({
      status: createStatus(STATUS.WAIT, {
        text:
          raison === RAISONS_CLOTURE.ENSEIGNANT
            ? "game:questionCloseEnseignant"
            : "game:questionClose",
      }),
    })
  })

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (!(name in GAME_STATE_COMPONENTS)) {
      return
    }

    const statut: Status<StatusDataMap> = createStatus(name, data)
    const reste = finCloture.current - Date.now()

    if (reste <= 0) {
      updatePlayer({ status: statut })

      return
    }

    if (!statutDiffere.current) {
      minuteurCloture.current = setTimeout(() => {
        updatePlayer({ status: statutDiffere.current })
        statutDiffere.current = null
      }, reste)
    }

    statutDiffere.current = statut
  })

  // IQ (SCRUM-37) : quiz terminé, retour à l'attente S2 jusqu'au quiz suivant.
  useEvent(EVENTS.GAME.QUIZ_ENDED, () => {
    updatePlayer({
      status: createStatus(STATUS.WAIT, { text: "game:waitingForPlayers" }),
    })
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    localStorage.removeItem("game_pin")
    localStorage.removeItem("game_id")
    oublierSeanceEtudiant()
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

  // IQ (CU 2.2) : en séance, l'attente du lancement du quiz est l'écran S2.
  const seance = lireSeanceEtudiant()
  const enAttente =
    status.name === STATUS.WAIT &&
    (status.data as { text?: string }).text === "game:waitingForPlayers"

  // IQ (SCRUM-27) : en séance, annonce, lecture puis réponse (maquette S3).
  if (seance && status.name === STATUS.SHOW_START) {
    return <AnnonceQuestion key="debut" titreQuiz={status.data.subject} />
  }

  if (seance && status.name === STATUS.SHOW_PREPARED) {
    return (
      <AnnonceQuestion
        key={status.data.questionNumber}
        numero={status.data.questionNumber}
      />
    )
  }

  if (seance && status.name === STATUS.SHOW_QUESTION) {
    return (
      <RepondreQuestion
        key="lecture"
        phase="lecture"
        question={status.data.question}
        propositions={[]}
        media={status.data.media}
        duree={status.data.cooldown}
      />
    )
  }

  if (seance && status.name === STATUS.SELECT_ANSWER) {
    return (
      <RepondreQuestion
        key="reponse"
        phase="reponse"
        question={status.data.question}
        propositions={status.data.answers}
        media={status.data.media}
        duree={status.data.time}
      />
    )
  }

  if (seance && enAttente) {
    return (
      <AttenteSeance
        pseudo={joueur?.username ?? seance.pseudo}
        titreCours={seance.titreCours}
        connecte={isConnected}
      />
    )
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
