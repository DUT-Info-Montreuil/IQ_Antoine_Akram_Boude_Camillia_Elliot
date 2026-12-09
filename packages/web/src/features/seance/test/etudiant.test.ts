import { describe, expect, it } from "vitest"
import {
  codeComplet,
  erreurPseudo,
  longueurPseudo,
  nettoyerCode,
  pseudoConserve,
} from "@razzia/web/features/seance/etudiant"

describe("code de séance (S0)", () => {
  it("garde les 6 premiers chiffres", () => {
    expect(nettoyerCode("482 913")).toBe("482913")
    expect(nettoyerCode("482-9134")).toBe("482913")
    expect(nettoyerCode("abc")).toBe("")
  })

  it("exige 6 chiffres", () => {
    expect(codeComplet("482913")).toBe(true)
    expect(codeComplet("48291")).toBe(false)
  })
})

describe("pseudo (S1)", () => {
  it("accepte un pseudo valide", () => {
    expect(erreurPseudo("  LaClé ")).toBeNull()
  })

  it.each([
    ["", "errors:participation.pseudoVide"],
    ["a".repeat(17), "errors:participation.pseudoTropLong"],
    ["Gros Connard", "errors:participation.pseudoRefuse"],
  ])("refuse %j", (pseudo, cle) => {
    expect(erreurPseudo(pseudo)).toBe(cle)
  })

  it("repère un pseudo d'origine différent de celui demandé", () => {
    expect(pseudoConserve("Marie", "Luc")).toBe(true)
    expect(pseudoConserve(" élise ", "Elise")).toBe(false)
  })

  it("compte un emoji composé pour un caractère", () => {
    expect(longueurPseudo("Les 👨‍👩‍👧")).toBe(5)
  })
})
