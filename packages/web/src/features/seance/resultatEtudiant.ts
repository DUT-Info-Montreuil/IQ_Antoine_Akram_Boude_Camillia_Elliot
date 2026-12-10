/** Résultat de l'étudiant après une question et à la fin du quiz (CU 2.3, S4, SCRUM-36). */
import { STATUS } from "@razzia/common/types/game/status"
import { estReponseEnvoyee } from "@razzia/web/features/seance/reprise"

/**
 * Ce que le front retient pendant la question pour l'écran S4 : SHOW_RESULT
 * ne renvoie ni les propositions, ni le nombre de joueurs, ni l'ancien rang.
 */
export interface SuiviQuestion {
  propositions: string[]
  totalJoueurs: number | null
  /** Propositions envoyées par l'étudiant (null : rien envoyé ou inconnu). */
  choix: number[] | null
  /** Le serveur a accusé réception de la réponse (WAIT game:waitingForAnswers). */
  repondu: boolean
  rang: number | null
  ancienRang: number | null
  /** SHOW_RESULT de cette question déjà compté (une reprise le renvoie). */
  resultatCompte: boolean
}

export const SUIVI_INITIAL: SuiviQuestion = {
  propositions: [],
  totalJoueurs: null,
  choix: null,
  repondu: false,
  rang: null,
  ancienRang: null,
  resultatCompte: false,
}

interface StatutRecu {
  name: string
  data: unknown
}

/** Met à jour le suivi à chaque statut reçu du serveur. */
export const suivreStatut = (
  suivi: SuiviQuestion,
  statut: StatutRecu,
): SuiviQuestion => {
  if (statut.name === STATUS.SELECT_ANSWER) {
    const { answers, totalPlayer } = statut.data as {
      answers: string[]
      totalPlayer: number
    }

    return {
      ...suivi,
      propositions: answers,
      totalJoueurs: totalPlayer,
      choix: null,
      repondu: false,
      resultatCompte: false,
    }
  }

  if (estReponseEnvoyee(statut)) {
    return { ...suivi, repondu: true }
  }

  if (statut.name === STATUS.SHOW_RESULT && !suivi.resultatCompte) {
    const { rank } = statut.data as { rank: number }

    return {
      ...suivi,
      ancienRang: suivi.rang,
      rang: rank,
      resultatCompte: true,
    }
  }

  return suivi
}

/**
 * Le français ne groupe pas 4 chiffres par défaut ; la maquette écrit « 1 000 ».
 * shortcut: cast car le lib ES2022 du tsconfig ignore useGrouping "always" (ES2023), à retirer en passant à ES2023.
 */
export const GROUPAGE = {
  useGrouping: "always",
} as unknown as Intl.NumberFormatOptions

/** Places gagnées (positif) ou perdues (négatif) ; null sans rang précédent. */
export const evolutionPlaces = (ancienRang: number | null, rang: number) =>
  ancienRang === null ? null : ancienRang - rang

export type IssueReponse = "juste" | "fausse" | "sansReponse"

export const issueReponse = (
  correct: boolean,
  repondu: boolean,
): IssueReponse => {
  if (correct) {
    return "juste"
  }

  return repondu ? "fausse" : "sansReponse"
}
