import { describe, expect, it, vi } from "vitest"
import { requete } from "@razzia/web/features/cours/api/http"
import { expressionsHttp, expressionsMock } from "@razzia/web/features/quiz/api"
import { combinerResultats } from "@razzia/web/features/quiz/expressions"
import { evaluerReponseLibre } from "@razzia/web/features/quiz/validation"
import { ApiError } from "@razzia/web/lib/api"

vi.mock("@razzia/web/features/cours/api/mock", () => ({
  executer: vi.fn(),
  patienter: vi.fn(() => Promise.resolve()),
  STORE_COURS: "cours",
  STORE_QUIZ: "quiz",
}))

vi.mock("@razzia/web/features/cours/api/http", () => ({
  requete: vi.fn(),
}))

const requeteMock = vi.mocked(requete)

const echecDuMock = (motif: string) =>
  expressionsMock.tester(motif, ["a"]).catch((error: unknown) => error)

describe("expressionsMock.tester", () => {
  it("répond au format du contrat, sur les exemples nettoyés", async () => {
    await expect(
      expressionsMock.tester("^paris$", ["Paris", "  PARÍS ", "Londres"]),
    ).resolves.toEqual({
      resultats: [
        { texte: "Paris", reconnu: true },
        { texte: "  PARÍS ", reconnu: true },
        { texte: "Londres", reconnu: false },
      ],
    })
  })

  it("renvoie un 400 pour un motif invalide, vide ou non supporté par RE2", async () => {
    const erreurs = await Promise.all(
      ["pari(s", "", "(?=a)", "(a)\\1"].map(echecDuMock),
    )

    for (const erreur of erreurs) {
      expect(erreur).toMatchObject({
        status: 400,
        key: "errors:quiz.expressionInvalide",
      })
    }
  })
})

describe("expressionsHttp.tester", () => {
  it("appelle POST /quiz/expressions/test avec le motif et les exemples bruts", async () => {
    requeteMock.mockResolvedValueOnce(
      Response.json({ resultats: [{ texte: "Paris", reconnu: true }] }),
    )

    await expect(expressionsHttp.tester("^paris$", ["Paris"])).resolves.toEqual(
      { resultats: [{ texte: "Paris", reconnu: true }] },
    )

    const [[chemin, init, repli]] = requeteMock.mock.calls

    expect(chemin).toBe("/quiz/expressions/test")
    expect(init?.method).toBe("POST")
    expect(JSON.parse(init?.body as string)).toEqual({
      motif: "^paris$",
      exemples: ["Paris"],
    })
    expect(repli).toBe("errors:quiz.testExpressionEchoue")
  })

  it("traduit un 400 en expression invalide et laisse passer les autres erreurs", async () => {
    requeteMock.mockRejectedValueOnce(
      new ApiError(400, "errors:cours.pasUnPdf"),
    )

    await expect(expressionsHttp.tester("(?=a)", ["a"])).rejects.toMatchObject({
      status: 400,
      key: "errors:quiz.expressionInvalide",
    })

    requeteMock.mockRejectedValueOnce(
      new ApiError(403, "errors:auth.forbidden"),
    )

    await expect(expressionsHttp.tester("a", ["a"])).rejects.toMatchObject({
      status: 403,
    })
  })
})

describe("combinerResultats", () => {
  const expressions = [
    { motif: "^paris$", points: 1000 },
    { motif: "pari", points: 500 },
    { motif: "lyon", points: 200 },
  ]

  const exemples = ["Paris", "  PARÍS ", "Londres", "parigot"]

  const tester = (motif: string) => expressionsMock.tester(motif, exemples)

  it("retient la meilleure expression et les bons numéros, comme evaluerReponseLibre", async () => {
    const resultatsParExpression = await Promise.all(
      expressions.map((e) => tester(e.motif)),
    )
    const combines = combinerResultats({
      expressions,
      resultatsParExpression,
      exemples,
    })

    expect(combines).toEqual([
      { texte: "Paris", nettoye: "paris", reconnuePar: [1, 2], points: 1000 },
      {
        texte: "  PARÍS ",
        nettoye: "paris",
        reconnuePar: [1, 2],
        points: 1000,
      },
      { texte: "Londres", nettoye: "londres", reconnuePar: [], points: null },
      { texte: "parigot", nettoye: "parigot", reconnuePar: [2], points: 500 },
    ])
    expect(combines.map((c) => c.points)).toEqual(
      exemples.map((texte) => evaluerReponseLibre(expressions, texte)),
    )
  })

  it("ignore une expression en erreur dans le calcul", async () => {
    const resultatsParExpression = [null, await tester("pari"), null]

    expect(
      combinerResultats({ expressions, resultatsParExpression, exemples }).map(
        (c) => [c.reconnuePar, c.points],
      ),
    ).toEqual([
      [[2], 500],
      [[2], 500],
      [[], null],
      [[2], 500],
    ])
  })
})
