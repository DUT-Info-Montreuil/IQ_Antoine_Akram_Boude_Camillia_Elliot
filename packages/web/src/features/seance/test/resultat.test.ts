import { describe, expect, it } from "vitest"
import {
  pourcentage,
  statistiquesDepuisReponses,
} from "@razzia/web/features/seance/resultat"

const answers = ["A", "B", "C", "D"]

describe("statistiques (E5b)", () => {
  it("répartit les coches et compte les justes avec une seule bonne réponse", () => {
    const stats = statistiquesDepuisReponses(
      { responses: { 0: 6, 1: 3 }, solutions: [0], answers },
      10,
    )

    expect(stats.repartition).toEqual([
      { option: 0, nombre: 6 },
      { option: 1, nombre: 3 },
      { option: 2, nombre: 0 },
      { option: 3, nombre: 0 },
    ])
    expect(stats.nbCorrectes).toBe(6)
    expect(stats.nbReponses).toBe(10)
  })

  it("ne devine pas les justes avec plusieurs bonnes réponses", () => {
    const stats = statistiquesDepuisReponses(
      { responses: { 0: 2, 2: 2 }, solutions: [0, 2], answers },
      3,
    )

    expect(stats.nbCorrectes).toBeNull()
  })

  it("ne compte jamais moins de réponses que de coches", () => {
    const stats = statistiquesDepuisReponses(
      { responses: { 1: 4 }, solutions: [0], answers },
      0,
    )

    expect(stats.nbReponses).toBe(4)
  })

  it("arrondit les pourcentages", () => {
    expect(pourcentage(1, 3)).toBe(33)
    expect(pourcentage(2, 3)).toBe(67)
    expect(pourcentage(5, 0)).toBe(0)
  })
})
