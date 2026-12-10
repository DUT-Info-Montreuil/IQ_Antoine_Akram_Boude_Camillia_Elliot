import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { EVENTS } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import GameWrapper from "@razzia/web/features/game/components/GameWrapper"
import {
  socketClient,
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useSocketConnection } from "@razzia/web/features/game/hooks/useSocketConnection"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import {
  GAME_STATE_COMPONENTS_MANAGER,
  isKeyOf,
} from "@razzia/web/features/game/utils/constants"
import { createStatus } from "@razzia/web/features/game/utils/createStatus"
import AnnonceQuestion from "@razzia/web/features/seance/components/AnnonceQuestion"
import BandeauConnexion from "@razzia/web/features/seance/components/BandeauConnexion"
import ClassementQuiz from "@razzia/web/features/seance/components/ClassementQuiz"
import QuestionEnCours from "@razzia/web/features/seance/components/QuestionEnCours"
import ResultatQuestion from "@razzia/web/features/seance/components/ResultatQuestion"
import SalleAttente from "@razzia/web/features/seance/components/SalleAttente"
import { contexteSeanceSchema } from "@razzia/web/features/seance/contexte"

const ManagerGamePage = () => {
  const navigate = useNavigate()
  const { gameId: gameIdParam } = useParams({ from: "/party/manager/$gameId" })
  const contexte = Route.useSearch()
  const { socket, isConnected } = useSocket()
  const {
    gameId,
    status,
    inviteCode: codeInvitation,
    players: joueurs,
    updateManager,
    resetManager,
  } = useManagerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()

  useSocketConnection()

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    // IQ (SCRUM-33) : SHOW_STATS n'a pas d'écran Razzia, il est affiché plus bas.
    if (name in GAME_STATE_COMPONENTS_MANAGER || name === STATUS.SHOW_STATS) {
      updateManager({ status: createStatus(name, data) })
    }
  })

  useEffect(() => {
    if (isConnected && gameIdParam) {
      socket.emit(EVENTS.MANAGER.RECONNECT, { gameId: gameIdParam })
    }
  }, [isConnected, gameIdParam, socket])

  useEvent(
    EVENTS.MANAGER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      inviteCode,
      settings,
      locked,
      status: reconnectStatus,
      players,
      currentQuestion,
    }) => {
      updateManager({
        gameId: reconnectGameId,
        inviteCode,
        settings,
        locked,
        status: createStatus(reconnectStatus.name, reconnectStatus.data),
        players,
      })
      setQuestionStates(currentQuestion)
    },
  )

  useEvent(EVENTS.MANAGER.LOCK_UPDATED, (locked) => {
    updateManager({ locked })
  })

  // IQ : un quiz ouvert depuis une présentation y revient, dans la même
  // séance (même code d'accès pour le quiz suivant).
  const retourCours = () => {
    resetManager()
    setQuestionStates(null)

    if (contexte.cours) {
      navigate({
        to: "/manager/cours/presenter/$coursId",
        params: { coursId: String(contexte.cours) },
        search: { etape: contexte.etape, seance: contexte.seance },
      })

      return
    }

    navigate({ to: "/manager/cours" })
  }

  useEvent(EVENTS.GAME.RESET, (message) => {
    // IQ (SCRUM-26) : en séance, retour à la présentation (même séance, même
    // étape) plutôt qu'à la configuration Razzia.
    // Séance terminée (autre onglet…) : comme « Terminer la séance », retour à
    // la fiche du cours. La présentation sans séance en rouvrirait une.
    if (contexte.seance && message === "errors:seance.terminee") {
      resetManager()
      setQuestionStates(null)
      navigate(
        contexte.cours
          ? {
              to: "/manager/cours/$coursId",
              params: { coursId: String(contexte.cours) },
            }
          : { to: "/manager/cours" },
      )
      toast.error(t(message))

      return
    }

    if (contexte.seance) {
      retourCours()
      toast.error(t(message))

      return
    }

    navigate({ to: "/manager/config" })
    resetManager()
    setQuestionStates(null)
    toast.error(t(message))
  })

  // IQ (SCRUM-37) : « Reprendre le cours » termine la partie côté serveur,
  // puis l'enseignant revient à la présentation, dans la même séance.
  const terminerQuiz = () => {
    if (gameId) {
      socket.emit(EVENTS.MANAGER.END_QUIZ, { gameId })
    }
  }

  useEvent(EVENTS.MANAGER.QUIZ_ENDED, retourCours)

  const avancer = () => {
    if (gameId) {
      socket.emit(EVENTS.MANAGER.ADVANCE, { gameId })
    }
  }

  const handleSkip = () => {
    if (!status) {
      return
    }

    if (status.name === STATUS.FINISHED || status.name === STATUS.SUMMARY) {
      if (contexte.cours) {
        retourCours()

        return
      }

      navigate({ to: "/manager/config" })
      resetManager()
      setQuestionStates(null)

      return
    }

    if (!gameId) {
      return
    }

    if (status.name === STATUS.SHOW_ROOM) {
      socket.emit(EVENTS.MANAGER.START_GAME, { gameId })

      return
    }

    // IQ (SCRUM-31) : en séance, clôture sans effet si la question est déjà
    // close (un double clic ne saute pas l'écran de résultat).
    if (contexte.seance && status.name === STATUS.SELECT_ANSWER) {
      socket.emit(EVENTS.MANAGER.CLOSE_QUESTION, { gameId })

      return
    }

    avancer()
  }

  const handleBack = () => {
    navigate({ to: "/manager/config" })
    resetManager()
    setQuestionStates(null)
  }

  const CurrentComponent =
    status && isKeyOf(GAME_STATE_COMPONENTS_MANAGER, status.name)
      ? GAME_STATE_COMPONENTS_MANAGER[status.name]
      : null

  // IQ (SCRUM-26) : bandeau « reconnexion en cours » au projecteur, en séance.
  const avecBandeau = (ecran: React.ReactNode) => (
    <>
      {ecran}
      {contexte.seance && <BandeauConnexion projecteur />}
    </>
  )

  if (!status) {
    return contexte.seance ? avecBandeau(null) : null
  }

  // IQ : salle d'attente habillée selon la maquette E5 (CU 2.1).
  if (status.name === STATUS.SHOW_ROOM && gameId) {
    return avecBandeau(
      <SalleAttente
        inviteCode={status.data.inviteCode ?? ""}
        contexte={contexte}
        onLancer={handleSkip}
        onTerminer={retourCours}
      />,
    )
  }

  // IQ (SCRUM-27) : question en cours au projecteur, selon la maquette E5.
  // Son bouton « Clore la question maintenant » passe par handleSkip.
  const projection = {
    inviteCode: codeInvitation ?? "",
    contexte,
    onClore: handleSkip,
    onSuivante: avancer,
  }

  if (contexte.seance && status.name === STATUS.SHOW_START) {
    return avecBandeau(
      <AnnonceQuestion
        key="debut"
        titreQuiz={status.data.subject}
        projecteur
      />,
    )
  }

  if (contexte.seance && status.name === STATUS.SHOW_PREPARED) {
    return avecBandeau(
      <AnnonceQuestion
        key={status.data.questionNumber}
        numero={status.data.questionNumber}
        projecteur
      />,
    )
  }

  if (contexte.seance && status.name === STATUS.SHOW_QUESTION) {
    return avecBandeau(
      <QuestionEnCours
        key="lecture"
        phase="lecture"
        question={status.data.question}
        propositions={[]}
        media={status.data.media}
        duree={status.data.cooldown}
        totalJoueurs={joueurs.length}
        {...projection}
      />,
    )
  }

  if (contexte.seance && status.name === STATUS.SELECT_ANSWER) {
    return avecBandeau(
      <QuestionEnCours
        key="reponse"
        phase="reponse"
        question={status.data.question}
        propositions={status.data.answers}
        media={status.data.media}
        duree={status.data.time}
        totalJoueurs={status.data.totalPlayer}
        {...projection}
      />,
    )
  }

  // IQ (SCRUM-33) : résultat de la question (E5b). Le moteur envoie SHOW_STATS
  // en mode STATISTIQUES, SHOW_RESPONSES en mode CLASSEMENT, rien en mode AUCUN.
  if (contexte.seance && status.name === STATUS.SHOW_STATS) {
    return avecBandeau(
      <ResultatQuestion
        question={status.data.question}
        propositions={status.data.answers}
        solutions={status.data.solutions}
        statistiques={status.data}
        classementEnSuite={false}
        onSuivante={avancer}
      />,
    )
  }

  if (contexte.seance && status.name === STATUS.SHOW_RESPONSES) {
    return avecBandeau(
      <ResultatQuestion
        question={status.data.question}
        propositions={status.data.answers}
        solutions={status.data.solutions ?? []}
        statistiques={null}
        classementEnSuite
        onSuivante={avancer}
      />,
    )
  }

  if (contexte.seance && status.name === STATUS.FINISHED) {
    return <ClassementQuiz data={status.data} onReprendre={terminerQuiz} />
  }

  if (contexte.seance && status.name === STATUS.FINISHED) {
    return <ClassementQuiz data={status.data} onReprendre={terminerQuiz} />
  }

  return avecBandeau(
    <GameWrapper
      statusName={status.name}
      onNext={handleSkip}
      onBack={status.name === STATUS.SHOW_ROOM ? handleBack : undefined}
      manager
    >
      {CurrentComponent && <CurrentComponent data={status.data as never} />}
    </GameWrapper>,
  )
}

export const Route = createFileRoute("/party/manager/$gameId")({
  validateSearch: contexteSeanceSchema,
  component: ManagerGamePage,
  onLeave: ({ params: { gameId }, search }) => {
    // IQ : dans une séance, le serveur ferme la partie à l'ouverture du quiz
    // suivant (en y inscrivant d'office les joueurs) ou à la fin de la séance.
    // Quitter la partie ici renverrait les étudiants à l'accueil.
    if (search.seance) {
      return
    }

    socketClient.emit(EVENTS.MANAGER.LEAVE, { gameId })
  },
})
