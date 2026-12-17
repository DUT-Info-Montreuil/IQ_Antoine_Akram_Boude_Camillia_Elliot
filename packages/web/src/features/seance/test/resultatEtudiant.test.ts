import { describe, expect, it } from "vitest"
import { STATUS } from "@razzia/common/types/game/status"
import {
  evolutionPlaces,
  issueReponse,
  SUIVI_INITIAL,
  suivreStatut,
} from "@razzia/web/features/seance/resultatEtudiant"

const question = {
  name: STATUS.SELECT_ANSWER,
  data: { answers: ["A", "B"], totalPlayer: 12 },
}
const accuse = { name: STATUS.WAIT, data: { text: "game:waitingForAnswers" } }
const resultat = (rank: number) => ({
  name: STATUS.SHOW_RESULT,
  data: { rank },
})

describe("suivreStatut", () => {
  it("retient les propositions et le nombre de joueurs, puis l'accusé", () => {
    const suivi = suivreStatut(suivreStatut(SUIVI_INITIAL, question), accuse)

    expect(suivi.propositions).toEqual(["A", "B"])
    expect(suivi.totalJoueurs).toBe(12)
    expect(suivi.repondu).toBe(true)
  })

  it("garde l'ancien rang d'une question à l'autre", () => {
    let suivi = suivreStatut(suivreStatut(SUIVI_INITIAL, question), resultat(5))

    suivi = suivreStatut(suivreStatut(suivi, question), resultat(2))

    expect(suivi).toMatchObject({ ancienRang: 5, rang: 2, repondu: false })
  })

  it("ne compte pas deux fois le résultat renvoyé à une reprise", () => {
    let suivi = suivreStatut(suivreStatut(SUIVI_INITIAL, question), resultat(5))

    suivi = suivreStatut(suivreStatut(suivi, question), resultat(2))
    suivi = suivreStatut(suivi, resultat(2))

    expect(suivi).toMatchObject({ ancienRang: 5, rang: 2 })
  })
})

describe("evolutionPlaces", () => {
  it("compte les places gagnées ou perdues", () => {
    expect(evolutionPlaces(8, 5)).toBe(3)
    expect(evolutionPlaces(2, 4)).toBe(-2)
    expect(evolutionPlaces(null, 4)).toBeNull()
  })
})

describe("issueReponse", () => {
  it("distingue juste, fausse et sans réponse", () => {
    expect(issueReponse(true, false)).toBe("juste")
    expect(issueReponse(false, true)).toBe("fausse")
    expect(issueReponse(false, false)).toBe("sansReponse")
  })
})
