import { beforeEach, describe, expect, it, vi } from "vitest"
import { requete } from "@razzia/web/features/cours/api/http"
import { expressionsHttp, expressionsMock } from "@razzia/web/features/quiz/api"
import {
  combinerResultats,
  erreurLocale,
  testable,
} from "@razzia/web/features/quiz/expressions"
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

describe("expressionsMock.tester — limites", () => {
  it("répond une liste vide quand il n'y a aucun exemple", async () => {
    await expect(expressionsMock.tester("paris", [])).resolves.toEqual({
      resultats: [],
    })
  })

  it("refuse un motif fait uniquement d'espaces", async () => {
    await expect(echecDuMock("   ")).resolves.toMatchObject({
      status: 400,
      key: "errors:quiz.expressionInvalide",
    })
  })

  it("ne reconnaît jamais un motif accentué, la réponse étant nettoyée", async () => {
    await expect(
      expressionsMock.tester("café", ["café", "Café", "cafe"]),
    ).resolves.toEqual({
      resultats: [
        { texte: "café", reconnu: false },
        { texte: "Café", reconnu: false },
        { texte: "cafe", reconnu: false },
      ],
    })
  })
})

describe("expressionsHttp.tester", () => {
  beforeEach(() => {
    requeteMock.mockReset()
  })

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

  it("traduit un 400 sans clé de quiz en expression invalide", async () => {
    requeteMock.mockRejectedValueOnce(
      new ApiError(400, "errors:cours.pasUnPdf"),
    )

    await expect(expressionsHttp.tester("(?=a)", ["a"])).rejects.toMatchObject({
      status: 400,
      key: "errors:quiz.expressionInvalide",
    })
  })

  it("garde la clé d'un 400 qui vient du quiz", async () => {
    requeteMock.mockRejectedValueOnce(
      new ApiError(400, "errors:quiz.expressionNonSupportee"),
    )

    await expect(expressionsHttp.tester("(?=a)", ["a"])).rejects.toMatchObject({
      status: 400,
      key: "errors:quiz.expressionNonSupportee",
    })
  })

  it("laisse passer un 401 tel quel", async () => {
    const nonConnecte = new ApiError(401, "errors:auth.unauthorized")

    requeteMock.mockRejectedValueOnce(nonConnecte)

    await expect(expressionsHttp.tester("a", ["a"])).rejects.toBe(nonConnecte)
  })

  it.each([
    [404, "errors:cours.introuvable"],
    [403, "errors:cours.accesRefuse"],
    [500, "errors:quiz.testExpressionEchoue"],
  ])(
    "traduit un %i en échec du test, pas en erreur de cours",
    async (status, cleDeRequete) => {
      requeteMock.mockRejectedValueOnce(new ApiError(status, cleDeRequete))

      await expect(expressionsHttp.tester("a", ["a"])).rejects.toMatchObject({
        status,
        key: "errors:quiz.testExpressionEchoue",
      })
    },
  )

  it("laisse passer une erreur réseau", async () => {
    const reseau = new TypeError("Failed to fetch")

    requeteMock.mockRejectedValueOnce(reseau)

    await expect(expressionsHttp.tester("a", ["a"])).rejects.toBe(reseau)
  })
})

describe("erreurLocale et testable", () => {
  it("ne signale rien pour un motif vide ou valide", () => {
    expect(erreurLocale("")).toBeNull()
    expect(erreurLocale("   ")).toBeNull()
    expect(erreurLocale("^paris$")).toBeNull()
  })

  it("signale un motif invalide ou non supporté par RE2", () => {
    expect(erreurLocale("pari(s")).toBe("errors:quiz.expressionInvalide")
    expect(erreurLocale("(?=a)")).toBe("errors:quiz.expressionNonSupportee")
    expect(erreurLocale("(a)\\1")).toBe("errors:quiz.expressionNonSupportee")
  })

  it("ne rend testable qu'un motif non vide sans erreur locale", () => {
    expect(["", "  ", "pari(s", "(?=a)", "^paris$"].map(testable)).toEqual([
      false,
      false,
      false,
      false,
      true,
    ])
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

describe("combinerResultats — limites", () => {
  const reponse = (...reconnus: boolean[]) => ({
    resultats: reconnus.map((reconnu, i) => ({ texte: `e${i}`, reconnu })),
  })

  it("retient les points les plus élevés même si l'expression est plus loin", () => {
    const expressions = [
      { motif: "a", points: 100 },
      { motif: "b", points: 500 },
    ]

    expect(
      combinerResultats({
        expressions,
        resultatsParExpression: [reponse(true), reponse(true)],
        exemples: ["x"],
      }),
    ).toEqual([{ texte: "x", nettoye: "x", reconnuePar: [1, 2], points: 500 }])
  })

  it("garde 0 point (et non « À corriger ») pour une expression à 0 reconnue", () => {
    expect(
      combinerResultats({
        expressions: [{ motif: "a", points: 0 }],
        resultatsParExpression: [reponse(true)],
        exemples: ["x"],
      })[0].points,
    ).toBe(0)
  })

  it("renvoie une liste vide sans exemple, et tout à corriger sans expression", () => {
    expect(
      combinerResultats({
        expressions: [],
        resultatsParExpression: [],
        exemples: [],
      }),
    ).toEqual([])
    expect(
      combinerResultats({
        expressions: [],
        resultatsParExpression: [],
        exemples: ["Paris"],
      }),
    ).toEqual([
      { texte: "Paris", nettoye: "paris", reconnuePar: [], points: null },
    ])
  })

  it("ignore des points non saisis (NaN) dans le calcul du maximum", () => {
    const resultats = combinerResultats({
      expressions: [
        { motif: "a", points: Number.NaN },
        { motif: "b", points: 300 },
        { motif: "c", points: Number.NaN },
      ],
      resultatsParExpression: [
        reponse(true, true),
        reponse(true, false),
        reponse(false, true),
      ],
      exemples: ["x", "y"],
    })

    expect(resultats.map((r) => [r.reconnuePar, r.points])).toEqual([
      [[1, 2], 300],
      [[1, 3], null],
    ])
  })

  it("ignore une réponse plus courte que la liste d'exemples", () => {
    expect(
      combinerResultats({
        expressions: [{ motif: "a", points: 100 }],
        resultatsParExpression: [reponse(true)],
        exemples: ["x", "y"],
      }).map((c) => c.points),
    ).toEqual([100, null])
  })
})
