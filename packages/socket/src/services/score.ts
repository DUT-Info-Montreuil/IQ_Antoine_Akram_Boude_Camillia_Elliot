import type { OptionsQuestion } from "@razzia/common/validators/quiz"

/**
 * ScoreService (dossier de conception, Tableau 41 et fiche du CU 2.3), pour les QCM.
 * Fonctions pures : le moteur et ReponseService les appellent.
 *
 * Deux valeurs bien séparées (SCRUM-32) :
 * - la **note** (`pointsReponse`, `points_reponse` en base) : barème seul, entre
 *   0 et `pointsMax`, sans rapidité ni pénalité. C'est elle qui est exportée ;
 * - les **points de classement** (`pointsClassement`, `points_classement`) :
 *   la note majorée par la rapidité, ou la pénalité pour une mauvaise réponse.
 *   Ce sont exactement les points affichés à l'étudiant.
 */

export interface PropositionNotee {
  idProposition: number
  points: number
  estCorrecte: boolean
}

export interface QuestionNotee {
  pointsMax: number
  dureeMs: number
  /** Choisi par l'enseignant dans E4 pour les QCM à plusieurs bonnes réponses. */
  modeScore: OptionsQuestion["modeScore"]
  /** Points retirés au classement pour une mauvaise réponse (E4, 0 par défaut). */
  penalite?: number
  /** Dans l'ordre affiché aux étudiants : l'indice reçu du front y renvoie. */
  propositions: PropositionNotee[]
}

/** Nombre fini, sinon `defaut` (valeur lue en base ou calculée hors des clous). */
const fini = (valeur: number, defaut: number) =>
  Number.isFinite(valeur) ? valeur : defaut

const borner = (valeur: number, min: number, max: number) =>
  Math.min(Math.max(valeur, min), max)

/**
 * Points de classement = arrondi(points de réponse × (1 + temps restant / durée)) :
 * une réponse immédiate compte double, une réponse à la dernière seconde ne garde
 * que ses points de réponse. Ils ne servent qu'au classement, pas à la note.
 * Une durée nulle ou un temps restant inconnu ne donne aucun bonus (jamais NaN).
 */
export const pointsClassement = (
  pointsReponse: number,
  tempsRestantMs: number,
  dureeMs: number,
) => {
  const ratio =
    dureeMs > 0 ? borner(fini(tempsRestantMs / dureeMs, 0), 0, 1) : 0

  return Math.round(fini(pointsReponse, 0) * (1 + ratio))
}

/**
 * SCRUM-32 : temps mis à répondre, pour départager les ex æquo. Une réponse
 * arrivée après l'échéance (impossible, refusée avant) compte toute la durée.
 */
export const tempsReponseMs = (
  question: QuestionNotee,
  tempsRestantMs: number,
) =>
  Math.round(
    borner(
      question.dureeMs - fini(tempsRestantMs, 0),
      0,
      Math.max(question.dureeMs, 0),
    ),
  )

const somme = (propositions: PropositionNotee[]) =>
  propositions.reduce((total, p) => total + fini(p.points, 0), 0)

/**
 * Points de réponse selon le mode de score, avant de les ramener entre 0 et
 * points_max. Une mauvaise réponse vaut 0 point : sans ces modes, cocher toutes
 * les propositions rapporterait le maximum.
 * - STRICT : les points des bonnes réponses, si elles sont toutes cochées et
 *   aucune mauvaise, sinon 0.
 * - EQUILIBRE : bonnes réponses cochées, moins une bonne réponse moyenne par
 *   mauvaise réponse cochée.
 * - INDULGENT : bonnes réponses cochées, sans pénalité.
 */
interface Cochage {
  bonnes: PropositionNotee[]
  bonnesCochees: PropositionNotee[]
  nbMauvaisesCochees: number
}

const strict = ({ bonnes, bonnesCochees, nbMauvaisesCochees }: Cochage) =>
  bonnesCochees.length === bonnes.length && nbMauvaisesCochees === 0
    ? somme(bonnes)
    : 0

const MODES = new Map<string, (_cochage: Cochage) => number>([
  ["STRICT", strict],
  [
    "EQUILIBRE",
    ({ bonnes, bonnesCochees, nbMauvaisesCochees }) =>
      Math.round(
        somme(bonnesCochees) -
          (nbMauvaisesCochees * somme(bonnes)) / Math.max(bonnes.length, 1),
      ),
  ],
  ["INDULGENT", ({ bonnesCochees }) => somme(bonnesCochees)],
])

const pointsSelonMode = (
  question: QuestionNotee,
  cochees: PropositionNotee[],
) => {
  const bonnesCochees = cochees.filter((p) => p.estCorrecte)
  // SCRUM-32 : mode inconnu (jsonb sans contrainte en base) : le mode par
  // défaut du schéma, STRICT, plutôt que le plus généreux.
  const calcul = MODES.get(question.modeScore) ?? strict

  return calcul({
    bonnes: question.propositions.filter((p) => p.estCorrecte),
    bonnesCochees,
    nbMauvaisesCochees: cochees.length - bonnesCochees.length,
  })
}

/**
 * ScoreService.evaluer pour un QCM : points des propositions cochées selon le
 * mode de score, ramenés entre 0 et points_max. Renvoie null si le contenu est mal formé
 * (indice inconnu ou en double).
 *
 * SCRUM-32 : une réponse qui ne rapporte rien alors qu'au moins une proposition
 * est cochée est une mauvaise réponse : ses points de classement valent
 * -pénalité (bornée entre 0 et points_max). La note reste à 0. Une réponse vide
 * n'est pas pénalisée.
 */
export const evaluerQcm = (
  question: QuestionNotee,
  indicesCoches: number[],
  tempsRestantMs: number,
) => {
  const cochees = indicesCoches.map((indice) =>
    question.propositions.at(indice),
  )

  if (
    indicesCoches.some((indice) => !Number.isInteger(indice) || indice < 0) ||
    new Set(indicesCoches).size !== indicesCoches.length ||
    cochees.some((proposition) => proposition === undefined)
  ) {
    return null
  }

  const valides = cochees.filter((p) => p !== undefined)
  const pointsMax = Math.max(fini(question.pointsMax, 0), 0)
  const pointsReponse = borner(pointsSelonMode(question, valides), 0, pointsMax)
  const penalite = Math.round(
    borner(fini(question.penalite ?? 0, 0), 0, pointsMax),
  )
  const mauvaise = pointsReponse === 0 && valides.length > 0
  // Sans pénalité, 0 et non -0.
  const pointsMauvaise = penalite > 0 ? -penalite : 0

  return {
    contenu: cochees.map((p) => p?.idProposition ?? 0),
    pointsReponse,
    tauxReussite: pointsMax > 0 ? pointsReponse / pointsMax : 0,
    pointsClassement: mauvaise
      ? pointsMauvaise
      : pointsClassement(pointsReponse, tempsRestantMs, question.dureeMs),
  }
}
