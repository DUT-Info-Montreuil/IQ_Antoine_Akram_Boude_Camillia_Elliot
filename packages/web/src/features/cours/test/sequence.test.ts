import { describe, expect, it } from "vitest"
import type { ElementDeroule } from "@razzia/web/features/cours/types"
import { sequenceDeroule } from "@razzia/web/features/cours/sequence"

const quiz = (id: number, apresPage: number | null, rang = 0) =>
  ({
    type: "QUIZ",
    id,
    titre: `Quiz ${id}`,
    apresPage,
    rang,
    ordreMiseDeCote: null,
  }) satisfies ElementDeroule

/** « P2 Q7 P1 » : lecture rapide d'une séquence. */
const resume = (etapes: ReturnType<typeof sequenceDeroule>) =>
  etapes
    .map((e) => (e.type === "PAGE" ? `P${e.numero}` : `Q${e.element.id}`))
    .join(" ")

describe("sequenceDeroule", () => {
  it("suit l'ordre enregistré par le glisser-déposer", () => {
    const etapes = sequenceDeroule({
      nbPages: 3,
      deroule: [quiz(7, 1)],
      ordre: [
        { type: "PAGE", numeroPdf: 2 },
        { type: "QUIZ", id: 7 },
        { type: "PAGE", numeroPdf: 1 },
        { type: "PAGE", numeroPdf: 3 },
      ],
    })

    expect(resume(etapes)).toBe("P2 Q7 P1 P3")
    expect(etapes[1]).toMatchObject({ numero: 1, page: 2 })
  })

  it("sans ordre enregistré, place chaque quiz après sa page", () => {
    const etapes = sequenceDeroule({
      nbPages: 3,
      deroule: [quiz(8, 2, 1), quiz(7, 2, 0), quiz(9, 0)],
    })

    expect(resume(etapes)).toBe("Q9 P1 P2 Q7 Q8 P3")
  })

  it("numérote les quiz dans l'ordre où on les rencontre", () => {
    const etapes = sequenceDeroule({
      nbPages: 2,
      deroule: [quiz(7, 1), quiz(8, 2)],
      ordre: [
        { type: "QUIZ", id: 8 },
        { type: "PAGE", numeroPdf: 1 },
        { type: "QUIZ", id: 7 },
        { type: "PAGE", numeroPdf: 2 },
      ],
    })

    expect(etapes.filter((e) => e.type === "QUIZ")).toMatchObject([
      { element: { id: 8 }, numero: 1, page: 1 },
      { element: { id: 7 }, numero: 2, page: 1 },
    ])
  })

  it("ajoute à la fin ce qui manque, et ignore l'inconnu et les doublons", () => {
    const etapes = sequenceDeroule({
      nbPages: 3,
      deroule: [quiz(7, 1), quiz(8, 3)],
      ordre: [
        { type: "PAGE", numeroPdf: 3 },
        { type: "PAGE", numeroPdf: 3 },
        { type: "PAGE", numeroPdf: 9 },
        { type: "QUIZ", id: 42 },
        { type: "QUIZ", id: 7 },
      ],
    })

    expect(resume(etapes)).toBe("P3 Q7 P1 P2 Q8")
  })
})
