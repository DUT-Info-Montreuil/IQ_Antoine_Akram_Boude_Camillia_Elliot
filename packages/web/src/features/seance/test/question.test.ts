import { describe, expect, it } from "vitest"
import {
  basculer,
  couleurProposition,
  lettre,
  partRestante,
} from "@razzia/web/features/seance/question"

describe("propositions (E5, S3)", () => {
  it("donne les lettres A, B, C…", () => {
    expect([0, 1, 2, 3, 4].map(lettre)).toEqual(["A", "B", "C", "D", "E"])
  })

  it("reprend les couleurs en boucle au-delà de 4", () => {
    expect(couleurProposition(4)).toBe(couleurProposition(0))
    expect(couleurProposition(1)).not.toBe(couleurProposition(0))
  })

  it("coche et décoche, sélection triée", () => {
    expect(basculer([], 2)).toEqual([2])
    expect(basculer([2], 0)).toEqual([0, 2])
    expect(basculer([0, 2], 2)).toEqual([0])
  })
})

describe("temps restant", () => {
  it("reste entre 0 et 1", () => {
    expect(partRestante(10, 20)).toBe(0.5)
    expect(partRestante(25, 20)).toBe(1)
    expect(partRestante(-1, 20)).toBe(0)
    expect(partRestante(5, 0)).toBe(0)
  })
})
