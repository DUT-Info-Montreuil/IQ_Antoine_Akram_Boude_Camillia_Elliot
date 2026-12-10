import type {
  Player,
  QuestionMedia,
  QuestionOptions,
  QuestionType,
} from "@razzia/common/types/game"

export const STATUS = {
  SHOW_ROOM: "SHOW_ROOM",
  SHOW_START: "SHOW_START",
  SHOW_PREPARED: "SHOW_PREPARED",
  SHOW_QUESTION: "SHOW_QUESTION",
  SELECT_ANSWER: "SELECT_ANSWER",
  SHOW_RESULT: "SHOW_RESULT",
  SHOW_RESPONSES: "SHOW_RESPONSES",
  SHOW_LEADERBOARD: "SHOW_LEADERBOARD",
  // IQ (SCRUM-33) : bonne réponse et répartition des réponses (écran E5b).
  SHOW_STATS: "SHOW_STATS",
  FINISHED: "FINISHED",
  SUMMARY: "SUMMARY",
  WAIT: "WAIT",
} as const

export type Status = (typeof STATUS)[keyof typeof STATUS]

export interface CommonStatusDataMap {
  SHOW_START: { time: number; subject: string }
  SHOW_PREPARED: {
    totalAnswers: number
    questionNumber: number
    questionType: QuestionType
  }
  SHOW_QUESTION: {
    question: string
    media?: QuestionMedia
    cooldown: number
  }
  SELECT_ANSWER: {
    question: string
    answers: string[]
    media?: QuestionMedia
    time: number
    totalPlayer: number
    questionType: QuestionType
    options?: QuestionOptions
    answersOnly: boolean
  }
  SHOW_RESULT: {
    correct: boolean
    message: string
    points: number
    myPoints: number
    rank: number
    aheadOfMe: string | null
  }
  WAIT: { text: string }
  FINISHED: {
    subject: string
    /** IQ (E6) : places 1 à 9 du classement final. */
    top: FinishedTopEntry[]
    rank?: number
    /** IQ (SCRUM-37) : « afficher le classement » décoché dans E4, top vide. */
    classementMasque?: boolean
  }
  SUMMARY: { subject: string; totalPlayers: number; totalQuestions: number }
}

/** IQ (E6) : une place du classement final, avec le rang d'avant la dernière question. */
export type FinishedTopEntry = Pick<Player, "username" | "points"> & {
  rank: number
  /** Absent si le joueur ne figurait pas dans le classement précédent. */
  oldRank?: number
}

interface ManagerExtraStatus {
  SHOW_ROOM: { text: string; inviteCode?: string }
  SHOW_RESPONSES: {
    question: string
    responses: Record<number, number>
    solutions?: number[]
    answers: string[]
    media?: QuestionMedia
    type: QuestionType
    options?: QuestionOptions
    note?: string
  }
  SHOW_LEADERBOARD: { oldLeaderboard: Player[]; leaderboard: Player[] }
  /**
   * IQ (SCRUM-33) : statistiques d'une question de séance, lues en base après
   * la clôture. Anonymes : aucun nom d'étudiant.
   */
  SHOW_STATS: {
    question: string
    answers: string[]
    solutions: number[]
    media?: QuestionMedia
    type: QuestionType
    note?: string
    /** Nombre de réponses qui cochent chaque proposition (même ordre que answers). */
    repartition: number[]
    /** Part des réponses qui cochent chaque proposition, en % arrondi. */
    pourcentages: number[]
    /** Réponses enregistrées pour la question (une réponse vide compte). */
    totalReponses: number
    /** Joueurs de la partie à la clôture. */
    totalJoueurs: number
  }
}

export type PlayerStatusDataMap = CommonStatusDataMap

export type ManagerStatusDataMap = CommonStatusDataMap & ManagerExtraStatus

export type StatusDataMap = PlayerStatusDataMap & ManagerStatusDataMap
