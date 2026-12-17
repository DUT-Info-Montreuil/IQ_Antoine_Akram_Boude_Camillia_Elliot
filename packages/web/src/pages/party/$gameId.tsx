import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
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
import BandeauConnexion from "@razzia/web/features/seance/components/BandeauConnexion"
import FinQuizEtudiant from "@razzia/web/features/seance/components/FinQuizEtudiant"
import RepondreQuestion from "@razzia/web/features/seance/components/RepondreQuestion"
import ReponseEnvoyee, {
  RepriseEnCours,
} from "@razzia/web/features/seance/components/ReponseEnvoyee"
import ResultatEtudiant from "@razzia/web/features/seance/components/ResultatEtudiant"
import {
  lireSeanceEtudiant,
  oublierSeanceEtudiant,
} from "@razzia/web/features/seance/etudiant"
import { useEtatConnexion } from "@razzia/web/features/seance/hooks/useEtatConnexion"
import {
  estReponseEnvoyee,
  issueReset,
  retourSurSeance,
} from "@razzia/web/features/seance/reprise"
import {
  SUIVI_INITIAL,
  type SuiviQuestion,
  suivreStatut,
} from "@razzia/web/features/seance/resultatEtudiant"

const DELAI_CLOTURE_MS = 2000

/** Champ que le back pourra ajouter à player:successReconnect (SCRUM-95). */
interface RepriseEtendue {
  reponseEnvoyee?: { answerKeys: number[] }
}

const PlayerGamePage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { gameId: gameIdParam } = useParams({ from: "/party/$gameId" })
  const { status, player: joueur, updatePlayer, resetPlayer } = usePlayerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const etatConnexion = useEtatConnexion()
  const syncedRef = useRef(false)
  const statutDiffere = useRef<Status<StatusDataMap> | null>(null)
  const minuteurCloture = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Instant jusqu'auquel l'écran de clôture reste affiché.
  const finCloture = useRef(0)
  // IQ (SCRUM-26) : chaque reprise remonte les écrans de question (minuteur
  // recalé sur le temps restant envoyé par le serveur).
  const [reprise, setReprise] = useState(0)
  const [reponseServeur, setReponseServeur] = useState<number[] | undefined>()
  // Partie annoncée fermée (game:reset « partie fermée » ; plus tard
  // game:quizEnded, SCRUM-37) : la quitter n'enlève plus l'étudiant de la séance.
  const partieFermee = useRef(false)
  // Un player:reconnect ou player:login attend sa réponse (SCRUM-26).
  const repriseEnAttente = useRef(false)
  // Le retour sur S2 est déjà parti : pas de second toast ni de seconde navigation.
  const retourFait = useRef(false)
  // IQ (SCRUM-36) : propositions, réponse, nombre de joueurs et rang précédent pour S4.
  const suivi = useRef<SuiviQuestion>(SUIVI_INITIAL)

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

    repriseEnAttente.current = true

    if (joinTicket) {
      socket.emit(EVENTS.PLAYER.LOGIN, { ticket: joinTicket })

      return
    }

    socket.emit(EVENTS.PLAYER.RECONNECT, { gameId: gameIdParam })
  }, [isConnected, gameIdParam, socket])

  useEvent(
    EVENTS.GAME.SUCCESS_JOIN,
    ({ gameId: joinedGameId, username, gameMode }) => {
      repriseEnAttente.current = false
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
      ...extension
    }) => {
      repriseEnAttente.current = false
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
      suivi.current = suivreStatut(suivi.current, reconnectStatus)

      const choixServeur = (extension as RepriseEtendue).reponseEnvoyee
        ?.answerKeys

      if (choixServeur) {
        suivi.current = { ...suivi.current, choix: choixServeur, repondu: true }
      }

      // IQ (SCRUM-26) : reprise, avec la réponse déjà enregistrée si le back l'envoie.
      setReprise((valeur) => valeur + 1)
      setReponseServeur(
        (extension as RepriseEtendue).reponseEnvoyee?.answerKeys,
      )

      // Le serveur reprend l'étudiant sur la partie en cours de la séance.
      if (reconnectGameId !== gameIdParam) {
        localStorage.setItem("game_id", reconnectGameId)
        void navigate({
          to: "/party/$gameId",
          params: { gameId: reconnectGameId },
          replace: true,
        })
      }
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

    suivi.current = suivreStatut(suivi.current, statut)

    if (name !== STATUS.SELECT_ANSWER) {
      setReponseServeur(undefined)
    }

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

  /**
   * IQ (SCRUM-26) : retour sur S2, qui redemande un ticket et rejoint le quiz
   * ouvert. Garde-fou : seulement après un game:reset « partie fermée »
   * (issueReset) ou un player:seanceJoined accepté par retourSurSeance, car
   * quitter la route envoie player:leave, qui retirerait l'étudiant de la séance.
   */
  const retourSeance = (idSeance: number) => {
    if (retourFait.current) {
      return
    }

    retourFait.current = true
    localStorage.removeItem("game_pin")
    localStorage.removeItem("game_id")
    resetPlayer()
    setQuestionStates(null)
    void navigate({
      to: "/seance/$idSeance",
      params: { idSeance: String(idSeance) },
      replace: true,
    })
    toast(t("game:seance.retourSeance"))
  }

  useEvent(EVENTS.PLAYER.SEANCE_JOINED, ({ idSeance }) => {
    // Garde-fou : pas de retour sur S2 tant que l'étudiant a un état dans une
    // partie qui existe encore.
    if (
      retourSurSeance({
        statut: usePlayerStore.getState().status,
        repriseEnAttente: repriseEnAttente.current,
        partieFermee: partieFermee.current,
      })
    ) {
      retourSeance(idSeance)
    }
  })

  // IQ (SCRUM-37) : quiz terminé, retour à l'attente S2 jusqu'au quiz suivant.
  useEvent(EVENTS.GAME.QUIZ_ENDED, () => {
    suivi.current = SUIVI_INITIAL
    updatePlayer({
      status: createStatus(STATUS.WAIT, { text: "game:waitingForPlayers" }),
    })
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    const seanceGardee = lireSeanceEtudiant()

    if (seanceGardee && issueReset(message, seanceGardee) === "seance") {
      partieFermee.current = true
      retourSeance(seanceGardee.idSeance)

      return
    }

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

  // IQ (CU 2.2) : en séance, l'attente du lancement du quiz est l'écran S2.
  const seance = lireSeanceEtudiant()

  // IQ (SCRUM-26) : bandeau « reconnexion en cours » sur les écrans de séance.
  const avecBandeau = (ecran: React.ReactNode) => (
    <>
      {ecran}
      {seance && <BandeauConnexion />}
    </>
  )

  // IQ (SCRUM-26) : après un rechargement, en attendant l'état du serveur.
  if (!status) {
    return seance ? avecBandeau(<RepriseEnCours />) : null
  }

  const enAttente =
    status.name === STATUS.WAIT &&
    (status.data as { text?: string }).text === "game:waitingForPlayers"

  // IQ (SCRUM-27) : en séance, annonce, lecture puis réponse (maquette S3).
  if (seance && status.name === STATUS.SHOW_START) {
    return avecBandeau(
      <AnnonceQuestion key="debut" titreQuiz={status.data.subject} />,
    )
  }

  if (seance && status.name === STATUS.SHOW_PREPARED) {
    return avecBandeau(
      <AnnonceQuestion
        key={status.data.questionNumber}
        numero={status.data.questionNumber}
      />,
    )
  }

  if (seance && status.name === STATUS.SHOW_QUESTION) {
    return avecBandeau(
      <RepondreQuestion
        key={`lecture-${reprise}`}
        phase="lecture"
        question={status.data.question}
        propositions={[]}
        media={status.data.media}
        duree={status.data.cooldown}
      />,
    )
  }

  if (seance && status.name === STATUS.SELECT_ANSWER) {
    return avecBandeau(
      <RepondreQuestion
        key={`reponse-${reprise}`}
        phase="reponse"
        question={status.data.question}
        propositions={status.data.answers}
        media={status.data.media}
        duree={status.data.time}
        reponseEnvoyee={reponseServeur}
        onEnvoi={(choix) => {
          suivi.current = { ...suivi.current, choix }
        }}
      />,
    )
  }

  // IQ (SCRUM-36) : résultat de la question (S4) puis fin du quiz.
  if (seance && status.name === STATUS.SHOW_RESULT) {
    return avecBandeau(
      <ResultatEtudiant data={status.data} suivi={suivi.current} />,
    )
  }

  if (seance && status.name === STATUS.FINISHED) {
    return avecBandeau(
      <FinQuizEtudiant
        data={status.data}
        totalJoueurs={suivi.current.totalJoueurs}
      />,
    )
  }

  // IQ (SCRUM-26) : réponse enregistrée, aussi à la reprise (le serveur fait foi).
  if (seance && estReponseEnvoyee(status)) {
    return avecBandeau(<ReponseEnvoyee />)
  }

  if (seance && enAttente) {
    return (
      <AttenteSeance
        pseudo={joueur?.username ?? seance.pseudo}
        titreCours={seance.titreCours}
        etat={etatConnexion}
      />
    )
  }

  return avecBandeau(
    <GameWrapper statusName={status.name}>
      {CurrentComponent && <CurrentComponent data={status.data as never} />}
    </GameWrapper>,
  )
}

export const Route = createFileRoute("/party/$gameId")({
  component: PlayerGamePage,
  onLeave: ({ params: { gameId } }) => {
    socketClient.emit(EVENTS.PLAYER.LEAVE, { gameId })
  },
})
