import { describe, expect, it } from "vitest"
import type { Player } from "@razzia/common/types/game"
import { QUESTION_TYPES } from "@razzia/common/constants"
import {
  evaluerQcm,
  pointsClassement,
  type QuestionNotee,
  tempsReponseMs,
} from "@razzia/socket/services/score"
import {
  calculerRangs,
  scoreQuestion,
} from "@razzia/socket/services/scoring/round"
import { createQuestion } from "@razzia/socket/test/fixtures"

const question: QuestionNotee = {
  pointsMax: 1000,
  dureeMs: 30_000,
  modeScore: "INDULGENT",
  propositions: [
    { idProposition: 11, points: 600, estCorrecte: true },
    { idProposition: 12, points: 0, estCorrecte: false },
    { idProposition: 13, points: 400, estCorrecte: true },
  ],
}

// Deux bonnes réponses sur quatre, 500 points chacune.
const qcm = (modeScore: QuestionNotee["modeScore"]): QuestionNotee => ({
  pointsMax: 1000,
  dureeMs: 30_000,
  modeScore,
  propositions: [
    { idProposition: 1, points: 500, estCorrecte: true },
    { idProposition: 2, points: 0, estCorrecte: false },
    { idProposition: 3, points: 500, estCorrecte: true },
    { idProposition: 4, points: 0, estCorrecte: false },
  ],
})

const pointsEn = (modeScore: QuestionNotee["modeScore"], indices: number[]) =>
  evaluerQcm(qcm(modeScore), indices, 0)?.pointsReponse

describe("ScoreService (CU 2.3)", () => {
  it("reprend l'exemple du dossier : 1 000 points, 18,72 s restantes sur 30 s → 1 624", () => {
    expect(pointsClassement(1000, 18_720, 30_000)).toBe(1624)
  })

  it("double les points d'une réponse immédiate et garde ceux de la dernière seconde", () => {
    expect(pointsClassement(500, 30_000, 30_000)).toBe(1000)
    expect(pointsClassement(500, 0, 30_000)).toBe(500)
    expect(pointsClassement(500, -5, 30_000)).toBe(500)
  })

  it("additionne les points des propositions cochées", () => {
    expect(evaluerQcm(question, [0, 2], 15_000)).toEqual({
      contenu: [11, 13],
      pointsReponse: 1000,
      tauxReussite: 1,
      pointsClassement: 1500,
    })
    expect(evaluerQcm(question, [0, 1], 0)).toMatchObject({
      contenu: [11, 12],
      pointsReponse: 600,
      tauxReussite: 0.6,
    })
  })

  it("ramène la somme entre 0 et points_max", () => {
    const largesse = {
      ...question,
      propositions: [
        { idProposition: 1, points: 800, estCorrecte: true },
        { idProposition: 2, points: 800, estCorrecte: true },
      ],
    }

    expect(evaluerQcm(largesse, [0, 1], 0)?.pointsReponse).toBe(1000)
    expect(evaluerQcm(question, [], 0)?.pointsReponse).toBe(0)
  })

  it.each([["STRICT"], ["EQUILIBRE"], ["INDULGENT"]] as const)(
    "donne le maximum à un sans-faute en mode %s",
    (mode) => {
      expect(pointsEn(mode, [0, 2])).toBe(1000)
    },
  )

  it.each([["STRICT"], ["EQUILIBRE"]] as const)(
    "ne donne rien à qui coche tout en mode %s",
    (mode) => {
      expect(pointsEn(mode, [0, 1, 2, 3])).toBe(0)
    },
  )

  it("donne le maximum à qui coche tout en mode INDULGENT", () => {
    expect(pointsEn("INDULGENT", [0, 1, 2, 3])).toBe(1000)
  })

  it("ne donne rien en mode STRICT sans toutes les bonnes réponses", () => {
    expect(pointsEn("STRICT", [0])).toBe(0)
  })

  it("retire une bonne réponse moyenne par mauvaise réponse en mode EQUILIBRE", () => {
    expect(pointsEn("EQUILIBRE", [0])).toBe(500)
    expect(pointsEn("EQUILIBRE", [0, 2, 1])).toBe(500)
    expect(pointsEn("EQUILIBRE", [0, 1])).toBe(0)
  })

  it("garde les points d'une bonne réponse cochée en mode INDULGENT", () => {
    expect(pointsEn("INDULGENT", [0, 1])).toBe(500)
  })

  it("fait classer le moteur avec les points IQ tels quels", () => {
    const joueur = (id: string) => ({
      id,
      clientId: id,
      connected: true,
      username: id,
      points: 0,
      streak: 0,
    })
    const classes = scoreQuestion(
      createQuestion({
        type: QUESTION_TYPES.MULTI,
        answers: ["A", "B"],
        solutions: [0],
        penalty: 100,
      }),
      [joueur("a"), joueur("b"), joueur("c")],
      [
        { playerId: "a", answerIds: [1], points: 1624, pointsFixes: true },
        // SCRUM-32 : la pénalité est déjà dans les points IQ (-100 en base).
        { playerId: "b", answerIds: [1], points: -100, pointsFixes: true },
      ],
    )

    expect(
      classes.map(({ id, points, lastCorrect, lastPoints }) => ({
        id,
        points,
        lastCorrect,
        // Razzia donne -0 à qui n'a pas répondu.
        lastPoints: lastPoints + 0,
      })),
    ).toEqual([
      // Proposition « fausse » pour Razzia, mais 1 624 points IQ : la réponse compte.
      { id: "a", points: 1624, lastCorrect: true, lastPoints: 1624 },
      { id: "b", points: 0, lastCorrect: false, lastPoints: -100 },
      { id: "c", points: 0, lastCorrect: false, lastPoints: 0 },
    ])
  })

  it.each([[[3]], [[-1]], [[0, 0]], [[0.5]]])(
    "refuse le contenu mal formé %o",
    (indices) => {
      expect(evaluerQcm(question, indices, 0)).toBeNull()
    },
  )
})

describe("ScoreService : bornes, pénalité et cas d'erreur (SCRUM-32)", () => {
  const avec = (modifs: Partial<QuestionNotee>): QuestionNotee => ({
    ...qcm("STRICT"),
    ...modifs,
  })

  it("garde la note sans rapidité : seuls les points de classement en dépendent", () => {
    const immediate = evaluerQcm(qcm("STRICT"), [0, 2], 30_000)
    const derniere = evaluerQcm(qcm("STRICT"), [0, 2], 0)

    expect(immediate?.pointsReponse).toBe(1000)
    expect(derniere?.pointsReponse).toBe(1000)
    expect(immediate?.tauxReussite).toBe(1)
    expect(immediate?.pointsClassement).toBe(2000)
    expect(derniere?.pointsClassement).toBe(1000)
  })

  it("ne dépasse jamais points_max ni ne descend sous 0, même en mode EQUILIBRE", () => {
    expect(pointsEn("EQUILIBRE", [1, 3])).toBe(0)
    expect(
      evaluerQcm(avec({ pointsMax: 300, modeScore: "INDULGENT" }), [0, 2], 0)
        ?.pointsReponse,
    ).toBe(300)
  })

  it("donne 0 et un taux de 0 à une question à 0 point maximum", () => {
    expect(evaluerQcm(avec({ pointsMax: 0 }), [0, 2], 30_000)).toMatchObject({
      pointsReponse: 0,
      tauxReussite: 0,
      pointsClassement: 0,
    })
  })

  it("arrondit les points partiels du mode EQUILIBRE à l'entier", () => {
    const troisBonnes = avec({
      modeScore: "EQUILIBRE",
      propositions: [
        { idProposition: 1, points: 333, estCorrecte: true },
        { idProposition: 2, points: 333, estCorrecte: true },
        { idProposition: 3, points: 334, estCorrecte: true },
        { idProposition: 4, points: 0, estCorrecte: false },
      ],
    })
    const note = evaluerQcm(troisBonnes, [0, 1, 3], 0)

    // 666 - 1 000 / 3 = 332,67
    expect(note?.pointsReponse).toBe(333)
    expect(Number.isInteger(note?.pointsClassement)).toBe(true)
  })

  it.each([["STRICT"], ["EQUILIBRE"], ["INDULGENT"]] as const)(
    "retire la pénalité au classement d'une mauvaise réponse en mode %s, sans toucher la note",
    (modeScore) => {
      expect(
        evaluerQcm(avec({ modeScore, penalite: 150 }), [1], 25_000),
      ).toMatchObject({
        pointsReponse: 0,
        tauxReussite: 0,
        pointsClassement: -150,
      })
    },
  )

  it("ne pénalise ni une réponse qui rapporte des points, ni une réponse vide", () => {
    const indulgente = avec({ modeScore: "INDULGENT", penalite: 150 })

    expect(evaluerQcm(indulgente, [0, 1], 0)?.pointsClassement).toBe(500)
    expect(evaluerQcm(indulgente, [], 0)?.pointsClassement).toBe(0)
  })

  it("borne la pénalité entre 0 et points_max, et donne 0 (pas -0) sans pénalité", () => {
    expect(evaluerQcm(avec({ penalite: 5000 }), [1], 0)?.pointsClassement).toBe(
      -1000,
    )
    expect(evaluerQcm(avec({ penalite: -20 }), [1], 0)?.pointsClassement).toBe(
      0,
    )
    expect(
      evaluerQcm(avec({ penalite: Number.NaN }), [1], 0)?.pointsClassement,
    ).toBe(0)
    expect(
      Object.is(evaluerQcm(avec({ penalite: 0 }), [1], 0)?.pointsClassement, 0),
    ).toBe(true)
  })

  it("ne renvoie jamais NaN pour une durée nulle ou un temps inconnu", () => {
    expect(pointsClassement(500, 10_000, 0)).toBe(500)
    expect(pointsClassement(500, Number.NaN, 30_000)).toBe(500)
    expect(pointsClassement(Number.NaN, 10_000, 30_000)).toBe(0)
    expect(
      evaluerQcm(avec({ dureeMs: 0 }), [0, 2], 5000)?.pointsClassement,
    ).toBe(1000)
  })

  it("note en STRICT une question dont le mode de score est inconnu", () => {
    const inconnu = avec({
      modeScore: "GENEREUX" as QuestionNotee["modeScore"],
    })

    expect(evaluerQcm(inconnu, [0], 0)?.pointsReponse).toBe(0)
    expect(evaluerQcm(inconnu, [0, 2], 0)?.pointsReponse).toBe(1000)
  })

  it("ignore les points d'une proposition fausse et ne donne rien sans bonne réponse", () => {
    const sansBonne = avec({
      modeScore: "INDULGENT",
      propositions: [
        { idProposition: 1, points: 0, estCorrecte: false },
        { idProposition: 2, points: 0, estCorrecte: false },
      ],
    })

    expect(evaluerQcm(sansBonne, [0], 0)?.pointsReponse).toBe(0)
    expect(pointsEn("INDULGENT", [1, 3])).toBe(0)
  })

  it("mesure le temps de réponse depuis le temps restant, borné à la durée", () => {
    const strict = qcm("STRICT")

    expect(tempsReponseMs(strict, 18_720)).toBe(11_280)
    expect(tempsReponseMs(strict, 30_000)).toBe(0)
    expect(tempsReponseMs(strict, -500)).toBe(30_000)
    expect(tempsReponseMs(strict, 45_000)).toBe(0)
    expect(tempsReponseMs(strict, Number.NaN)).toBe(30_000)
  })
})

describe("classement : départage des ex æquo (SCRUM-32)", () => {
  const joueur = (id: string, modifs: Partial<Player> = {}): Player => ({
    id,
    clientId: id,
    connected: true,
    username: id,
    points: 0,
    streak: 0,
    ...modifs,
  })
  const multi = createQuestion({
    type: QUESTION_TYPES.MULTI,
    answers: ["A", "B"],
    solutions: [0],
    time: 30,
  })
  const fixe = (playerId: string, points: number, temps: number) => ({
    playerId,
    answerIds: [0],
    points,
    pointsFixes: true,
    tempsReponseMs: temps,
  })

  it("classe à points égaux le joueur le plus rapide en premier", () => {
    const classes = scoreQuestion(
      multi,
      [joueur("lent"), joueur("rapide")],
      [fixe("lent", 1500, 9000), fixe("rapide", 1500, 2000)],
    )

    expect(classes.map((p) => p.id)).toEqual(["rapide", "lent"])
    expect(classes.map((p) => p.tempsCumuleMs)).toEqual([2000, 9000])
  })

  it("cumule les temps sur le quiz et compte toute la durée à qui ne répond pas", () => {
    const a = joueur("a")
    const b = joueur("b")

    scoreQuestion(multi, [a, b], [fixe("a", 1000, 4000), fixe("b", 1200, 1000)])

    const classes = scoreQuestion(multi, [a, b], [fixe("b", 0, 0)])

    // Bob : 1 200 points, Alice : 1 000 ; puis Bob ne marque rien, Alice ne répond pas.
    expect(classes.map((p) => [p.id, p.points, p.tempsCumuleMs])).toEqual([
      ["b", 1200, 1000],
      ["a", 1000, 34_000],
    ])
  })

  it("garde les points IQ tels quels, pénalité comprise, sans passer sous 0 au total", () => {
    const classes = scoreQuestion(
      multi,
      [joueur("a", { points: 100 }), joueur("b")],
      [fixe("a", -150, 3000), fixe("b", -150, 3000)],
    )

    expect(
      classes.map(({ id, points, lastPoints, lastCorrect }) => ({
        id,
        points,
        lastPoints,
        lastCorrect,
      })),
    ).toEqual([
      { id: "a", points: 0, lastPoints: -150, lastCorrect: false },
      { id: "b", points: 0, lastPoints: -150, lastCorrect: false },
    ])
  })

  it("donne le même rang aux égalités parfaites (1, 2, 2, 4)", () => {
    expect(
      calculerRangs([
        joueur("a", { points: 900, tempsCumuleMs: 1000 }),
        joueur("b", { points: 500, tempsCumuleMs: 2000 }),
        joueur("c", { points: 500, tempsCumuleMs: 2000 }),
        joueur("d", { points: 500, tempsCumuleMs: 2500 }),
      ]),
    ).toEqual([1, 2, 2, 4])
    expect(calculerRangs([])).toEqual([])
  })

  it("départage aussi les parties Razzia classiques au temps de réponse", () => {
    const classes = scoreQuestion(
      createQuestion({ solutions: [0], time: 20 }),
      [joueur("lent"), joueur("rapide")],
      [
        { playerId: "lent", answerIds: [0], points: 800, tempsReponseMs: 8000 },
        {
          playerId: "rapide",
          answerIds: [0],
          points: 800,
          tempsReponseMs: 3000,
        },
      ],
    )

    expect(classes.map((p) => p.id)).toEqual(["rapide", "lent"])
  })
})
