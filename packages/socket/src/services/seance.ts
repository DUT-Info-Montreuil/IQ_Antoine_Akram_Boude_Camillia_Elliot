import { and, asc, count, desc, eq, inArray } from "drizzle-orm"
import type { QuizzValidated } from "@razzia/common/validators/quizz"
import type {
  RepartitionReponses,
  ScoreEnBase,
} from "@razzia/socket/services/game/round-manager"
import {
  EVENTS,
  MEDIA_TYPES,
  QUESTION_TYPES,
  QUIZZ_MODES,
  SCORING_MODES,
  SESSION_ROLES,
} from "@razzia/common/constants"
import {
  DELAI_LECTURE_MAX,
  DELAI_LECTURE_MIN,
  DUREE_MAX,
  DUREE_MIN,
} from "@razzia/common/validators/quiz"
import { getDb } from "@razzia/socket/db"
import {
  lancement,
  participation,
  proposition,
  question,
  reponse,
  seance,
  versionPdf,
} from "@razzia/socket/db/schema"
import { verifierAcces } from "@razzia/socket/services/cours"
import {
  conflict,
  forbidden,
  notFound,
  serverError,
  unprocessable,
} from "@razzia/socket/services/errors"
import Game from "@razzia/socket/services/game"
import { getIo } from "@razzia/socket/services/io"
import { obtenirQuiz } from "@razzia/socket/services/quiz"
import Registry from "@razzia/socket/services/registry"
import {
  type QuestionNotee,
  tempsReponseMs,
} from "@razzia/socket/services/score"
import { attendreAuPlus } from "@razzia/socket/utils/attente"
import { createInviteCode } from "@razzia/socket/utils/game"
import { SECOND_MS } from "@razzia/socket/utils/sleep"

/**
 * SeanceService et Moteur.ouvrirQuiz (dossier de conception, Tableau 40),
 * périmètre de SCRUM-64 : ouvrir une séance, y ouvrir un quiz, la terminer.
 */

export interface SeanceEnCours {
  idSeance: number
  idCours: number
  idAnimateur: number
  /** Client de la session Razzia qui pilote la séance (son socket). */
  clientAnimateur: string
  codeAcces: string
  gameId: string | null
  /**
   * Participants connectés à la séance (clientId → pseudo), inscrits d'office
   * à chaque quiz ouvert. Leur participation est en base depuis le CU 2.2.
   */
  participants: Map<string, string>
  /** SCRUM-28 : QCM du quiz ouvert, dans l'ordre du moteur, avec leur barème. */
  questions: Array<QuestionNotee & { idQuestion: number }>
  /** Question en cours de réponse (lancement OUVERTE en base). */
  lancement: {
    idLancement: number
    indice: number
    dateCloturePrevue: Date
  } | null
  /** ClientId Razzia → participation en base (CU 2.2, ou première réponse). */
  participations: Map<string, number>
  /**
   * SCRUM-31 : réponses reçues avant la clôture et pas encore écrites en base.
   * La clôture les attend, pour qu'elles comptent dans le résultat de la question.
   */
  reponsesEnCours: Set<Promise<void>>
  /** SCRUM-31 : lancement dont la clôture attend encore ces réponses. */
  lancementEnCloture: number | null
  /** SCRUM-33 : dernière question close, dont on montre les statistiques. */
  dernierLancementClos: { idLancement: number; indice: number } | null
  /** SCRUM-36 : lancements du quiz en cours, dans l'ordre (scores en base). */
  lancementsPartie: Array<{ idLancement: number; indice: number }>
  /**
   * CU 2.2 : étudiants partis d'un quiz ou exclus (clientId). Ils ne sont plus
   * inscrits d'office aux quiz suivants, jusqu'à leur retour avec le code.
   */
  partis: Set<string>
  /** CU 2.2 : les inscriptions passent une par une (unicité du pseudo). */
  verrou: Promise<unknown>
}

/** Registre des séances ouvertes (Tableau 6). Perdu au redémarrage : reconstruction hors SCRUM-64. */
const seancesOuvertes = new Map<number, SeanceEnCours>()

const TENTATIVES_CODE = 20

/**
 * SCRUM-31 : attente maximale des réponses en cours d'écriture à la clôture.
 * Au-delà, la question se ferme quand même : une base lente ne bloque pas la séance.
 */
export const ATTENTE_REPONSES_MAX_MS = 5000

const codeLibre = async () => {
  const pris = new Set(
    (
      await getDb()
        .select({ code: seance.codeAcces })
        .from(seance)
        .where(eq(seance.statut, "OUVERTE"))
    ).map((ligne) => ligne.code),
  )

  for (let essai = 0; essai < TENTATIVES_CODE; essai += 1) {
    const code = createInviteCode()

    if (!pris.has(code) && !Registry.getInstance().getGameByInviteCode(code)) {
      return code
    }
  }

  throw serverError("errors:seance.codeIndisponible")
}

/** SeanceService.ouvrir : séance sur la version courante du cours, avec un code à 6 chiffres libre. */
export const ouvrirSeance = async (
  idCours: number,
  idUtilisateur: number,
  clientAnimateur: string,
) => {
  await verifierAcces(idCours, idUtilisateur, "LECTURE")

  const db = getDb()
  const versions = await db
    .select({ idVersion: versionPdf.idVersion })
    .from(versionPdf)
    .where(eq(versionPdf.idCours, idCours))
    .orderBy(desc(versionPdf.numero))
    .limit(1)
  const version = versions.at(0)

  if (!version) {
    throw conflict("errors:seance.coursSansVersion")
  }

  const codeAcces = await codeLibre()
  const [creee] = await db
    .insert(seance)
    .values({
      idVersion: version.idVersion,
      idAnimateur: idUtilisateur,
      codeAcces,
    })
    .returning({ idSeance: seance.idSeance })

  seancesOuvertes.set(creee.idSeance, {
    idSeance: creee.idSeance,
    idCours,
    idAnimateur: idUtilisateur,
    clientAnimateur,
    codeAcces,
    gameId: null,
    participants: new Map(),
    questions: [],
    lancement: null,
    participations: new Map(),
    reponsesEnCours: new Set(),
    lancementEnCloture: null,
    dernierLancementClos: null,
    lancementsPartie: [],
    partis: new Set(),
    verrou: Promise.resolve(),
  })

  return {
    idSeance: creee.idSeance,
    codeAcces,
    // Accueil Razzia avec le code prérempli (le dossier prévoit /s/{code}, écran S0 à venir).
    urlAcces: `/?pin=${codeAcces}`,
  }
}

/** Séance ouverte et vivante dans ce serveur (undefined si terminée, inconnue ou perdue au redémarrage). */
export const seanceOuverte = (idSeance: number) => seancesOuvertes.get(idSeance)

/** Salle Socket.IO des étudiants d'une séance, quiz ouvert ou non (CU 2.2). */
export const salleSeance = (idSeance: number) => `seance:${idSeance}`

/**
 * CU 2.2 : exécute `action` après les inscriptions déjà en cours dans la
 * séance. Un seul serveur Node.js sert la séance (dossier, § charge).
 */
export const sousVerrou = <T>(
  enCours: SeanceEnCours,
  action: () => Promise<T>,
): Promise<T> => {
  const resultat = enCours.verrou.then(action)

  enCours.verrou = resultat.catch(() => undefined)

  return resultat
}

const lireSeance = async (idSeance: number) => {
  const lignes = await getDb()
    .select()
    .from(seance)
    .where(eq(seance.idSeance, idSeance))
  const ligne = lignes.at(0)

  if (!ligne) {
    throw notFound("errors:seance.introuvable")
  }

  return ligne
}

/** Retire la partie du moteur ; `reset` renvoie ses étudiants à l'accueil. */
const fermerPartie = (gameId: string | null, reset: boolean) => {
  if (!gameId) {
    return
  }

  if (reset) {
    getIo().to(gameId).emit(EVENTS.GAME.RESET, "errors:seance.terminee")
  }

  Registry.getInstance().removeGame(gameId)
}

const compterParticipations = async (idSeance: number) => {
  const [ligne] = await getDb()
    .select({ nb: count() })
    .from(participation)
    .where(eq(participation.idSeance, idSeance))

  return ligne.nb
}

/** SeanceService.terminer : statut TERMINEE, code libéré, étudiants renvoyés à l'accueil. */
export const terminerSeance = async (
  idSeance: number,
  idUtilisateur: number,
) => {
  const ligne = await lireSeance(idSeance)

  if (ligne.idAnimateur !== idUtilisateur) {
    throw forbidden("errors:seance.nonAutorise")
  }

  if (ligne.statut === "TERMINEE") {
    throw conflict("errors:seance.terminee")
  }

  const dateFin = new Date()
  const enCours = seancesOuvertes.get(idSeance)

  await getDb()
    .update(seance)
    .set({ statut: "TERMINEE", dateFin })
    .where(and(eq(seance.idSeance, idSeance), eq(seance.statut, "OUVERTE")))

  // Une seule émission vers la salle de la séance (étudiants en attente du
  // prochain quiz) et celle du quiz : Socket.IO ne prévient chacun qu'une fois.
  const salles = [
    salleSeance(idSeance),
    ...(enCours?.gameId ? [enCours.gameId] : []),
  ]

  getIo().to(salles).emit(EVENTS.GAME.RESET, "errors:seance.terminee")
  fermerPartie(enCours?.gameId ?? null, false)
  seancesOuvertes.delete(idSeance)
  // Une question interrompue par la fin de séance ne doit pas rester ouverte en base.
  await getDb()
    .update(lancement)
    .set({ statut: "CLOSE", dateCloture: dateFin })
    .where(
      and(eq(lancement.idSeance, idSeance), eq(lancement.statut, "OUVERTE")),
    )

  return {
    idSeance,
    statut: "TERMINEE" as const,
    dateDebut: ligne.dateDebut.toISOString(),
    dateFin: dateFin.toISOString(),
    nbParticipants: await compterParticipations(idSeance),
  }
}

const MODES_SCORE = {
  STRICT: SCORING_MODES.STRICT,
  EQUILIBRE: SCORING_MODES.BALANCED,
  INDULGENT: SCORING_MODES.LENIENT,
} as const

const TYPES_MEDIA = {
  IMAGE: MEDIA_TYPES.IMAGE,
  VIDEO: MEDIA_TYPES.VIDEO,
  AUDIO: MEDIA_TYPES.AUDIO,
} as const

/** Entier dans [min, max] ; `defaut` si la valeur n'est pas un nombre. */
const borner = (
  valeur: unknown,
  { min, max, defaut }: { min: number; max: number; defaut: number },
) => {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) {
    return defaut
  }

  return Math.min(max, Math.max(min, Math.round(valeur)))
}

/**
 * SCRUM-27 : durée de réponse de 5 à 300 s, comme la contrainte de la table
 * `question`. Bornée ici aussi : le minuteur et la clôture prévue en dépendent.
 */
const dureeSecondes = (valeur: unknown) =>
  borner(valeur, { min: DUREE_MIN, max: DUREE_MAX, defaut: DUREE_MAX })

/**
 * SCRUM-27 : délai de lecture de 3 à 15 s. Les options sont un jsonb sans
 * contrainte en base : un délai absent ou faux ne doit pas ouvrir les réponses
 * sans laisser lire l'énoncé.
 */
const delaiLecture = (valeur: unknown) =>
  borner(valeur, {
    min: DELAI_LECTURE_MIN,
    max: DELAI_LECTURE_MAX,
    defaut: DELAI_LECTURE_MIN,
  })

/**
 * Quiz IQ → format QCM du moteur Razzia (repris de features/seance/moteur.ts du front).
 * Seuls les QCM sont joués : RELIER et LIBRE attendent le lot 2.
 */
export const versMoteur = (
  quiz: Awaited<ReturnType<typeof obtenirQuiz>>,
): QuizzValidated => ({
  gameMode: QUIZZ_MODES.QUIZ,
  subject: quiz.titre,
  questions: quiz.questions
    .filter((q) => q.type === "QCM")
    .map(({ enonce, propositions, pointsMax, options, ...q }) => ({
      type: QUESTION_TYPES.MULTI,
      question: enonce,
      answers: propositions.map((p) => p.libelle),
      solutions: propositions.flatMap((p, index) =>
        p.estCorrecte ? [index] : [],
      ),
      answerPoints: propositions.map((p) => p.points),
      maxPoints: pointsMax,
      penalty: options.penalite,
      options: { scoringMode: MODES_SCORE[options.modeScore] },
      cooldown: delaiLecture(options.delaiLecture),
      time: dureeSecondes(q.dureeSecondes),
      ...(options.categorie.trim() && { category: options.categorie.trim() }),
      ...(options.note.trim() && { note: options.note.trim() }),
      ...(options.media && {
        media: {
          type: TYPES_MEDIA[options.media.type],
          url: options.media.url,
        },
      }),
    })),
})

/** Barème des QCM du quiz, dans l'ordre où versMoteur les donne au moteur. */
export const chargerBareme = async (idQuiz: number) => {
  const db = getDb()
  const questions = await db
    .select({
      idQuestion: question.idQuestion,
      pointsMax: question.pointsMax,
      dureeSecondes: question.dureeSecondes,
      options: question.options,
    })
    .from(question)
    .where(and(eq(question.idQuiz, idQuiz), eq(question.type, "QCM")))
    .orderBy(asc(question.ordre))
  const propositions =
    questions.length === 0
      ? []
      : await db
          .select({
            idQuestion: proposition.idQuestion,
            idProposition: proposition.idProposition,
            points: proposition.points,
            estCorrecte: proposition.estCorrecte,
          })
          .from(proposition)
          .where(
            inArray(
              proposition.idQuestion,
              questions.map((q) => q.idQuestion),
            ),
          )
          .orderBy(asc(proposition.ordre))

  return questions.map((q) => ({
    idQuestion: q.idQuestion,
    pointsMax: q.pointsMax,
    dureeMs: dureeSecondes(q.dureeSecondes) * SECOND_MS,
    modeScore: q.options.modeScore,
    // SCRUM-32 : retirée au classement pour une mauvaise réponse (ScoreService la borne).
    penalite: q.options.penalite,
    propositions: propositions
      .filter((p) => p.idQuestion === q.idQuestion)
      .map(({ idProposition, points, estCorrecte }) => ({
        idProposition,
        points,
        estCorrecte,
      })),
  }))
}

/** SCRUM-31 : attend les réponses en cours d'écriture, puis passe le lancement en CLOSE. */
const cloturerLancement = async (enCours: SeanceEnCours) => {
  const ouvert = enCours.lancement
  const dateCloture = new Date()

  enCours.lancement = null
  enCours.lancementEnCloture = ouvert?.idLancement ?? null

  const toutesEcrites = await attendreAuPlus(
    enCours.reponsesEnCours,
    ATTENTE_REPONSES_MAX_MS,
  )

  enCours.lancementEnCloture = null

  if (!toutesEcrites) {
    console.warn(
      `Clôture de la séance ${enCours.idSeance} : ${enCours.reponsesEnCours.size} réponse(s) encore en écriture, refusées.`,
    )
  }

  enCours.dernierLancementClos = ouvert
    ? { idLancement: ouvert.idLancement, indice: ouvert.indice }
    : null

  if (ouvert) {
    await getDb()
      .update(lancement)
      .set({ statut: "CLOSE", dateCloture })
      .where(
        and(
          eq(lancement.idLancement, ouvert.idLancement),
          eq(lancement.statut, "OUVERTE"),
        ),
      )
  }
}

/**
 * Lancement en base à l'ouverture et à la clôture de chaque question (CU 2.1, étapes 4 et 6).
 * La clôture (échéance, enseignant, tous ont répondu) refuse aussitôt les nouvelles
 * réponses, attend celles déjà acceptées, puis passe le lancement en CLOSE (SCRUM-31).
 */
const crochetsLancement = (enCours: SeanceEnCours, gameId: string) => {
  /** La partie est toujours le quiz en cours d'une séance encore ouverte. */
  const partieCourante = () =>
    seancesOuvertes.get(enCours.idSeance) === enCours &&
    enCours.gameId === gameId

  return {
    /**
     * SCRUM-27 : `echeance` est la fin du minuteur du moteur, enregistrée telle
     * quelle comme clôture prévue (même instant pour le minuteur et la base).
     * Une erreur remonte au moteur, qui n'ouvre pas la question.
     */
    ouverture: async (indice: number, echeance?: Date) => {
      const q = enCours.questions.at(indice)

      if (!q) {
        throw serverError("errors:seance.lancementImpossible")
      }

      const dateCloturePrevue = echeance ?? new Date(Date.now() + q.dureeMs)
      const [cree] = await getDb()
        .insert(lancement)
        .values({
          idSeance: enCours.idSeance,
          idQuestion: q.idQuestion,
          dateCloturePrevue,
        })
        .returning({ idLancement: lancement.idLancement })

      // Séance terminée ou quiz remplacé pendant l'écriture : la fin de séance
      // a déjà clos les lancements ouverts, celui-ci arrive après.
      if (!partieCourante()) {
        await getDb()
          .update(lancement)
          .set({ statut: "CLOSE", dateCloture: new Date() })
          .where(eq(lancement.idLancement, cree.idLancement))

        return
      }

      enCours.lancement = {
        idLancement: cree.idLancement,
        indice,
        dateCloturePrevue,
      }
      enCours.lancementsPartie.push({ idLancement: cree.idLancement, indice })
    },
    cloture: async () => {
      // Partie d'un quiz remplacé ou d'une séance terminée : l'état de la
      // séance appartient à la partie suivante, la base est déjà à jour.
      if (!partieCourante()) {
        return
      }

      await cloturerLancement(enCours)
    },
    statistiques: (indice: number) => {
      const q = enCours.questions.at(indice)
      const clos = enCours.dernierLancementClos

      // Le moteur retombe alors sur les réponses qu'il a reçues.
      if (!partieCourante() || !q || clos?.indice !== indice) {
        return Promise.reject(
          new Error(`Statistiques de la question ${indice} indisponibles`),
        )
      }

      return repartitionEnBase(clos.idLancement, q)
    },
    /** SCRUM-36 : points et temps de chaque participant, relus en base. */
    scores: (indice: number) => {
      const clos = enCours.dernierLancementClos

      if (!partieCourante() || clos?.indice !== indice) {
        return Promise.reject(
          new Error(`Scores de la question ${indice} indisponibles`),
        )
      }

      return scoresEnBase(enCours)
    },
  }
}

/**
 * SCRUM-36 : pour chaque participant (clientId), les points de classement de
 * la dernière question close, le total et le temps cumulé du quiz, recalculés
 * depuis la table reponse. Mêmes règles que le moteur (SCRUM-32) : total jamais
 * sous 0 au fil des questions, une question sans réponse compte toute sa durée.
 */
const scoresEnBase = async (
  enCours: SeanceEnCours,
): Promise<Map<string, ScoreEnBase>> => {
  const lancements = enCours.lancementsPartie.flatMap(
    ({ idLancement, indice }) => {
      const q = enCours.questions.at(indice)

      return q ? [{ idLancement, q }] : []
    },
  )
  const lignes =
    lancements.length === 0
      ? []
      : await getDb()
          .select({
            idLancement: reponse.idLancement,
            idParticipation: reponse.idParticipation,
            pointsClassement: reponse.pointsClassement,
            tempsRestantMs: reponse.tempsRestantMs,
          })
          .from(reponse)
          .where(
            inArray(
              reponse.idLancement,
              lancements.map((l) => l.idLancement),
            ),
          )
  const parCle = new Map(
    lignes.map((l) => [`${l.idParticipation}:${l.idLancement}`, l]),
  )
  const scores = new Map<string, ScoreEnBase>()

  for (const [clientId, idParticipation] of enCours.participations) {
    const score = { pointsQuestion: 0, total: 0, tempsCumuleMs: 0 }

    for (const { idLancement, q } of lancements) {
      const ligne = parCle.get(`${idParticipation}:${idLancement}`)
      const points = Math.round(ligne?.pointsClassement ?? 0)

      score.pointsQuestion = points
      score.total = Math.max(0, score.total + points)
      score.tempsCumuleMs += ligne
        ? tempsReponseMs(q, ligne.tempsRestantMs)
        : q.dureeMs
    }

    scores.set(clientId, score)
  }

  return scores
}

/**
 * SCRUM-33 : réponses d'un lancement comptées par proposition (contenu = ids
 * des propositions cochées). Un id inconnu ou en double n'est pas compté.
 */
const repartitionEnBase = async (
  idLancement: number,
  q: QuestionNotee,
): Promise<RepartitionReponses> => {
  const lignes = await getDb()
    .select({ contenu: reponse.contenu })
    .from(reponse)
    .where(eq(reponse.idLancement, idLancement))
  const parProposition = q.propositions.map(() => 0)

  for (const { contenu } of lignes) {
    const cochees = new Set(Array.isArray(contenu) ? contenu : [])

    q.propositions.forEach((p, i) => {
      if (cochees.has(p.idProposition)) {
        parProposition[i] += 1
      }
    })
  }

  return { parProposition, total: lignes.length }
}

/**
 * SCRUM-37 : manager:endQuiz (ou départ de l'enseignant d'une partie de
 * séance). La partie est fermée proprement : question en cours close en base
 * (réponses en cours d'écriture attendues), joueurs gardés comme participants
 * de la séance, étudiants prévenus sans être renvoyés à l'accueil.
 */
export const terminerQuiz = async (
  { gameId }: { gameId: string },
  { clientId, role }: { clientId: string; role: string },
) => {
  if (role !== SESSION_ROLES.MANAGER) {
    throw forbidden("errors:seance.nonAutorise")
  }

  const enCours = seanceDeLaPartie(gameId)

  // Partie inconnue, déjà terminée, ou partie Razzia hors séance.
  if (!enCours) {
    throw notFound("errors:seance.introuvable")
  }

  if (enCours.clientAnimateur !== clientId) {
    throw forbidden("errors:seance.nonAutorise")
  }

  const partie = Registry.getInstance().getGameById(gameId)

  for (const joueur of partie?.players ?? []) {
    if (!enCours.partis.has(joueur.clientId)) {
      enCours.participants.set(joueur.clientId, joueur.username)
    }
  }

  // D'abord détacher la partie : ses crochets ne touchent plus la séance.
  enCours.gameId = null
  fermerPartie(gameId, false)
  await cloturerLancement(enCours)
  enCours.lancementsPartie = []
  enCours.questions = []

  getIo().to(gameId).emit(EVENTS.GAME.QUIZ_ENDED, {
    idSeance: enCours.idSeance,
  })

  return { idSeance: enCours.idSeance, gameId }
}

/** Séance dont `gameId` est la partie en cours (undefined pour une partie Razzia classique). */
export const seanceDeLaPartie = (gameId: string) =>
  [...seancesOuvertes.values()].find((enCours) => enCours.gameId === gameId)

/** Contrôles de la figure 12, dans l'ordre ; renvoie la séance en cours. */
const controlerOuverture = async (
  idSeance: number,
  clientId: string,
  role: string,
) => {
  const enCours = seancesOuvertes.get(idSeance)

  if (!enCours) {
    const lignes = await getDb()
      .select({ statut: seance.statut })
      .from(seance)
      .where(eq(seance.idSeance, idSeance))

    // Inconnue, terminée, ou ouverte avant un redémarrage du serveur.
    throw notFound(
      lignes.at(0)?.statut === "TERMINEE"
        ? "errors:seance.terminee"
        : "errors:seance.introuvable",
    )
  }

  if (role !== SESSION_ROLES.MANAGER || enCours.clientAnimateur !== clientId) {
    throw forbidden("errors:seance.nonAutorise")
  }

  const partie = enCours.gameId
    ? Registry.getInstance().getGameById(enCours.gameId)
    : undefined

  if (partie?.questionOuverte) {
    throw conflict("errors:seance.questionOuverte")
  }

  return { enCours, partie }
}

/**
 * Moteur.ouvrirQuiz (manager:openQuiz) : crée la partie du quiz avec le code de
 * la séance et y inscrit d'office les participants de la séance.
 */
export const ouvrirQuiz = async (
  { idSeance, idQuiz }: { idSeance: number; idQuiz: number },
  { clientId, role }: { clientId: string; role: string },
) => {
  const { enCours, partie } = await controlerOuverture(idSeance, clientId, role)
  const quiz = await obtenirQuiz(idQuiz, enCours.idAnimateur)

  if (quiz.idCours !== enCours.idCours) {
    throw notFound("errors:quiz.introuvable")
  }

  const quizz = versMoteur(quiz)

  if (quizz.questions.length === 0) {
    throw unprocessable("errors:quiz.aucuneQuestionJouable")
  }

  // Les joueurs du quiz précédent deviennent participants de la séance,
  // sauf ceux qui l'ont quitté ou en ont été exclus (CU 2.2).
  for (const joueur of partie?.players ?? []) {
    if (!enCours.partis.has(joueur.clientId)) {
      enCours.participants.set(joueur.clientId, joueur.username)
    }
  }

  // Un seul quiz ouvert par séance : le code passe à la nouvelle partie.
  fermerPartie(enCours.gameId, false)

  const registry = Registry.getInstance()
  const io = getIo()
  const nouvelle = new Game(io, clientId, quizz, enCours.codeAcces)

  // SCRUM-27 : chaque question est lancée par l'enseignant, jamais enchaînée seule.
  nouvelle.imposerAvanceManuelle()
  nouvelle.updateSettings({
    generatedUsernames: quiz.optionsPartie.pseudosGeneres,
    answersOnly: quiz.optionsPartie.reponsesSeulement,
  })
  enCours.questions = await chargerBareme(idQuiz)
  enCours.lancement = null
  enCours.dernierLancementClos = null
  enCours.lancementsPartie = []
  nouvelle.setCrochets(crochetsLancement(enCours, nouvelle.gameId))
  nouvelle.definirAffichage(quiz.modeAffichage)
  nouvelle.definirClassementFinal(quiz.afficherLeaderboard)
  registry.addGame(nouvelle)
  registry.markGameAsEmpty(nouvelle)
  enCours.gameId = nouvelle.gameId

  for (const socket of io.sockets.sockets.values()) {
    const pseudo = enCours.participants.get(socket.data.clientId)

    if (pseudo !== undefined && socket.data.role === SESSION_ROLES.PLAYER) {
      // CU 2.2 : le pseudo de la séance, même si le quiz génère des pseudos.
      nouvelle.inscrireParticipant(socket, pseudo)
    }
  }

  return {
    idSeance,
    idQuiz,
    gameId: nouvelle.gameId,
    inviteCode: nouvelle.inviteCode,
    questionsIgnorees: quiz.questions.length - quizz.questions.length,
  }
}

/** Pour les tests : vide le registre des séances. */
export const viderSeancesOuvertes = () => {
  seancesOuvertes.clear()
}
