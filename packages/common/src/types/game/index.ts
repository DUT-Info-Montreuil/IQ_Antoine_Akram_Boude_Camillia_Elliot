import type {
  ACCEPTED_MEDIA_TYPES,
  ESTIMATION_INPUT_MODES,
  MEDIA_TYPES,
  QUESTION_TYPES,
  MODES_AFFICHAGE,
  QUIZZ_MODES,
  RAISONS_CLOTURE,
  SCORING_MODES,
} from "@razzia/common/constants"

/** IQ (SCRUM-31) : raison de la clôture d'une question. */
export type RaisonCloture =
  (typeof RAISONS_CLOTURE)[keyof typeof RAISONS_CLOTURE]

/** IQ (SCRUM-33) : mode d'affichage après une question. */
export type ModeAffichage =
  (typeof MODES_AFFICHAGE)[keyof typeof MODES_AFFICHAGE]

/** IQ (SCRUM-31) : charge utile de game:questionClosed. */
export interface QuestionClose {
  /** Numéro de la question dans le quiz, à partir de 1. */
  question: number
  raison: RaisonCloture
}

export type QuizzMode = (typeof QUIZZ_MODES)[keyof typeof QUIZZ_MODES]

export type QuestionType = (typeof QUESTION_TYPES)[keyof typeof QUESTION_TYPES]

export type ScoringMode = (typeof SCORING_MODES)[keyof typeof SCORING_MODES]

export interface MultiQuestionOptions {
  scoringMode: ScoringMode
}

export type EstimationInputMode =
  (typeof ESTIMATION_INPUT_MODES)[keyof typeof ESTIMATION_INPUT_MODES]

export interface EstimationQuestionOptions {
  inputMode: EstimationInputMode
  min: number
  max: number
  step: number
  margin: number
}

export type QuestionOptions = MultiQuestionOptions | EstimationQuestionOptions

export interface Player {
  id: string
  clientId: string
  connected: boolean
  username: string
  points: number
  streak: number
  /**
   * IQ (SCRUM-32) : temps de réponse cumulé sur le quiz (ms), pour départager
   * les ex æquo. Une question sans réponse compte toute sa durée.
   */
  tempsCumuleMs?: number
}

export interface Answer {
  playerId: string
  answerIds: number[]
  points: number
  /** IQ : `points` vient de ScoreService (barème et rapidité du dossier), à garder tel quel. */
  pointsFixes?: boolean
  /** IQ (SCRUM-32) : temps mis à répondre (ms), mesuré par le serveur. */
  tempsReponseMs?: number
}

export type QuestionMediaType =
  | (typeof MEDIA_TYPES)[keyof typeof MEDIA_TYPES]
  | undefined

export interface QuestionMedia {
  type?: QuestionMediaType
  url: string
}

export type UploadedMediaType =
  (typeof ACCEPTED_MEDIA_TYPES)[keyof typeof ACCEPTED_MEDIA_TYPES]["type"]

export interface UploadedMedia {
  name: string
  url: string
  type: UploadedMediaType
}

export interface Question {
  type: QuestionType
  question: string
  category?: string
  note?: string
  media?: QuestionMedia
  answers: string[]
  /** Points awarded for each answer option (same index as answers). */
  answerPoints?: number[]
  solutions?: number[]
  cooldown: number
  time: number
  maxPoints?: number
  penalty?: number
  options?: QuestionOptions
}

export interface Quizz {
  gameMode: QuizzMode
  subject: string
  questions: Question[]
}

export type QuizzWithId = Quizz & { id: string }

export interface QuizzMeta {
  id: string
  subject: string
}

export interface AutoAdvanceSettings {
  enable: boolean
  responsesDelay: number
  leaderboardDelay: number
}

export interface GameSettings {
  generatedUsernames: boolean
  answersOnly: boolean
  autoAdvance: AutoAdvanceSettings
}

export interface GameUpdateQuestion {
  current: number
  total: number
}

export interface PlayerAnswerRecord {
  playerName: string
  answerIds: number[] | null
  correct?: boolean
  points?: number
}

export type QuestionResult = Question & {
  playerAnswers: PlayerAnswerRecord[]
}

export interface GameResultPlayer {
  username: string
  points: number
  rank: number
}

export interface GameResult {
  id: string
  gameMode: QuizzMode
  subject: string
  date: string
  players: GameResultPlayer[]
  questions: QuestionResult[]
}

export interface GameResultMeta {
  id: string
  gameMode: QuizzMode
  subject: string
  date: string
  playerCount: number
}
