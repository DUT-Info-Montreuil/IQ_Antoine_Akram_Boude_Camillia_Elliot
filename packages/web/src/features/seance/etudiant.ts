import { StatusCodes } from "http-status-codes"
import {
  caracteres,
  clePseudo,
  pseudoSeanceValidator,
} from "@razzia/common/validators/pseudo"
import { api, ApiError, unwrap } from "@razzia/web/lib/api"

/**
 * Parcours étudiant de la séance (CU 2.2, écrans S0, S1, S2) :
 * GET /api/acces/{code}, puis POST /api/seances/{id}/participants, puis
 * player:login avec le ticket de séance.
 */

export interface AccesSeance {
  idSeance: number
  titreCours: string
}

/** Ce que le navigateur garde pour reprendre la séance après un rechargement. */
export interface SeanceEtudiant extends AccesSeance {
  code: string
  pseudo: string
}

const CLE_STOCKAGE = "seance_etudiant"

export const lireSeanceEtudiant = (): SeanceEtudiant | null => {
  try {
    return JSON.parse(
      localStorage.getItem(CLE_STOCKAGE) ?? "null",
    ) as SeanceEtudiant | null
  } catch {
    return null
  }
}

export const enregistrerSeanceEtudiant = (seance: SeanceEtudiant) => {
  localStorage.setItem(CLE_STOCKAGE, JSON.stringify(seance))
}

export const oublierSeanceEtudiant = () => {
  localStorage.removeItem(CLE_STOCKAGE)
}

/** Chiffres saisis ou collés (« 482 913 », « 482-913 ») → « 482913 ». */
export const nettoyerCode = (saisie: string) =>
  saisie.replace(/\D/gu, "").slice(0, 6)

export const codeComplet = (code: string) => /^\d{6}$/u.test(code)

/** Même règle que le serveur : clé i18n de l'erreur, ou null si le pseudo est valide. */
export const erreurPseudo = (pseudo: string) => {
  const resultat = pseudoSeanceValidator.safeParse(pseudo)

  return resultat.success ? null : resultat.error.issues[0].message
}

/** Caractères tels qu'on les voit (un emoji composé compte pour un). */
export const longueurPseudo = (pseudo: string) => caracteres(pseudo).length

/** S0 : 404 si aucune séance en cours n'a ce code. */
export const consulterAcces = (code: string) =>
  unwrap(
    api.acces[":code"].$get({ param: { code } }),
    "errors:seance.codeInconnu",
  )

/** 409 : pseudo pris, avec un pseudo libre proposé par le serveur. */
export class ErreurInscription extends ApiError {
  readonly suggestion: string | null

  constructor(status: StatusCodes, cle: string, suggestion: string | null) {
    super(status, cle)
    this.suggestion = suggestion
  }
}

/** S1 : 201 inscrit, 200 déjà inscrit (pseudo d'origine), avec un ticket de 5 min. */
export const rejoindreSeance = async (idSeance: number, pseudo: string) => {
  const reponse = (await api.seances[":idSeance"].participants.$post({
    param: { idSeance: String(idSeance) },
    json: { pseudo },
  })) as unknown as Response

  const corps = (await reponse.json().catch(() => ({}))) as {
    error?: string
    suggestion?: string | null
    ticket?: string
    participation?: { pseudo: string }
  }

  if (!reponse.ok || !corps.ticket || !corps.participation) {
    throw new ErreurInscription(
      reponse.status,
      corps.error ?? "errors:seance.rejoindreImpossible",
      corps.suggestion ?? null,
    )
  }

  const status: StatusCodes = reponse.status

  return {
    ticket: corps.ticket,
    pseudo: corps.participation.pseudo,
    // 200 : cette session était déjà inscrite, le serveur garde son pseudo d'origine.
    dejaInscrit: status === StatusCodes.OK,
  }
}

/**
 * Reconnexion (SCRUM-26) : pseudo sous lequel cette session est déjà inscrite
 * à la séance, ou null (pas inscrite, ou réponse inattendue : on passe par S1).
 */
export const pseudoDejaInscrit = async (idSeance: number) => {
  try {
    const reponse = (await api.seances[":idSeance"].participants.moi.$get({
      param: { idSeance: String(idSeance) },
    })) as unknown as Response

    if (!reponse.ok) {
      return null
    }

    const corps = (await reponse.json()) as { pseudo?: string }

    return corps.pseudo ?? null
  } catch {
    return null
  }
}

/** Vrai si le serveur a gardé un autre pseudo que celui demandé (sans casse ni accents). */
export const pseudoConserve = (demande: string, retenu: string) =>
  clePseudo(demande) !== clePseudo(retenu)
