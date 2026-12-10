import { beforeEach, describe, expect, it, vi } from "vitest"
import { expressionsHttp } from "@razzia/web/features/quiz/api"
import { testerExpressions } from "@razzia/web/features/quiz/queries"
import { ApiError } from "@razzia/web/lib/api"

vi.mock("@razzia/web/features/cours/queries", () => ({
  API_COURS_MOCK: false,
}))

vi.mock("@razzia/web/features/quiz/api", () => ({
  quizHttp: {},
  quizMock: {},
  expressionsHttp: { tester: vi.fn() },
  expressionsMock: { tester: vi.fn() },
}))

const testerMock = vi.mocked(expressionsHttp.tester)

const reponse = (...reconnus: boolean[]) => ({
  resultats: reconnus.map((reconnu, i) => ({ texte: `e${i}`, reconnu })),
})

const exemples = ["Paris", "Lyon"]

describe("testerExpressions", () => {
  beforeEach(() => {
    testerMock.mockReset()
  })

  it("n'appelle pas le serveur pour un motif vide et renvoie null aux deux positions", async () => {
    await expect(
      testerExpressions({
        expressions: [
          { motif: "", points: 100 },
          { motif: "   ", points: 100 },
        ],
        exemples,
      }),
    ).resolves.toEqual({
      resultatsParExpression: [null, null],
      erreurs: [null, null],
    })
    expect(testerMock).not.toHaveBeenCalled()
  })

  it("rattache un 400 à son expression et garde les autres résultats", async () => {
    testerMock.mockImplementation((motif) =>
      motif === "lyon"
        ? Promise.reject(new ApiError(400, "errors:quiz.expressionInvalide"))
        : Promise.resolve(reponse(true, false)),
    )

    await expect(
      testerExpressions({
        expressions: [
          { motif: "paris", points: 1000 },
          { motif: "lyon", points: 500 },
          { motif: "pari", points: 200 },
        ],
        exemples,
      }),
    ).resolves.toEqual({
      resultatsParExpression: [
        reponse(true, false),
        null,
        reponse(true, false),
      ],
      erreurs: [null, "errors:quiz.expressionInvalide", null],
    })
    expect(testerMock).toHaveBeenCalledTimes(3)
  })

  it("n'envoie pas un motif que le front sait invalide ou non supporté par RE2", async () => {
    testerMock.mockResolvedValue(reponse(true, false))

    await expect(
      testerExpressions({
        expressions: [
          { motif: "pari(s", points: 1000 },
          { motif: "(?=a)", points: 500 },
          { motif: "paris", points: 200 },
        ],
        exemples,
      }),
    ).resolves.toEqual({
      resultatsParExpression: [null, null, reponse(true, false)],
      erreurs: [
        "errors:quiz.expressionInvalide",
        "errors:quiz.expressionNonSupportee",
        null,
      ],
    })
    expect(testerMock).toHaveBeenCalledTimes(1)
    expect(testerMock).toHaveBeenCalledWith("paris", exemples)
  })

  it.each([
    ["une erreur réseau", new TypeError("Failed to fetch")],
    ["un 403", new ApiError(403, "errors:quiz.testExpressionEchoue")],
  ])("rejette tout le test sur %s", async (_, erreur) => {
    testerMock.mockImplementation((motif) =>
      motif === "lyon"
        ? Promise.reject(erreur)
        : Promise.resolve(reponse(true, false)),
    )

    await expect(
      testerExpressions({
        expressions: [
          { motif: "paris", points: 1000 },
          { motif: "lyon", points: 500 },
        ],
        exemples,
      }),
    ).rejects.toBe(erreur)
  })
})
