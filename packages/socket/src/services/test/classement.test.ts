import { describe, expect, it } from "vitest"
import type { QuestionNotee } from "@razzia/socket/services/score"
import {
  classer,
  type DonneesClassement,
  dernierePartie,
  type ReponseJouee,
} from "@razzia/socket/services/classement"

const QUESTION: QuestionNotee = {
  pointsMax: 1000,
  dureeMs: 30_000,
  modeScore: "STRICT",
  propositions: [],
}

const ALICE = { idParticipation: 1, pseudo: "Alice" }
const BOB = { idParticipation: 2, pseudo: "Bob" }
const CHLOE = { idParticipation: 3, pseudo: "Chloé" }

/** Réponse d'un participant à un lancement : [points de classement, temps restant]. */
const rep = (
  idLancement: number,
  idParticipation: number,
  [points, tempsRestantMs = 0]: [number, number?],
): ReponseJouee => ({
  idLancement,
  idParticipation,
  pointsClassement: points,
  tempsRestantMs,
})

const donnees = (
  reponses: ReponseJouee[],
  nbLancements = 2,
): DonneesClassement => ({
  participants: [ALICE, BOB, CHLOE],
  lancements: Array.from({ length: nbLancements }, (_, i) => ({
    idLancement: i + 1,
    question: QUESTION,
  })),
  reponses,
})

describe("dernierePartie (quiz rouvert dans la séance)", () => {
  it("garde tous les lancements d'une seule partie", () => {
    const lancements = [
      { idLancement: 1, idQuestion: 10 },
      { idLancement: 2, idQuestion: 11 },
    ]

    expect(dernierePartie(lancements)).toEqual(lancements)
  })

  it("repart de zéro quand une question déjà lancée revient", () => {
    expect(
      dernierePartie([
        { idLancement: 1, idQuestion: 10 },
        { idLancement: 2, idQuestion: 11 },
        { idLancement: 3, idQuestion: 10 },
      ]),
    ).toEqual([{ idLancement: 3, idQuestion: 10 }])
  })

  it("renvoie une liste vide sans lancement", () => {
    expect(dernierePartie([])).toEqual([])
  })
})

describe("classer (SCRUM-39)", () => {
  it("classe au total des points de classement, avec le rang précédent", () => {
    const lignes = classer(
      donnees([
        rep(1, ALICE.idParticipation, [1500, 15_000]),
        rep(1, BOB.idParticipation, [1800, 24_000]),
        rep(2, ALICE.idParticipation, [1000]),
        rep(2, BOB.idParticipation, [0, 20_000]),
        rep(2, CHLOE.idParticipation, [2000, 30_000]),
      ]),
    )

    expect(lignes).toEqual([
      { rang: 1, rangPrecedent: 2, pseudo: "Alice", points: 2500 },
      { rang: 2, rangPrecedent: 3, pseudo: "Chloé", points: 2000 },
      { rang: 3, rangPrecedent: 1, pseudo: "Bob", points: 1800 },
    ])
  })

  it("n'a pas de rang précédent après une seule question", () => {
    const lignes = classer(donnees([rep(1, ALICE.idParticipation, [500])], 1))

    expect(lignes.map((l) => l.rangPrecedent)).toEqual([null, null, null])
  })

  it("départage les ex æquo au temps cumulé (sans réponse : toute la durée)", () => {
    const lignes = classer(
      donnees([
        // Alice : 10 s + 30 s sans réponse ; Bob : 25 s + 25 s ; Chloé : 0 point.
        rep(1, ALICE.idParticipation, [1000, 20_000]),
        rep(1, BOB.idParticipation, [500, 5000]),
        rep(2, BOB.idParticipation, [500, 5000]),
      ]),
    )

    expect(lignes.map((l) => [l.pseudo, l.rang, l.points])).toEqual([
      ["Alice", 1, 1000],
      ["Bob", 2, 1000],
      ["Chloé", 3, 0],
    ])
  })

  it("donne le même rang à une égalité parfaite (1, 2, 2, 4)", () => {
    const lignes = classer({
      ...donnees(
        [
          rep(1, ALICE.idParticipation, [900, 30_000]),
          rep(1, BOB.idParticipation, [500, 10_000]),
          rep(1, CHLOE.idParticipation, [500, 10_000]),
          rep(1, 4, [100, 10_000]),
        ],
        1,
      ),
      participants: [ALICE, BOB, CHLOE, { idParticipation: 4, pseudo: "Dan" }],
    })

    expect(lignes.map((l) => l.rang)).toEqual([1, 2, 2, 4])
  })

  it("ne fait jamais passer le total sous 0 (pénalité)", () => {
    const lignes = classer(
      donnees([
        rep(1, ALICE.idParticipation, [-200]),
        rep(2, ALICE.idParticipation, [300]),
      ]),
    )

    expect(lignes.find((l) => l.pseudo === "Alice")?.points).toBe(300)
  })

  it("compte 0 pour des points de classement absents (réponse à corriger)", () => {
    const lignes = classer(
      donnees([
        { ...rep(1, ALICE.idParticipation, [0]), pointsClassement: null },
      ]),
    )

    expect(lignes.every((l) => l.points === 0)).toBe(true)
  })
})
