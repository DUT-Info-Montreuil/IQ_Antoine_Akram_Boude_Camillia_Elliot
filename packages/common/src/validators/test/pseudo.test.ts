import { describe, expect, it } from "vitest"
import {
  clePseudo,
  contientMotInterdit,
  FILTRE_MOTS_INTERDITS_ACTIF,
  pseudoSeanceValidator,
} from "@razzia/common/validators/pseudo"

const erreur = (pseudo: unknown) =>
  pseudoSeanceValidator.safeParse(pseudo).error?.issues[0].message

describe("pseudoSeanceValidator (CU 2.2, cas 5b)", () => {
  it("normalise les espaces et garde les accents", () => {
    expect(pseudoSeanceValidator.parse("  Élise   la  Brave ")).toBe(
      "Élise la Brave",
    )
  })

  it("compte un emoji composé pour un caractère", () => {
    const famille = "👨‍👩‍👧"

    expect(pseudoSeanceValidator.parse(`Les ${famille}`)).toBe(`Les ${famille}`)
    // 16 caractères visibles, mais trop long pour la colonne en base.
    expect(erreur(famille.repeat(16))).toBe(
      "errors:participation.pseudoTropLong",
    )
  })

  it("compte les caractères, pas les unités UTF-16", () => {
    expect(pseudoSeanceValidator.parse("🦊".repeat(16))).toBe("🦊".repeat(16))
    expect(erreur("🦊".repeat(17))).toBe("errors:participation.pseudoTropLong")
  })

  it.each([
    ["", "errors:participation.pseudoVide"],
    ["   ", "errors:participation.pseudoVide"],
    [undefined, "errors:participation.pseudoVide"],
    ["a".repeat(17), "errors:participation.pseudoTropLong"],
    ["Ali​ce", "errors:participation.pseudoInvalide"],
    ["Ali\u0007ce", "errors:participation.pseudoInvalide"],
    ["‮ecilA", "errors:participation.pseudoInvalide"],
  ])("refuse %j", (pseudo, cle) => {
    expect(erreur(pseudo)).toBe(cle)
  })
})

describe("filtre des mots interdits (SCRUM-164)", () => {
  it.runIf(FILTRE_MOTS_INTERDITS_ACTIF)("refuse un mot interdit", () => {
    expect(erreur("Gros Connard")).toBe("errors:participation.pseudoRefuse")
  })

  it.skipIf(FILTRE_MOTS_INTERDITS_ACTIF)(
    "accepte un mot interdit tant que le filtre est désactivé",
    () => {
      expect(erreur("Gros Connard")).toBeUndefined()
    },
  )
})

describe("contientMotInterdit", () => {
  it.each(["MERDE", "mérde", "C0nnard", "pu-tain", "le_con"])(
    "repère %s",
    (pseudo) => {
      expect(contientMotInterdit(pseudo)).toBe(true)
    },
  )

  it.each(["Conrad", "Baconnet", "Culture", "Scunthorpe", "Pédro"])(
    "laisse passer %s",
    (pseudo) => {
      expect(contientMotInterdit(pseudo)).toBe(false)
    },
  )
})

describe("clePseudo", () => {
  it("confond la casse, les accents et les espaces", () => {
    expect(clePseudo(" ÉLISE  B ")).toBe(clePseudo("elise b"))
    expect(clePseudo("Elise")).not.toBe(clePseudo("Elisa"))
  })
})
