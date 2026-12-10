import { z } from "zod"

/** SCRUM-39 (CU 3.1) : nombre de lignes renvoyées au plus par un classement. */
export const LIMITE_CLASSEMENT_MAX = 100

const entierPositif = z.coerce
  .number("errors:invalidRequest")
  .int("errors:invalidRequest")
  .positive("errors:invalidRequest")

/** Requête de GET /api/quiz/{idQuiz}/classement?seance=&limite= (Tableau 38). */
export const classementQuizQueryValidator = z.object({
  seance: entierPositif.optional(),
  limite: entierPositif
    .max(LIMITE_CLASSEMENT_MAX, "errors:invalidRequest")
    .optional(),
})

export type ClassementQuizQuery = z.infer<typeof classementQuizQueryValidator>

/** Une ligne du classement (Tableau 42). */
export interface LigneClassement {
  rang: number
  /** Rang avant la dernière question jouée ; null s'il n'y en a pas. */
  rangPrecedent: number | null
  pseudo: string
  /** Total des points de classement du quiz (rapidité comprise). */
  points: number
}

/**
 * Objet Classement du dossier (Tableau 42), avec en plus le quiz et la séance
 * classés : sans paramètre `seance`, le front sait ainsi laquelle a été retenue.
 */
export interface Classement {
  idQuiz: number
  /** Vaut null si le quiz n'a encore été joué dans aucune séance. */
  idSeance: number | null
  lignes: LigneClassement[]
  /** Participants classés, même au-delà de la limite. */
  nbParticipants: number
}
