import { describe, expect, it } from "vitest"
import { partCorrecte, pourcentage } from "@razzia/web/features/seance/resultat"

const stats = {
  repartition: [6, 3, 0, 0],
  pourcentages: [60, 30, 0, 0],
  totalReponses: 10,
  totalJoueurs: 12,
}

describe("statistiques (E5b)", () => {
  it("donne la part des justes avec une seule bonne réponse", () => {
    expect(partCorrecte({ ...stats, solutions: [0] })).toBe(60)
  })

  it("ne devine pas les justes avec plusieurs bonnes réponses", () => {
    expect(partCorrecte({ ...stats, solutions: [0, 1] })).toBeNull()
  })

  it("vaut 0 sans réponse", () => {
    expect(
      partCorrecte({
        solutions: [0],
        repartition: [0, 0],
        pourcentages: [0, 0],
        totalReponses: 0,
        totalJoueurs: 2,
      }),
    ).toBe(0)
  })

  it("arrondit les pourcentages", () => {
    expect(pourcentage(1, 3)).toBe(33)
    expect(pourcentage(2, 3)).toBe(67)
    expect(pourcentage(5, 0)).toBe(0)
  })
})
