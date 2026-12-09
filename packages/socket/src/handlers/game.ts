import type { SocketContext } from "@razzia/socket/handlers/types"
import { EVENTS } from "@razzia/common/constants"
import { lireTicket } from "@razzia/socket/services/auth"
import Game from "@razzia/socket/services/game"
import {
  connecterParticipant,
  retirerDeLaSeance,
} from "@razzia/socket/services/participation"
import Registry from "@razzia/socket/services/registry"
import { repondre } from "@razzia/socket/services/reponse"
import { seanceDeLaPartie, terminerQuiz } from "@razzia/socket/services/seance"
import { withManagerGame, withPlayerGame } from "@razzia/socket/utils/game"
import { getClientId } from "@razzia/socket/utils/socket"

export const gameSocketHandlers = ({ io, socket }: SocketContext) => {
  const registry = Registry.getInstance()
  const clientId = getClientId(socket)

  const closeLobby = (game: Game) => {
    game.abortCooldown()
    io.to(game.gameId).emit(
      EVENTS.GAME.RESET,
      "errors:game.managerDisconnected",
    )
    registry.removeGame(game.gameId)
  }

  const handleManagerLeave = (game: Game) => {
    game.setManagerDisconnected()
    registry.markGameAsEmpty(game)

    if (!game.started) {
      closeLobby(game)
    }
  }

  const handleManagerDisconnect = (game: Game) => {
    game.setManagerDisconnected()
    registry.markGameAsEmpty(game)

    if (!game.started) {
      game.waitForManager(() => closeLobby(game))
    }
  }

  const handlePlayerLeave = (game: Game) => {
    if (!game.started) {
      const player = game.removePlayer(socket.id)

      if (player) {
        console.log(`Player ${player.username} left game ${game.gameId}`)
      }

      return
    }

    game.setPlayerDisconnected(socket.id)
  }

  socket.on(EVENTS.PLAYER.RECONNECT, ({ gameId }) => {
    const game = registry.getPlayerGame(gameId, clientId)

    if (game) {
      game.reconnect(socket)

      return
    }

    socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")
  })

  socket.on(EVENTS.MANAGER.RECONNECT, ({ gameId }) => {
    const game = registry.getManagerGame(gameId, clientId)

    if (game) {
      game.reconnect(socket)

      return
    }

    socket.emit(EVENTS.GAME.RESET, "errors:game.expired")
  })

  socket.on(EVENTS.PLAYER.LOGIN, ({ ticket }) => {
    lireTicket(ticket)
      .then(async (lu) => {
        // IQ (CU 2.2) : ticket de séance, rattaché à la participation.
        if (lu.type === "seance") {
          await connecterParticipant(socket, lu.claims).catch(
            (error: unknown) => {
              console.error("Connexion à la séance :", error)
              socket.emit(
                EVENTS.GAME.RESET,
                "errors:seance.rejoindreImpossible",
              )
            },
          )

          return
        }

        const { claims } = lu

        if (claims.sub !== clientId) {
          socket.emit(EVENTS.GAME.RESET, "errors:auth.unauthorized")

          return
        }

        const game = registry.getGameById(claims.gameId)

        if (!game) {
          socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

          return
        }

        const error = game.join(socket, claims.username)

        if (error) {
          socket.emit(EVENTS.GAME.RESET, error)
        }
      })
      .catch(() => {
        socket.emit(EVENTS.GAME.RESET, "errors:auth.joinTicketInvalid")
      })
  })

  socket.on(EVENTS.MANAGER.KICK_PLAYER, ({ gameId, playerId }) =>
    withManagerGame(gameId, socket, (game) => {
      const exclu = game.players.find((p) => p.id === playerId)

      game.kickPlayer(playerId)

      // IQ (CU 2.2) : plus inscrit d'office aux quiz suivants de la séance.
      if (exclu) {
        retirerDeLaSeance(game.gameId, exclu.clientId)
      }
    }),
  )

  socket.on(EVENTS.MANAGER.SET_LOCK, ({ gameId, locked }) =>
    withManagerGame(gameId, socket, (game) => game.setLocked(locked)),
  )

  socket.on(EVENTS.MANAGER.START_GAME, ({ gameId }) =>
    withManagerGame(gameId, socket, (game) => game.start(socket)),
  )

  // IQ : `repondre` enregistre en base les réponses des parties de séance (SCRUM-28).
  socket.on(EVENTS.PLAYER.SELECTED_ANSWER, ({ gameId, data }) =>
    withPlayerGame(gameId, socket, (game) => {
      repondre(game, socket, data.answerKeys).catch((error: unknown) => {
        console.error("Réponse IQ :", error)
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:reponse.echec")
      })
    }),
  )

  socket.on(EVENTS.MANAGER.ADVANCE, ({ gameId }) =>
    withManagerGame(gameId, socket, (game) => game.advance()),
  )

  socket.on(EVENTS.MANAGER.LEAVE, ({ gameId }) => {
    const game = registry.getManagerGame(gameId, clientId)

    if (!game) {
      return
    }

    console.log(`Manager left game ${game.inviteCode}`)

    // IQ (SCRUM-37) : quitter une partie de séance la termine proprement ; les
    // étudiants restent dans la séance au lieu d'être renvoyés à l'accueil.
    if (seanceDeLaPartie(game.gameId)) {
      terminerQuiz({ gameId: game.gameId }, socket.data).catch(
        (error: unknown) => {
          console.error("manager:leave d'une partie de séance :", error)
        },
      )

      return
    }

    handleManagerLeave(game)
  })

  socket.on(EVENTS.PLAYER.LEAVE, ({ gameId }) => {
    const game = registry.getPlayerGame(gameId, clientId)

    if (game) {
      handlePlayerLeave(game)
      // IQ (CU 2.2) : il a quitté, il n'est plus inscrit d'office aux quiz suivants.
      retirerDeLaSeance(game.gameId, clientId)
    }
  })

  socket.on("disconnect", (reason) => {
    console.log(`A user disconnected : ${socket.id}`)

    const managerGame = registry.getGameByManagerSocketId(socket.id)

    if (managerGame) {
      console.log(`Manager disconnected from game ${managerGame.inviteCode}`)
      handleManagerDisconnect(managerGame)

      return
    }

    const playerGame = registry.getGameByPlayerSocketId(socket.id)

    if (playerGame) {
      playerGame.setPlayerDisconnected(socket.id, reason === "ping timeout")
    }
  })
}
