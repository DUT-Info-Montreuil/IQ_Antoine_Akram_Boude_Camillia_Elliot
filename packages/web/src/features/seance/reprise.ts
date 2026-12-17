import { StatusCodes } from "http-status-codes"
import { STATUS } from "@razzia/common/types/game/status"
import { ApiError } from "@razzia/web/lib/api"

/**
 * Reprise d'une séance après une coupure ou un rechargement (SCRUM-26,
 * variante du CU 2.2) : logique pure, testée dans test/reprise.test.ts.
 */

/** Resets du moteur qui disent seulement que la partie n'existe plus. */
export const CLES_PARTIE_FERMEE: ReadonlySet<string> = new Set([
  "errors:game.notFound",
  "errors:game.expired",
  "errors:game.managerDisconnected",
])

/**
 * Où aller après un game:reset. Une partie fermée alors que la séance est
 * gardée (rechargement entre deux quiz) renvoie sur S2, qui redemande un
 * ticket. Tout autre refus (séance terminée, ticket déjà utilisé…) renvoie à
 * l'accueil.
 */
export const issueReset = (
  cle: string,
  seance: object | null,
): "seance" | "accueil" =>
  seance && CLES_PARTIE_FERMEE.has(cle) ? "seance" : "accueil"

export type EtatConnexion = "connecte" | "reconnexion" | "horsLigne"

/** Coupure plus courte que ce délai : rien n'est signalé (pas de clignotement). */
export const DELAI_ALERTE_MS = 1500

interface ContexteConnexion {
  /** Socket connectée. */
  connecte: boolean
  /** Valeur de navigator.onLine. */
  enLigne: boolean
  /** Durée de la coupure de la socket, 0 si elle est connectée. */
  coupeDepuisMs: number
}

/**
 * État affiché à l'étudiant et au projecteur. Le navigateur hors ligne
 * l'emporte (socket.io peut mettre jusqu'à ~45 s à voir la coupure).
 */
export const etatConnexion = ({
  connecte,
  enLigne,
  coupeDepuisMs,
}: ContexteConnexion): EtatConnexion => {
  if (!enLigne) {
    return "horsLigne"
  }

  if (connecte || coupeDepuisMs < DELAI_ALERTE_MS) {
    return "connecte"
  }

  return "reconnexion"
}

interface ContexteDecompte {
  /** Dernière valeur reçue du serveur (game:cooldown ou statut), en secondes. */
  serveur: number
  /** Instant de réception de cette valeur (ms). */
  recuA: number
  /** Instant courant (ms). */
  maintenant: number
}

/**
 * Secondes à afficher entre deux game:cooldown : on décompte localement à
 * partir de la dernière valeur du serveur, qui l'emporte dès qu'elle arrive.
 */
export const secondesAffichees = ({
  serveur,
  recuA,
  maintenant,
}: ContexteDecompte) =>
  Math.max(0, serveur - Math.floor(Math.max(0, maintenant - recuA) / 1000))

/** Refus 4xx passagers : on peut redemander un ticket plus tard. */
const STATUTS_PASSAGERS: ReadonlySet<number> = new Set([
  StatusCodes.REQUEST_TIMEOUT,
  StatusCodes.TOO_MANY_REQUESTS,
])

/**
 * S2 : toute erreur 4xx du serveur (séance refusée, inconnue ou terminée,
 * session invalide, pseudo pris, requête invalide) fait quitter la séance,
 * sauf 408 et 429. Une erreur 5xx ou réseau se réessaie.
 */
export const erreurDefinitive = (erreur: unknown) =>
  erreur instanceof ApiError &&
  erreur.status >= StatusCodes.BAD_REQUEST &&
  erreur.status < StatusCodes.INTERNAL_SERVER_ERROR &&
  !STATUTS_PASSAGERS.has(erreur.status)

export const DELAI_ESSAI_MS = 3000

export const DELAI_ESSAI_MAX_MS = 12_000

/** Délai avant le nouvel essai après `echecs` échecs de suite : 3 s, 6 s, puis 12 s. */
export const delaiEssai = (echecs: number) =>
  Math.min(DELAI_ESSAI_MAX_MS, DELAI_ESSAI_MS * 2 ** Math.max(0, echecs - 1))

interface StatutPartie {
  name: string
  data: unknown
}

/** Écran « Réponse envoyée » : le moteur attend les autres réponses. */
export const estReponseEnvoyee = (statut: StatutPartie) =>
  statut.name === STATUS.WAIT &&
  (statut.data as { text?: string } | null)?.text === "game:waitingForAnswers"

interface ContexteRetour {
  /** Statut de l'étudiant dans la partie (null après un rechargement). */
  statut: StatutPartie | null
  /** Un player:reconnect ou player:login attend encore sa réponse. */
  repriseEnAttente: boolean
  /** La partie a été annoncée fermée. */
  partieFermee: boolean
}

/**
 * Retour sur S2 à player:seanceJoined reçu sur /party/X : seulement si
 * l'étudiant n'a pas d'état dans la partie, si ce message répond à sa reprise
 * (reconnect ou login : le serveur ne l'a pas trouvé dans la partie) ou si
 * elle a été annoncée fermée. Sinon quitter la route enverrait player:leave
 * sur une partie qui existe encore, et retirerait l'étudiant de la séance.
 */
export const retourSurSeance = ({
  statut,
  repriseEnAttente,
  partieFermee,
}: ContexteRetour) => statut === null || repriseEnAttente || partieFermee
