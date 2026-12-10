import { and, asc, desc, eq, inArray } from "drizzle-orm"
import type {
  Classement,
  LigneClassement,
} from "@razzia/common/validators/classement"
import { getDb } from "@razzia/socket/db"
import {
  lancement,
  participation,
  reponse,
  seance,
  versionPdf,
} from "@razzia/socket/db/schema"
import { notFound } from "@razzia/socket/services/errors"
import { obtenirQuiz } from "@razzia/socket/services/quiz"
import {
  type QuestionNotee,
  tempsReponseMs,
} from "@razzia/socket/services/score"
import { chargerBareme } from "@razzia/socket/services/seance"

/**
 * ClassementService.classementQuiz (dossier de conception, Tableau 48), CU 3.1
 * et SCRUM-39 : classement d'un quiz dans une séance, recalculé depuis la table
 * reponse. Ce sont les points de classement que le moteur affiche et enregistre
 * (SCRUM-32, SCRUM-36), avec les mêmes règles :
 * - total des points de classement, jamais sous 0 au fil des questions ;
 * - ex æquo départagés au temps de réponse cumulé (une question sans réponse
 *   compte toute sa durée) ;
 * - égalité parfaite : même rang (1, 2, 2, 4).
 */

interface LancementJoue {
  idLancement: number
  idQuestion: number
}

export interface ReponseJouee {
  idLancement: number
  idParticipation: number
  pointsClassement: number | null
  tempsRestantMs: number
}

export interface ParticipantClasse {
  idParticipation: number
  pseudo: string
}

export interface DonneesClassement {
  participants: ParticipantClasse[]
  /** Lancements de la partie, dans l'ordre, avec le barème de leur question. */
  lancements: Array<{ idLancement: number; question: QuestionNotee }>
  reponses: ReponseJouee[]
}

/**
 * Un quiz peut être rouvert dans la même séance : le moteur repart alors de
 * la première question. On ne garde que la dernière partie : une nouvelle
 * commence dès qu'une question déjà lancée revient.
 */
export const dernierePartie = <T extends LancementJoue>(
  lancements: T[],
): T[] => {
  let partie: T[] = []
  const vues = new Set<number>()

  for (const l of lancements) {
    if (vues.has(l.idQuestion)) {
      partie = []
      vues.clear()
    }

    partie.push(l)
    vues.add(l.idQuestion)
  }

  return partie
}

interface Score {
  participant: ParticipantClasse
  points: number
  tempsCumuleMs: number
}

const comparer = (a: Score, b: Score) =>
  b.points - a.points || a.tempsCumuleMs - b.tempsCumuleMs

const scores = (donnees: DonneesClassement): Score[] => {
  const parCle = new Map(
    donnees.reponses.map((r) => [`${r.idParticipation}:${r.idLancement}`, r]),
  )

  return donnees.participants.map((participant) => {
    let points = 0
    let tempsCumuleMs = 0

    for (const { idLancement, question } of donnees.lancements) {
      const ligne = parCle.get(`${participant.idParticipation}:${idLancement}`)

      points = Math.max(0, points + Math.round(ligne?.pointsClassement ?? 0))
      tempsCumuleMs += ligne
        ? tempsReponseMs(question, ligne.tempsRestantMs)
        : question.dureeMs
    }

    return { participant, points, tempsCumuleMs }
  })
}

/** Scores triés, puis rang de chacun (égalité parfaite : même rang). */
const classerScores = (liste: Score[]) => {
  // Tri stable : à égalité parfaite, l'ordre d'arrivée dans la séance.
  const tries = liste.toSorted(comparer)
  const rangs: number[] = []

  tries.forEach((score, index) => {
    const egalite = index > 0 && comparer(tries[index - 1], score) === 0

    rangs.push(egalite ? rangs[index - 1] : index + 1)
  })

  return tries.map((score, index) => ({ score, rang: rangs[index] }))
}

/**
 * Classement complet (fonction pure). `rangPrecedent` est le rang avant la
 * dernière question de la partie, comme l'animation du classement de Razzia ;
 * null tant qu'une seule question a été jouée.
 */
export const classer = (donnees: DonneesClassement): LigneClassement[] => {
  const precedents =
    donnees.lancements.length < 2
      ? null
      : new Map(
          classerScores(
            scores({
              ...donnees,
              lancements: donnees.lancements.slice(0, -1),
            }),
          ).map(({ score, rang }) => [score.participant.idParticipation, rang]),
        )

  return classerScores(scores(donnees)).map(({ score, rang }) => ({
    rang,
    rangPrecedent: precedents?.get(score.participant.idParticipation) ?? null,
    pseudo: score.participant.pseudo,
    points: score.points,
  }))
}

/** 404 si la séance n'existe pas ou présente un autre cours que celui du quiz. */
const verifierSeance = async (idSeance: number, idCours: number) => {
  const lignes = await getDb()
    .select({ idCours: versionPdf.idCours })
    .from(seance)
    .innerJoin(versionPdf, eq(versionPdf.idVersion, seance.idVersion))
    .where(eq(seance.idSeance, idSeance))

  if (lignes.at(0)?.idCours !== idCours) {
    throw notFound("errors:seance.introuvable")
  }
}

/** Lancements du quiz, du plus ancien au plus récent (une séance ou toutes). */
const lireLancements = (idsQuestions: number[], idSeance?: number) =>
  getDb()
    .select({
      idLancement: lancement.idLancement,
      idQuestion: lancement.idQuestion,
      idSeance: lancement.idSeance,
    })
    .from(lancement)
    .where(
      and(
        inArray(lancement.idQuestion, idsQuestions),
        idSeance === undefined ? undefined : eq(lancement.idSeance, idSeance),
      ),
    )
    .orderBy(asc(lancement.dateOuverture), asc(lancement.idLancement))

/** Séance du dernier lancement du quiz, ou null s'il n'a jamais été joué. */
const derniereSeance = async (idsQuestions: number[]) => {
  const lignes = await getDb()
    .select({ idSeance: lancement.idSeance })
    .from(lancement)
    .where(inArray(lancement.idQuestion, idsQuestions))
    .orderBy(desc(lancement.dateOuverture), desc(lancement.idLancement))
    .limit(1)

  return lignes.at(0)?.idSeance ?? null
}

const lireReponses = async (idsLancements: number[]) => {
  if (idsLancements.length === 0) {
    return { reponses: [], participants: [] }
  }

  const reponses = await getDb()
    .select({
      idLancement: reponse.idLancement,
      idParticipation: reponse.idParticipation,
      pointsClassement: reponse.pointsClassement,
      tempsRestantMs: reponse.tempsRestantMs,
    })
    .from(reponse)
    .where(inArray(reponse.idLancement, idsLancements))
  const ids = [...new Set(reponses.map((r) => r.idParticipation))]
  const participants =
    ids.length === 0
      ? []
      : await getDb()
          .select({
            idParticipation: participation.idParticipation,
            pseudo: participation.pseudo,
          })
          .from(participation)
          .where(inArray(participation.idParticipation, ids))
          .orderBy(asc(participation.idParticipation))

  return { reponses, participants }
}

export interface DemandeClassement {
  idQuiz: number
  idDemandeur: number
  /** Séance à classer ; par défaut, la dernière où le quiz a été joué. */
  idSeance?: number
  /** Nombre de lignes au plus ; par défaut, tout le classement. */
  limite?: number
}

/**
 * Classement d'un quiz dans une séance. Sont classés les participants qui ont
 * répondu à au moins une question de la partie : un étudiant connecté sans
 * jamais répondre n'a aucune trace en base.
 */
export const classementQuiz = async ({
  idQuiz,
  idDemandeur,
  idSeance,
  limite,
}: DemandeClassement): Promise<Classement> => {
  // 404 quiz inconnu, 403 sans droit de lecture sur son cours.
  const { idCours } = await obtenirQuiz(idQuiz, idDemandeur)

  if (idSeance !== undefined) {
    await verifierSeance(idSeance, idCours)
  }

  const questions = await chargerBareme(idQuiz)
  const idsQuestions = questions.map((q) => q.idQuestion)
  const seanceRetenue =
    idSeance ??
    (idsQuestions.length === 0 ? null : await derniereSeance(idsQuestions))

  if (seanceRetenue === null || idsQuestions.length === 0) {
    return { idQuiz, idSeance: seanceRetenue, lignes: [], nbParticipants: 0 }
  }

  const partie = dernierePartie(
    await lireLancements(idsQuestions, seanceRetenue),
  )
  const { reponses, participants } = await lireReponses(
    partie.map((l) => l.idLancement),
  )
  const parQuestion = new Map(questions.map((q) => [q.idQuestion, q]))
  const lignes = classer({
    participants,
    reponses,
    lancements: partie.flatMap((l) => {
      const question = parQuestion.get(l.idQuestion)

      return question ? [{ idLancement: l.idLancement, question }] : []
    }),
  })

  return {
    idQuiz,
    idSeance: seanceRetenue,
    lignes: limite === undefined ? lignes : lignes.slice(0, limite),
    nbParticipants: lignes.length,
  }
}
