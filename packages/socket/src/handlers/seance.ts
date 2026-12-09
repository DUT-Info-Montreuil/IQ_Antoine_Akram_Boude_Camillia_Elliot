import type { SocketHandler } from "@razzia/socket/handlers/types"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import { DomainError } from "@razzia/socket/services/errors"
import { ouvrirQuiz, terminerQuiz } from "@razzia/socket/services/seance"
import { withManagerGame } from "@razzia/socket/utils/game"

/** Événements IQ de la séance (Tableau 35) : manager:openQuiz, manager:closeQuestion, manager:endQuiz. */
export const seanceSocketHandlers: SocketHandler = ({ socket }) => {
  socket.on(EVENTS.MANAGER.OPEN_QUIZ, (message) => {
    ouvrirQuiz(message, socket.data)
      .then((ouverte) => {
        socket.emit(EVENTS.MANAGER.QUIZ_OPENED, ouverte)
      })
      .catch((error: unknown) => {
        // Figure 12 : chaque refus part en game:errorMessage vers l'émetteur.
        if (error instanceof DomainError) {
          socket.emit(EVENTS.GAME.ERROR_MESSAGE, error.key)

          return
        }

        console.error("manager:openQuiz:", error)
        socket.emit(
          EVENTS.GAME.ERROR_MESSAGE,
          "errors:seance.ouvertureImpossible",
        )
      })
  })

  /**
   * SCRUM-31 : clôture anticipée de la question en cours. Seul l'enseignant qui
   * pilote la partie (l'animateur, pour une séance) peut la demander. Tous les
   * clients reçoivent game:questionClosed, puis le résultat de la question.
   * Sans question ouverte (déjà close, double clic), la demande ne fait rien.
   */
  socket.on(EVENTS.MANAGER.CLOSE_QUESTION, ({ gameId }) => {
    if (socket.data.role !== SESSION_ROLES.MANAGER) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:auth.unauthorized")

      return
    }

    withManagerGame(gameId, socket, (game) => {
      game.cloreQuestion()
    })
  })

  /**
   * SCRUM-37 : fin du quiz de séance. L'enseignant reçoit manager:quizEnded,
   * les étudiants game:quizEnded ; ils restent inscrits pour le quiz suivant.
   */
  socket.on(EVENTS.MANAGER.END_QUIZ, (message) => {
    terminerQuiz(message, socket.data)
      .then((fin) => {
        socket.emit(EVENTS.MANAGER.QUIZ_ENDED, fin)
      })
      .catch((error: unknown) => {
        if (error instanceof DomainError) {
          socket.emit(EVENTS.GAME.ERROR_MESSAGE, error.key)

          return
        }

        console.error("manager:endQuiz:", error)
        socket.emit(
          EVENTS.GAME.ERROR_MESSAGE,
          "errors:seance.finQuizImpossible",
        )
      })
  })
}
