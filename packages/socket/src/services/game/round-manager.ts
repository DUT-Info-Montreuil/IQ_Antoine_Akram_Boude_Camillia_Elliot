import { nanoid } from "nanoid"
import type {
  Answer,
  GameResult,
  GameSettings,
  GameUpdateQuestion,
  ModeAffichage,
  Player,
  Question,
  QuestionResult,
  Quizz,
  QuizzMode,
  RaisonCloture,
} from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
// oxlint-disable typescript/no-unnecessary-condition
import {
  EVENTS,
  MAX_POINTS,
  MEDIA_TYPES,
  MODES_AFFICHAGE,
  NO_TIME_LIMIT,
  QUIZZ_MODES,
  RAISONS_CLOTURE,
} from "@razzia/common/constants"
import { isEstimationOptions } from "@razzia/common/questions/options"
import {
  type FinishedTopEntry,
  type Status,
  STATUS,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import {
  calculerRangs,
  comparerJoueurs,
  countAnswers,
  scoreQuestion,
  type ScoredPlayer,
} from "@razzia/socket/services/scoring/round"
import { orderToPoint, timeToPoint } from "@razzia/socket/utils/game"
import sleep, { SECOND_MS } from "@razzia/socket/utils/sleep"

// IQ (E6) : le classement final affiche le podium puis les places 4 à 9.
const PLACES_CLASSEMENT_FINAL = 9

type BroadcastFn = <T extends Status>(
  _status: T,
  _data: StatusDataMap[T],
) => void
type SendFn = <T extends Status>(
  _target: string,
  _status: T,
  _data: StatusDataMap[T],
) => void

export interface RoundManagerOptions {
  quizz: Quizz
  players: PlayerManager
  cooldown: CooldownTimer
  io: Server
  gameId: string
  getManagerId: () => string
  broadcast: BroadcastFn
  send: SendFn
  onNewQuestion: () => void
  onGameFinished: (_result: GameResult) => void
  getSettings: () => GameSettings
}

interface RoundStep {
  name: string
  gameModes: QuizzMode[]
  skip?: () => boolean
  enter: () => void
  delay: (_settings: GameSettings) => number
}

/**
 * IQ : appelés à l'ouverture et à la clôture de chaque question (lancement en base, CU 2.3).
 * `echeance` (SCRUM-27) est la fin de la fenêtre de réponse, celle du minuteur :
 * le lancement l'enregistre comme clôture prévue. Si l'ouverture échoue, la
 * question ne s'ouvre pas et l'enseignant peut la relancer.
 */
export interface CrochetsQuestion {
  ouverture?: (_indice: number, _echeance?: Date) => Promise<void>
  cloture?: (_indice: number) => Promise<void>
  /** SCRUM-33 : répartition des réponses enregistrées en base, après la clôture. */
  statistiques?: (_indice: number) => Promise<RepartitionReponses>
  /** SCRUM-36 : scores des participants recalculés en base (clé : clientId). */
  scores?: (_indice: number) => Promise<Map<string, ScoreEnBase>>
}

/** IQ (SCRUM-36) : score d'un participant d'après ses réponses en base. */
export interface ScoreEnBase {
  /** Points de classement de la question qui vient de se clore. */
  pointsQuestion: number
  /** Total du quiz, jamais sous 0. */
  total: number
  /** Temps de réponse cumulé, pour départager les ex æquo. */
  tempsCumuleMs: number
}

/** IQ (SCRUM-33) : réponses d'une question close, comptées en base. */
export interface RepartitionReponses {
  /** Réponses qui cochent chaque proposition, dans l'ordre des propositions. */
  parProposition: number[]
  /** Réponses enregistrées (une réponse vide compte, sans cocher rien). */
  total: number
}

/** IQ : réponse de séance notée par ScoreService (SCRUM-28, SCRUM-32). */
export interface ReponseNotee {
  /** Points de classement, ceux écrits en base. */
  points: number
  /** Temps mis à répondre, mesuré à la réception de la réponse. */
  tempsReponseMs: number
}

export type StatutEnvoye = {
  [S in Status]: { name: S; data: StatusDataMap[S] }
}[Status]

export class RoundManager {
  private readonly opts: RoundManagerOptions
  private readonly steps: RoundStep[]
  private started = false
  private currentQuestion = 0
  private currentStep = -1
  private playersAnswers: Answer[] = []
  private startTime = 0
  private acceptingAnswers = false
  // IQ (SCRUM-31) : entre la fin de la fenêtre de réponse et la correction.
  private clotureEnCours = false
  private raisonCloture: RaisonCloture = RAISONS_CLOTURE.TEMPS_ECOULE
  private leaderboard: Player[] = []
  private tempOldLeaderboard: Player[] | null = null
  // IQ (E6) : classement d'avant la dernière question corrigée, pour les
  // flèches d'évolution du classement final.
  private classementPrecedent: Player[] = []
  private questionsHistory: QuestionResult[] = []
  private autoAdvanceTimer: NodeJS.Timeout | null = null
  private crochets: CrochetsQuestion = {}
  // IQ (SCRUM-27) : instants (horloge serveur) de fin de lecture et de fin des
  // réponses, pour donner le temps restant à qui arrive en cours de question.
  private finLecture: number | null = null
  private echeanceReponses: number | null = null
  // IQ (SCRUM-27) : l'ouverture en base a échoué, l'enseignant peut relancer.
  private ouvertureEnEchec = false
  // IQ (SCRUM-33) : réglage du quiz de séance ; null pour une partie Razzia.
  private affichage: ModeAffichage | null = null
  // IQ (SCRUM-33) : répartition lue en base à la clôture de la question.
  private repartitionBase: RepartitionReponses | null = null
  // IQ (SCRUM-37) : podium de fin de quiz (« afficher le classement », E4).
  private classementFinal = true
  // IQ (SCRUM-36) : scores relus en base à la clôture de la question.
  private scoresBase: Map<string, ScoreEnBase> | null = null

  constructor(opts: RoundManagerOptions) {
    this.opts = opts

    const steps: RoundStep[] = [
      {
        name: "reveal",
        gameModes: [QUIZZ_MODES.QUIZ, QUIZZ_MODES.SURVEY],
        enter: () => {
          this.showResults()
        },
        delay: (settings) => settings.autoAdvance.responsesDelay,
      },
      {
        name: "leaderboard",
        gameModes: [QUIZZ_MODES.QUIZ],
        // IQ (SCRUM-33) : le classement n'est montré qu'en mode CLASSEMENT.
        skip: () =>
          this.isLastQuestion() ||
          this.isSameCategoryNext() ||
          (this.affichage !== null &&
            this.affichage !== MODES_AFFICHAGE.CLASSEMENT),
        enter: () => {
          this.showLeaderboard()
        },
        delay: (settings) => settings.autoAdvance.leaderboardDelay,
      },
    ]

    this.steps = steps.filter((step) =>
      step.gameModes.includes(opts.quizz.gameMode),
    )
  }

  isStarted(): boolean {
    return this.started
  }

  // IQ : entre l'affichage de l'énoncé et la révélation de la réponse. Une
  // question dont l'ouverture a échoué n'a pas de lancement : elle ne bloque
  // pas l'ouverture d'un autre quiz.
  isQuestionOpen(): boolean {
    return this.started && this.isAskingQuestion() && !this.ouvertureEnEchec
  }

  // IQ : vrai pendant la fenêtre de réponse (SELECT_ANSWER).
  acceptsAnswers(): boolean {
    return this.acceptingAnswers
  }

  /** IQ (SCRUM-27) : l'ouverture a échoué, « Suivant » la relance. */
  attendRelance(): boolean {
    return this.started && this.ouvertureEnEchec
  }

  /** IQ (SCRUM-27) : réponses déjà reçues à la question en cours. */
  nbReponses(): number {
    return this.playersAnswers.length
  }

  /**
   * IQ (SCRUM-27) : statut à envoyer à qui arrive en cours de partie (retardataire,
   * reconnexion), avec le temps restant calé sur le serveur et non la durée
   * complète : tout le monde voit le même minuteur. Pendant la clôture ou les
   * résultats, l'ancien SELECT_ANSWER n'a plus cours : un joueur attend la
   * suite, l'enseignant garde l'écran de la question à 0 s.
   */
  statutPourArrivant(
    dernier: StatutEnvoye | null,
    pourJoueur = true,
  ): StatutEnvoye | null {
    if (!dernier) {
      return null
    }

    const secondesAvant = (instant: number) =>
      Math.max(0, Math.ceil((instant - Date.now()) / SECOND_MS))

    if (dernier.name === STATUS.SELECT_ANSWER) {
      if (!this.acceptingAnswers && pourJoueur) {
        return { name: STATUS.WAIT, data: { text: "game:attenteSuite" } }
      }

      if (this.acceptingAnswers && this.echeanceReponses === null) {
        return dernier
      }

      return {
        name: STATUS.SELECT_ANSWER,
        data: {
          ...dernier.data,
          time:
            this.acceptingAnswers && this.echeanceReponses !== null
              ? secondesAvant(this.echeanceReponses)
              : 0,
          totalPlayer: this.opts.players.count(),
        },
      }
    }

    if (dernier.name === STATUS.SHOW_QUESTION && this.finLecture !== null) {
      return {
        name: STATUS.SHOW_QUESTION,
        data: { ...dernier.data, cooldown: secondesAvant(this.finLecture) },
      }
    }

    return dernier
  }

  /**
   * IQ (SCRUM-31) : ferme tout de suite la fenêtre de réponse de la question en
   * cours. Renvoie false si aucune question ne prend de réponse (déjà close,
   * pas encore ouverte), pour qu'un double clic ne fasse rien de plus.
   */
  cloreQuestion(raison: RaisonCloture): boolean {
    if (!this.acceptingAnswers) {
      return false
    }

    this.acceptingAnswers = false
    this.raisonCloture = raison
    this.opts.cooldown.abort()

    return true
  }

  /** IQ : arrête la partie retirée du registre (fin de séance, nouveau quiz). */
  stop(): void {
    this.started = false
    this.clearAutoAdvance()
  }

  setCrochets(crochets: CrochetsQuestion): void {
    this.crochets = crochets
  }

  /** IQ (SCRUM-37) : montrer ou non le podium à la fin du quiz. */
  setClassementFinal(afficher: boolean): void {
    this.classementFinal = afficher
  }

  /** IQ (SCRUM-33) : ce que le projecteur montre après chaque question. */
  setAffichage(mode: ModeAffichage): void {
    this.affichage = mode
  }

  /**
   * IQ (SCRUM-33) : répartition des réponses en base. En cas d'échec, celle des
   * réponses reçues par le moteur, qui sont les mêmes une fois la clôture faite.
   */
  private async lireRepartition(): Promise<RepartitionReponses | null> {
    if (!this.crochets.statistiques) {
      return null
    }

    try {
      return await this.crochets.statistiques(this.currentQuestion)
    } catch (error) {
      console.error("Statistiques de question IQ :", error)

      return null
    }
  }

  /** IQ (SCRUM-36) : scores en base ; null (valeurs du moteur) en cas d'échec. */
  private async lireScores(): Promise<Map<string, ScoreEnBase> | null> {
    if (!this.crochets.scores || this.isSurvey()) {
      return null
    }

    try {
      return await this.crochets.scores(this.currentQuestion)
    } catch (error) {
      console.error("Scores de question IQ :", error)

      return null
    }
  }

  /**
   * IQ (SCRUM-36) : les points, le total et le temps cumulé de la base
   * remplacent ceux du moteur, puis le classement est retrié : l'étudiant et
   * l'enseignant voient le même rang. Un joueur sans participation garde les
   * valeurs du moteur (il n'a rien répondu).
   */
  private appliquerScoresBase(joueurs: ScoredPlayer[]): ScoredPlayer[] {
    const scores = this.scoresBase

    if (!scores) {
      return joueurs
    }

    joueurs.forEach((joueur) => {
      const score = scores.get(joueur.clientId)

      if (score) {
        joueur.points = score.total
        joueur.lastPoints = score.pointsQuestion
        joueur.lastCorrect = score.pointsQuestion > 0
        joueur.tempsCumuleMs = score.tempsCumuleMs
      }
    })

    return [...joueurs].sort(comparerJoueurs)
  }

  private repartitionMoteur(): RepartitionReponses {
    const comptes = countAnswers(this.playersAnswers)

    return {
      parProposition: this.question.answers.map((_, i) => comptes[i] ?? 0),
      total: this.playersAnswers.length,
    }
  }

  /** IQ (SCRUM-33) : écran E5b, bonne réponse et répartition anonyme. */
  private envoyerStatistiques(): void {
    const { parProposition, total } =
      this.repartitionBase ?? this.repartitionMoteur()
    // Une proposition inconnue du moteur ne décale pas les barres.
    const repartition = this.question.answers.map(
      (_, i) => parProposition.at(i) ?? 0,
    )

    this.opts.send(this.opts.getManagerId(), STATUS.SHOW_STATS, {
      question: this.question.question,
      answers: this.question.answers,
      solutions: this.question.solutions ?? [],
      media: this.question.media,
      type: this.question.type,
      note: this.question.note,
      repartition,
      pourcentages: repartition.map((nb) =>
        total > 0 ? Math.round((nb / total) * 100) : 0,
      ),
      totalReponses: total,
      totalJoueurs: this.opts.players.count(),
    })
  }

  private async appelerCrochet(crochet: CrochetsQuestion["ouverture"]) {
    try {
      await crochet?.(this.currentQuestion)
    } catch (error) {
      console.error("Crochet de question IQ :", error)
    }
  }

  private get question(): Question {
    return this.opts.quizz.questions[this.currentQuestion]
  }

  private isAskingQuestion(): boolean {
    return this.currentStep < 0
  }

  private isLastQuestion(): boolean {
    return !this.opts.quizz.questions[this.currentQuestion + 1]
  }

  private isSameCategoryNext(): boolean {
    const category = this.question.category?.trim()
    const next = this.opts.quizz.questions[this.currentQuestion + 1]

    return Boolean(category) && next?.category?.trim() === category
  }

  private isSurvey(): boolean {
    return this.opts.quizz.gameMode === QUIZZ_MODES.SURVEY
  }

  // ── Auto advance ─────────────────────────────────────────────────────────

  clearAutoAdvance(): void {
    if (!this.autoAdvanceTimer) {
      return
    }

    clearInterval(this.autoAdvanceTimer)
    this.autoAdvanceTimer = null
    this.emitAutoAdvance(null)
  }

  private emitAutoAdvance(state: { seconds: number; total: number } | null) {
    this.opts.io
      .to(this.opts.getManagerId())
      .emit(EVENTS.MANAGER.AUTO_ADVANCE, state)
  }

  private scheduleAutoAdvance(delay: number): void {
    this.clearAutoAdvance()

    if (!this.opts.getSettings().autoAdvance.enable) {
      return
    }

    let remaining = delay

    this.emitAutoAdvance({ seconds: remaining, total: delay })

    this.autoAdvanceTimer = setInterval(() => {
      remaining -= 1

      if (remaining > 0) {
        this.emitAutoAdvance({ seconds: remaining, total: delay })

        return
      }

      this.clearAutoAdvance()
      this.advance()
    }, SECOND_MS)
  }

  // ── Flow ─────────────────────────────────────────────────────────────────

  getReconnectInfo(): GameUpdateQuestion | null {
    if (!this.started) {
      return null
    }

    return {
      current: this.currentQuestion + 1,
      total: this.opts.quizz.questions.length,
    }
  }

  async start(socket: Socket): Promise<void> {
    if (this.started) {
      return
    }

    if (this.opts.players.count() === 0) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.noPlayersConnected")

      return
    }

    this.started = true

    this.opts.broadcast(STATUS.SHOW_START, {
      time: 3,
      subject: this.opts.quizz.subject,
    })

    await sleep(3)

    this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.START_COOLDOWN)
    await this.opts.cooldown.start(3)

    void this.newQuestion()
  }

  advance(): void {
    if (!this.started) {
      return
    }

    this.clearAutoAdvance()

    if (this.isAskingQuestion()) {
      // IQ (SCRUM-27) : « Suivant » relance une ouverture qui a échoué.
      if (this.ouvertureEnEchec) {
        this.ouvertureEnEchec = false
        void this.ouvrirReponses()

        return
      }

      this.cloreQuestion(RAISONS_CLOTURE.ENSEIGNANT)

      return
    }

    this.runStep(this.currentStep + 1)
  }

  private runStep(index: number): void {
    const step = this.steps[index]

    if (!step) {
      this.nextQuestion()

      return
    }

    if (step.skip?.()) {
      this.runStep(index + 1)

      return
    }

    this.currentStep = index
    step.enter()
    this.scheduleAutoAdvance(step.delay(this.opts.getSettings()))
  }

  private nextQuestion(): void {
    if (this.isLastQuestion()) {
      this.finish()

      return
    }

    this.currentQuestion += 1
    void this.newQuestion()
  }

  private async newQuestion(): Promise<void> {
    if (!this.started) {
      return
    }

    this.currentStep = -1

    this.opts.onNewQuestion()

    this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, {
      current: this.currentQuestion + 1,
      total: this.opts.quizz.questions.length,
    })

    this.opts.broadcast(STATUS.SHOW_PREPARED, {
      totalAnswers: this.question.answers.length,
      questionNumber: this.currentQuestion + 1,
      questionType: this.question.type,
    })

    await sleep(2)

    if (!this.started) {
      return
    }

    const imageMedia = (() => {
      if (this.question.media?.type !== MEDIA_TYPES.IMAGE) {
        return undefined
      }

      return this.question.media
    })()

    this.finLecture = Date.now() + this.question.cooldown * SECOND_MS
    this.opts.broadcast(STATUS.SHOW_QUESTION, {
      question: this.question.question,
      media: imageMedia,
      cooldown: this.question.cooldown,
    })

    await sleep(this.question.cooldown)
    this.finLecture = null

    if (!this.started) {
      return
    }

    await this.ouvrirReponses()
  }

  /**
   * Ouvre la fenêtre de réponse jusqu'à l'échéance, puis clôt la question.
   * IQ (SCRUM-27) : l'échéance est fixée avant l'ouverture en base, qui
   * l'enregistre comme clôture prévue ; le minuteur finit au même instant.
   */
  private async ouvrirReponses(): Promise<void> {
    const { time } = this.question
    const debut = Date.now()
    const echeance = time === NO_TIME_LIMIT ? null : debut + time * SECOND_MS

    try {
      await this.crochets.ouverture?.(
        this.currentQuestion,
        echeance === null ? undefined : new Date(echeance),
      )
    } catch (error) {
      console.error("Ouverture de question IQ :", error)

      if (this.started) {
        // Énoncé toujours affiché ; « Suivant » relance l'ouverture (advance).
        this.ouvertureEnEchec = true
        this.opts.io
          .to(this.opts.getManagerId())
          .emit(EVENTS.GAME.ERROR_MESSAGE, "errors:seance.lancementImpossible")
      }

      return
    }

    // Partie retirée pendant l'écriture : le lancement ne reste pas ouvert.
    if (!this.started) {
      await this.appelerCrochet(this.crochets.cloture)

      return
    }

    this.startTime = debut
    this.echeanceReponses = echeance
    this.acceptingAnswers = true

    this.opts.broadcast(STATUS.SELECT_ANSWER, {
      question: this.question.question,
      answers: this.question.answers,
      media: this.question.media,
      // Temps restant : l'écriture en base a pu prendre quelques millisecondes.
      time:
        echeance === null
          ? time
          : Math.max(0, Math.ceil((echeance - Date.now()) / SECOND_MS)),
      totalPlayer: this.opts.players.count(),
      questionType: this.question.type,
      options: this.question.options,
      answersOnly: this.opts.getSettings().answersOnly,
    })

    await (echeance === null
      ? this.opts.cooldown.start(NO_TIME_LIMIT)
      : this.opts.cooldown.jusqua(echeance))
    this.echeanceReponses = null
    await this.cloturer()

    if (!this.started) {
      return
    }

    this.runStep(0)
  }

  /** IQ (SCRUM-31) : annonce la clôture, puis enregistre le lancement CLOSE. */
  private async cloturer(): Promise<void> {
    this.acceptingAnswers = false
    this.clotureEnCours = true

    if (this.started) {
      this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.QUESTION_CLOSED, {
        question: this.currentQuestion + 1,
        raison: this.raisonCloture,
      })
    }

    // Le crochet attend les réponses reçues à temps mais encore en cours d'écriture.
    await this.appelerCrochet(this.crochets.cloture)

    // SCRUM-36 : idem pour les scores de chaque étudiant.
    this.scoresBase = await this.lireScores()
    // SCRUM-33 : chiffres lus une fois toutes les réponses écrites en base.
    this.repartitionBase =
      this.affichage === MODES_AFFICHAGE.STATISTIQUES
        ? await this.lireRepartition()
        : null
    this.clotureEnCours = false
    this.raisonCloture = RAISONS_CLOTURE.TEMPS_ECOULE
  }

  // ── Steps ────────────────────────────────────────────────────────────────

  private recordHistory(players: Player[], scored: ScoredPlayer[] = []): void {
    this.questionsHistory.push({
      ...this.question,
      solutions: this.isSurvey() ? undefined : this.question.solutions,
      playerAnswers: players.map((player) => {
        const score = scored.find((s) => s.id === player.id)

        return {
          playerName: player.username,
          answerIds:
            this.playersAnswers.find((a) => a.playerId === player.id)
              ?.answerIds ?? null,
          ...(score && {
            correct: score.lastCorrect,
            points: score.lastPoints,
          }),
        }
      }),
    })
  }

  private showResults(): void {
    const currentPlayers = this.opts.players.getAll()
    const answerCounts = countAnswers(this.playersAnswers)

    if (this.isSurvey()) {
      this.opts.send(this.opts.getManagerId(), STATUS.SHOW_RESPONSES, {
        ...this.question,
        solutions: undefined,
        responses: answerCounts,
      })

      currentPlayers.forEach((player) => {
        this.opts.send(player.id, STATUS.WAIT, {
          text: "game:answerNoted",
        })
      })

      this.recordHistory(currentPlayers)
      this.playersAnswers = []

      return
    }

    const oldLeaderboard = (() => {
      if (this.leaderboard.length === 0) {
        return currentPlayers.map((p) => ({ ...p }))
      }

      return this.leaderboard.map((p) => ({ ...p }))
    })()

    const sortedPlayers = this.appliquerScoresBase(
      scoreQuestion(this.question, currentPlayers, this.playersAnswers),
    )

    this.scoresBase = null

    this.opts.players.replace(sortedPlayers)

    // IQ (SCRUM-32) : ex æquo départagés au temps cumulé ; égalité parfaite = même rang.
    const rangs = calculerRangs(sortedPlayers)

    sortedPlayers.forEach((player, index) => {
      const aheadPlayer = sortedPlayers[index - 1]

      this.opts.send(player.id, STATUS.SHOW_RESULT, {
        correct: player.lastCorrect,
        message: player.lastCorrect ? "game:correct" : "game:wrong",
        points: player.lastPoints,
        myPoints: player.points,
        rank: rangs[index],
        aheadOfMe: aheadPlayer ? aheadPlayer.username : null,
      })
    })

    // IQ (SCRUM-33) : selon le réglage du quiz de séance. Avec AUCUN, l'écran
    // de l'enseignant ne change pas et « Suivant » ouvre la question suivante.
    if (this.affichage === MODES_AFFICHAGE.STATISTIQUES) {
      this.envoyerStatistiques()
    } else if (this.affichage !== MODES_AFFICHAGE.AUCUN) {
      this.opts.send(this.opts.getManagerId(), STATUS.SHOW_RESPONSES, {
        ...this.question,
        responses: answerCounts,
      })
    }

    this.repartitionBase = null
    this.recordHistory(currentPlayers, sortedPlayers)

    this.leaderboard = sortedPlayers
    this.tempOldLeaderboard ??= oldLeaderboard
    this.classementPrecedent = oldLeaderboard
    this.playersAnswers = []
  }

  private showLeaderboard(): void {
    const oldLeaderboard = this.tempOldLeaderboard ?? this.leaderboard

    this.opts.send(this.opts.getManagerId(), STATUS.SHOW_LEADERBOARD, {
      oldLeaderboard: oldLeaderboard.slice(0, 5),
      leaderboard: this.leaderboard.slice(0, 5),
    })

    this.tempOldLeaderboard = null
  }

  private finishSurvey(): void {
    const players = this.opts.players.getAll()

    const summary = {
      subject: this.opts.quizz.subject,
      totalPlayers: players.length,
      totalQuestions: this.opts.quizz.questions.length,
    }

    this.opts.send(this.opts.getManagerId(), STATUS.SUMMARY, summary)

    players.forEach((player) => {
      this.opts.send(player.id, STATUS.SUMMARY, summary)
    })
  }

  private finish(): void {
    this.started = false
    this.clearAutoAdvance()

    const finalPlayers = this.isSurvey()
      ? this.opts.players.getAll()
      : this.leaderboard
    const rangsFinaux = this.isSurvey()
      ? finalPlayers.map((_, index) => index + 1)
      : calculerRangs(finalPlayers)

    this.opts.onGameFinished({
      id: `${Date.now()}-${nanoid(8)}`,
      gameMode: this.opts.quizz.gameMode,
      subject: this.opts.quizz.subject,
      date: new Date().toISOString(),
      players: finalPlayers.map((player, index) => ({
        username: player.username,
        points: player.points,
        rank: rangsFinaux[index],
      })),
      questions: this.questionsHistory,
    })

    if (this.isSurvey()) {
      this.finishSurvey()

      return
    }

    // IQ (SCRUM-37) : classement masqué, aucun nom n'est envoyé ; chaque
    // étudiant garde son propre rang. E6 : places 1 à 9, avec l'ancien rang.
    const top = this.classementFinal ? this.classementFinalAvecEvolution() : []
    const masque = this.classementFinal ? {} : { classementMasque: true }

    this.opts.send(this.opts.getManagerId(), STATUS.FINISHED, {
      subject: this.opts.quizz.subject,
      top,
      ...masque,
    })

    this.leaderboard.forEach((player, index) => {
      this.opts.send(player.id, STATUS.FINISHED, {
        subject: this.opts.quizz.subject,
        top,
        rank: rangsFinaux[index],
        ...masque,
      })
    })
  }

  private classementFinalAvecEvolution(): FinishedTopEntry[] {
    const rangs = calculerRangs(this.leaderboard)
    const rangsPrecedents = calculerRangs(this.classementPrecedent)
    const ancienRang = new Map(
      this.classementPrecedent.map((p, index) => [
        p.id,
        rangsPrecedents[index],
      ]),
    )

    return this.leaderboard
      .slice(0, PLACES_CLASSEMENT_FINAL)
      .map(({ id, username, points }, index) => {
        const oldRank = ancienRang.get(id)

        return {
          username,
          points,
          rank: rangs[index],
          ...(oldRank === undefined ? {} : { oldRank }),
        }
      })
  }

  // ── Player actions ───────────────────────────────────────────────────────

  private normalizeAnswer(answerIds: number[]): number[] | null {
    const { options } = this.question

    if (!isEstimationOptions(options)) {
      return answerIds
    }

    const value = answerIds.at(0)

    if (
      answerIds.length !== 1 ||
      value === undefined ||
      !Number.isFinite(value)
    ) {
      return null
    }

    return [Math.min(options.max, Math.max(options.min, value))]
  }

  /**
   * IQ : `fixe` = réponse de séance déjà notée par ScoreService : ses points de
   * classement (ceux de la base) et son temps de réponse (SCRUM-32).
   */
  selectAnswer(socket: Socket, answerIds: number[], fixe?: ReponseNotee): void {
    const player = this.opts.players.findById(socket.id)
    const pointsFixes = fixe?.points

    // IQ : une réponse de séance reçue avant la clôture (pointsFixes) compte
    // même si son écriture en base finit pendant la clôture.
    const recevable =
      this.acceptingAnswers ||
      (pointsFixes !== undefined && this.clotureEnCours)

    if (!player || !recevable) {
      return
    }

    if (this.playersAnswers.find((a) => a.playerId === socket.id)) {
      return
    }

    const submitted = this.normalizeAnswer(answerIds)

    if (!submitted) {
      return
    }

    const points = (() => {
      if (pointsFixes !== undefined) {
        return pointsFixes
      }

      if (isEstimationOptions(this.question.options)) {
        return this.question.maxPoints ?? MAX_POINTS
      }

      if (this.question.time === NO_TIME_LIMIT) {
        return orderToPoint(
          this.playersAnswers.length,
          this.opts.players.count(),
          this.question.maxPoints,
        )
      }

      return timeToPoint(this.startTime, this.question)
    })()

    this.playersAnswers.push({
      playerId: player.id,
      answerIds: submitted,
      points,
      pointsFixes: pointsFixes !== undefined,
      // IQ (SCRUM-32) : départage des ex æquo au temps cumulé.
      tempsReponseMs:
        fixe?.tempsReponseMs ?? Math.max(0, Date.now() - this.startTime),
    })

    this.opts.send(socket.id, STATUS.WAIT, {
      text: "game:waitingForAnswers",
    })

    socket
      .to(this.opts.gameId)
      .emit(EVENTS.GAME.PLAYER_ANSWER, this.playersAnswers.length)
    this.opts.players.broadcastCount()
    this.endIfEveryoneAnswered()
  }

  updatePlayerId(oldId: string, newId: string): void {
    this.playersAnswers = this.playersAnswers.map((answer) =>
      answer.playerId === oldId ? { ...answer, playerId: newId } : answer,
    )
  }

  endIfEveryoneAnswered(): void {
    if (!this.acceptingAnswers) {
      return
    }

    const connected = this.opts.players.getAll().filter((p) => p.connected)
    const everyoneAnswered = connected.every((player) =>
      this.playersAnswers.some((a) => a.playerId === player.id),
    )

    if (connected.length > 0 && everyoneAnswered) {
      this.cloreQuestion(RAISONS_CLOTURE.TOUS_ONT_REPONDU)
    }
  }
}
