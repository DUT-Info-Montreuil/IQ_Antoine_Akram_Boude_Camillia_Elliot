import type {
  ElementDeroule,
  ElementOrdre,
} from "@razzia/web/features/cours/types"

export type EtapeSequence =
  | { type: "PAGE"; numero: number }
  | {
      type: "QUIZ"
      element: ElementDeroule
      /** Numéro du quiz dans l'ordre où on le rencontre (Quiz 1, Quiz 2…). */
      numero: number
      /** Page affichée juste avant le quiz (la première page s'il ouvre le cours). */
      page: number
    }

interface Entree {
  nbPages: number
  deroule: ElementDeroule[]
  /** Ordre enregistré par le glisser-déposer (GET /api/cours/:id). */
  ordre?: ElementOrdre[]
}

/** Ordre par défaut : chaque page, suivie des quiz placés après elle. */
const ordreParDefaut = (
  nbPages: number,
  quiz: ElementDeroule[],
): ElementOrdre[] => {
  const tries = [...quiz].sort(
    (a, b) => (a.apresPage ?? 0) - (b.apresPage ?? 0) || a.rang - b.rang,
  )
  const ordre: ElementOrdre[] = []

  // La page 0 n'existe pas : elle porte les quiz placés avant la page 1.
  for (let numero = 0; numero <= nbPages; numero += 1) {
    if (numero > 0) {
      ordre.push({ type: "PAGE", numeroPdf: numero })
    }

    for (const element of tries.filter((e) => (e.apresPage ?? 0) === numero)) {
      ordre.push({ type: "QUIZ", id: element.id })
    }
  }

  return ordre
}

/**
 * Suite des pages et des quiz telle que l'enseignant l'a rangée : la même
 * dans l'éditeur du déroulé et pendant la présentation. Une page ou un quiz
 * absent de l'ordre enregistré est ajouté à la fin, pour ne rien perdre.
 */
export const sequenceDeroule = ({
  nbPages,
  deroule,
  ordre,
}: Entree): EtapeSequence[] => {
  const quiz = deroule.filter((e) => e.type === "QUIZ")
  const quizParId = new Map(quiz.map((element) => [element.id, element]))
  const base = ordre?.length ? ordre : ordreParDefaut(nbPages, quiz)

  const complet: ElementOrdre[] = [
    ...base,
    ...Array.from({ length: nbPages }, (_, index) => index + 1)
      .filter(
        (numero) =>
          !base.some((e) => e.type === "PAGE" && e.numeroPdf === numero),
      )
      .map((numero): ElementOrdre => ({ type: "PAGE", numeroPdf: numero })),
    ...quiz
      .filter(
        (element) =>
          !base.some((e) => e.type === "QUIZ" && e.id === element.id),
      )
      .map((element): ElementOrdre => ({ type: "QUIZ", id: element.id })),
  ]

  const premierePage =
    complet.find(
      (e) => e.type === "PAGE" && e.numeroPdf >= 1 && e.numeroPdf <= nbPages,
    ) ?? null
  const etapes: EtapeSequence[] = []
  const vus = new Set<string>()
  let pagePrecedente =
    premierePage?.type === "PAGE" ? premierePage.numeroPdf : 1
  let numeroQuiz = 0

  for (const entree of complet) {
    const cle =
      entree.type === "PAGE" ? `page-${entree.numeroPdf}` : `quiz-${entree.id}`

    if (vus.has(cle)) {
      continue
    }

    vus.add(cle)

    if (entree.type === "PAGE") {
      if (entree.numeroPdf >= 1 && entree.numeroPdf <= nbPages) {
        etapes.push({ type: "PAGE", numero: entree.numeroPdf })
        pagePrecedente = entree.numeroPdf
      }

      continue
    }

    const element = quizParId.get(entree.id)

    if (element) {
      numeroQuiz += 1
      etapes.push({
        type: "QUIZ",
        element,
        numero: numeroQuiz,
        page: pagePrecedente,
      })
    }
  }

  return etapes
}
