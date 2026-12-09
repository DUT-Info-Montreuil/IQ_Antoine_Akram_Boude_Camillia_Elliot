import { v7 as uuid } from "uuid"
import type {
  GameSettings,
  ModeAffichage,
  Player,
  Quizz,
  QuizzMode,
} from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import {
  createDefaultGameSettings,
  EVENTS,
  RAISONS_CLOTURE,
} from "@razzia/common/constants"
import {
  STATUS,
  type Status,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import { saveResult } from "@razzia/socket/services/config"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import {
  type CrochetsQuestion,
  type ReponseNotee,
  RoundManager,
  type StatutEnvoye,
} from "@razzia/socket/services/game/round-manager"
import Registry from "@razzia/socket/services/registry"
import { createInviteCode } from "@razzia/socket/utils/game"
import { createNickname } from "@razzia/socket/utils/nickname"
import { SECOND_MS } from "@razzia/socket/utils/sleep"
import { getClientId } from "@razzia/socket/utils/socket"

const registry = Registry.getInstance()

const MANAGER_GRACE_SECONDS = 30

class Game {
  readonly gameId: string
  readonly inviteCode: string
  readonly gameMode: QuizzMode

  private _settings: GameSettings = createDefaultGameSettings()
  private _locked = false
  private avanceManuelle = false

  private readonly io: Server
  private readonly _manager: {
    id: string
    clientId: string
    connected: boolean
  }
  private readonly playerManager: PlayerManager
  private readonly round: RoundManager
  private readonly cooldown: CooldownTimer
  private managerGraceTimer: NodeJS.Timeout | null = null

  private lastBroadcastStatus: StatutEnvoye | null = null
  private managerStatus: StatutEnvoye | null = null
  private playerStatus = new Map<string, StatutEnvoye>()

  // IQ : `inviteCode` impose le code de la séance, commun à tous ses quiz.
  // Quatrième paramètre optionnel plutôt qu'un objet : les appels Razzia restent inchangés.
  // oxlint-disable-next-line max-params
  constructor(
    io: Server,
    managerClientId: string,
    quizz: Quizz,
    inviteCode: string = createInviteCode(),
  ) {
    this.io = io
    this.gameId = uuid()
    this.inviteCode = inviteCode
    this.gameMode = quizz.gameMode
    this._manager = {
      id: "",
      clientId: managerClientId,
      connected: false,
    }

    this.cooldown = new CooldownTimer(io, this.gameId)

    this.playerManager = new PlayerManager({
      io,
      gameId: this.gameId,
      gameMode: quizz.gameMode,
      getManagerId: () => this._manager.id,
      isStarted: () => this.started,
    })

    this.round = new RoundManager({
      quizz,
      players: this.playerManager,
      cooldown: this.cooldown,
      io,
      gameId: this.gameId,
      getManagerId: () => this._manager.id,
      broadcast: this.broadcastStatus.bind(this),
      send: this.sendStatus.bind(this),
      onNewQuestion: () => {
        this.playerStatus.clear()
        this.managerStatus = null
      },
      onGameFinished: saveResult,
      getSettings: () => this._settings,
    })

    console.log(
      `New game created: ${this.inviteCode} subject: ${quizz.subject}`,
    )
  }

  get manager() {
    return this._manager
  }

  get players(): Player[] {
    return this.playerManager.getAll()
  }

  get started(): boolean {
    return this.round.isStarted()
  }

  /** IQ : une question est affichée et pas encore corrigée. */
  get questionOuverte(): boolean {
    return this.round.isQuestionOpen()
  }

  get settings(): GameSettings {
    return this._settings
  }

  updateSettings(settings: Partial<GameSettings>): boolean {
    if (this.started) {
      return false
    }

    this._settings = { ...this._settings, ...settings }

    if (this.avanceManuelle) {
      this._settings.autoAdvance = {
        ...this._settings.autoAdvance,
        enable: false,
      }
    }

    return true
  }

  /**
   * IQ (SCRUM-27) : en séance, l'enseignant lance chaque question (« Suivant ») :
   * l'avance automatique de Razzia reste coupée, même si un réglage la demande.
   */
  imposerAvanceManuelle() {
    this.avanceManuelle = true
    this.updateSettings({})
  }

  get locked(): boolean {
    return this._locked
  }

  setLocked(locked: boolean) {
    this._locked = locked
    this.io.to(this._manager.id).emit(EVENTS.MANAGER.LOCK_UPDATED, locked)
  }

  // ── Status broadcasting ──────────────────────────────────────────────────

  private broadcastStatus<T extends Status>(status: T, data: StatusDataMap[T]) {
    const statusData = { name: status, data } as StatutEnvoye
    this.lastBroadcastStatus = statusData
    this.io.to(this.gameId).emit(EVENTS.GAME.STATUS, statusData)
  }

  private sendStatus<T extends Status>(
    target: string,
    status: T,
    data: StatusDataMap[T],
  ) {
    const statusData = { name: status, data } as StatutEnvoye

    if (this._manager.id === target) {
      this.managerStatus = statusData
    } else {
      this.playerStatus.set(target, statusData)
    }

    this.io.to(target).emit(EVENTS.GAME.STATUS, statusData)
  }

  // Player actions

  join(socket: Socket, username?: string): string | null {
    if (this._locked) {
      return "errors:game.locked"
    }

    if (this._settings.generatedUsernames) {
      const taken = this.playerManager.getAll().map((player) => player.username)

      return this.rattraper(
        socket,
        this.playerManager.join(socket, createNickname(taken)),
      )
    }

    if (!username) {
      return "errors:auth.usernameTooShort"
    }

    return this.rattraper(socket, this.playerManager.join(socket, username))
  }

  /**
   * IQ (CU 2.2) : inscrit un participant de la séance sous son pseudo de séance,
   * même si le quiz génère des pseudos. Refusé seulement si le quiz est verrouillé.
   */
  inscrireParticipant(socket: Socket, pseudo: string): string | null {
    if (this._locked) {
      return "errors:game.locked"
    }

    return this.rattraper(socket, this.playerManager.join(socket, pseudo))
  }

  /**
   * IQ (SCRUM-27) : un joueur arrivé quiz lancé (code rappelé à l'écran) reçoit
   * tout de suite la question en cours avec le temps restant, au lieu
   * d'attendre la question suivante sur un écran vide.
   */
  private rattraper(socket: Socket, erreur: string | null): string | null {
    if (erreur || !this.started) {
      return erreur
    }

    const info = this.round.getReconnectInfo()
    const status = this.round.statutPourArrivant(this.lastBroadcastStatus) ?? {
      name: STATUS.WAIT,
      data: { text: "game:attenteSuite" },
    }

    if (info) {
      socket.emit(EVENTS.GAME.UPDATE_QUESTION, info)
    }

    // Sans le garder comme statut du joueur : ce n'est qu'un rattrapage.
    socket.emit(EVENTS.GAME.STATUS, status)

    return null
  }

  dispose() {
    this.round.stop()
    this.cooldown.abort()
    this.cancelManagerGrace()
  }

  waitForManager(onTimeout: () => void) {
    this.cancelManagerGrace()
    this.managerGraceTimer = setTimeout(() => {
      this.managerGraceTimer = null

      if (!this._manager.connected && !this.started) {
        onTimeout()
      }
    }, MANAGER_GRACE_SECONDS * SECOND_MS)
  }

  private cancelManagerGrace() {
    if (this.managerGraceTimer) {
      clearTimeout(this.managerGraceTimer)
      this.managerGraceTimer = null
    }
  }

  kickPlayer(playerId: string) {
    if (this.playerManager.kick(playerId)) {
      this.playerStatus.delete(playerId)
    }
  }

  // Reconnect

  reconnect(socket: Socket) {
    const clientId = getClientId(socket)

    if (this._manager.clientId === clientId) {
      this.reconnectManager(socket)

      return
    }

    this.reconnectPlayer(socket)
  }

  private reconnectManager(socket: Socket) {
    const previousSocketId = this._manager.connected ? this._manager.id : null

    socket.join(this.gameId)
    this._manager.id = socket.id
    this._manager.connected = true
    this.cancelManagerGrace()

    if (previousSocketId && previousSocketId !== socket.id) {
      this.io
        .to(previousSocketId)
        .emit(EVENTS.GAME.RESET, "errors:game.managerAlreadyConnected")
      this.io.in(previousSocketId).disconnectSockets(true)
    }

    // IQ (SCRUM-27) : temps restant de la question en cours, pas sa durée complète.
    const status = this.round.statutPourArrivant(
      this.managerStatus ?? this.lastBroadcastStatus,
      false,
    ) ?? {
      name: STATUS.SHOW_ROOM,
      data: {
        text: "game:waitingForPlayers",
        inviteCode: this.inviteCode,
      },
    }

    socket.emit(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: this.gameId,
      inviteCode: this.inviteCode,
      settings: this._settings,
      locked: this._locked,
      currentQuestion: this.round.getReconnectInfo(),
      status,
      players: this.playerManager.getAll(),
    })
    socket.emit(EVENTS.GAME.TOTAL_PLAYERS, this.playerManager.joinedCount())

    // IQ (SCRUM-27) : le compteur de réponses reçues reprend où il en était.
    if (this.round.acceptsAnswers()) {
      socket.emit(EVENTS.GAME.PLAYER_ANSWER, this.round.nbReponses())
    }

    // IQ (SCRUM-27) : une ouverture en échec attend toujours sa relance.
    if (this.round.attendRelance()) {
      socket.emit(
        EVENTS.GAME.ERROR_MESSAGE,
        "errors:seance.lancementImpossible",
      )
    }

    registry.reactivateGame(this.gameId)
    console.log(`Manager reconnected to game ${this.inviteCode}`)
  }

  private reconnectPlayer(socket: Socket) {
    const clientId = getClientId(socket)
    const player = this.playerManager.findByClientId(clientId)

    if (!player) {
      return
    }

    socket.join(this.gameId)

    const oldSocketId = player.id
    const replacesConnection = player.connected && oldSocketId !== socket.id
    this.playerManager.updateSocketId(oldSocketId, socket.id)
    this.round.updatePlayerId(oldSocketId, socket.id)
    player.connected = true
    this.notifyPlayerUpdated(oldSocketId, player)

    if (replacesConnection) {
      this.io.in(oldSocketId).disconnectSockets(true)
    }

    const status = this.round.statutPourArrivant(
      this.playerStatus.get(oldSocketId) ?? this.lastBroadcastStatus,
    ) ?? {
      name: STATUS.WAIT,
      data: { text: "game:waitingForPlayers" },
    }

    const oldStatus = this.playerStatus.get(oldSocketId)

    if (oldStatus) {
      this.playerStatus.delete(oldSocketId)
      this.playerStatus.set(socket.id, oldStatus)
    }

    socket.emit(EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: this.gameId,
      gameMode: this.gameMode,
      currentQuestion: this.round.getReconnectInfo(),
      status,
      player: { username: player.username, points: player.points },
    })
    this.playerManager.broadcastCount()

    console.log(
      `Player ${player.username} reconnected to game ${this.inviteCode}`,
    )
  }

  // Disconnect helpers

  setManagerDisconnected() {
    this._manager.connected = false
  }

  removePlayer(socketId: string): Player | undefined {
    const player = this.playerManager.remove(socketId)

    if (player) {
      this.io.to(this._manager.id).emit(EVENTS.MANAGER.REMOVE_PLAYER, player.id)
      this.playerManager.broadcastCount()
    }

    return player
  }

  setPlayerDisconnected(socketId: string, timedOut = false) {
    this.playerManager.setDisconnected(socketId)
    this.playerManager.broadcastCount()
    this.round.endIfEveryoneAnswered()

    const player = this.playerManager.findById(socketId)

    if (player) {
      this.notifyPlayerUpdated(socketId, player, timedOut)
    }
  }

  private notifyPlayerUpdated(
    previousId: string,
    player: Player,
    timedOut = false,
  ) {
    this.io
      .to(this._manager.id)
      .emit(EVENTS.MANAGER.PLAYER_UPDATED, { previousId, player, timedOut })
  }

  // Game flow

  abortCooldown() {
    this.cooldown.abort()
  }

  async start(socket: Socket) {
    if (!this.started) {
      const away = this.playerManager.getAll().filter((p) => !p.connected)

      for (const player of away) {
        this.removePlayer(player.id)
      }
    }

    await this.round.start(socket)
  }

  selectAnswer(socket: Socket, answerIds: number[], fixe?: ReponseNotee) {
    this.round.selectAnswer(socket, answerIds, fixe)
  }

  /** IQ : vrai pendant la fenêtre de réponse d'une question. */
  get accepteReponses(): boolean {
    return this.round.acceptsAnswers()
  }

  /** IQ : lancement et clôture des questions enregistrés par la séance. */
  setCrochets(crochets: CrochetsQuestion) {
    this.round.setCrochets(crochets)
  }

  /** IQ (SCRUM-37) : podium de fin de quiz selon « afficher le classement » (E4). */
  definirClassementFinal(afficher: boolean) {
    this.round.setClassementFinal(afficher)
  }

  /** IQ (SCRUM-33) : affichage après question réglé dans le quiz (E4). */
  definirAffichage(mode: ModeAffichage) {
    this.round.setAffichage(mode)
  }

  advance() {
    this.round.advance()
  }

  /** IQ (SCRUM-31) : clôture anticipée ; false si aucune question ne prend de réponse. */
  cloreQuestion(): boolean {
    return this.round.cloreQuestion(RAISONS_CLOTURE.ENSEIGNANT)
  }
}

export default Game
