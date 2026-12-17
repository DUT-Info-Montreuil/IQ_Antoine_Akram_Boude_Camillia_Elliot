import { describe, expect, it } from "vitest"
import {
  DELAI_ALERTE_MS,
  delaiEssai,
  erreurDefinitive,
  estReponseEnvoyee,
  etatConnexion,
  issueReset,
  retourSurSeance,
  secondesAffichees,
} from "@razzia/web/features/seance/reprise"
import { ApiError } from "@razzia/web/lib/api"

const seance = { idSeance: 3, titreCours: "R5.01", code: "482913", pseudo: "A" }

describe("issueReset (rechargement entre deux quiz)", () => {
  it("renvoie sur S2 quand la partie est fermée et la séance gardée", () => {
    for (const cle of [
      "errors:game.notFound",
      "errors:game.expired",
      "errors:game.managerDisconnected",
    ]) {
      expect(issueReset(cle, seance)).toBe("seance")
    }
  })

  it("renvoie à l'accueil sans séance gardée", () => {
    expect(issueReset("errors:game.notFound", null)).toBe("accueil")
  })

  it("renvoie à l'accueil pour les refus définitifs", () => {
    for (const cle of [
      "errors:seance.terminee",
      "errors:seance.ticketDejaUtilise",
      "errors:auth.unauthorized",
      "errors:game.kickedByManager",
    ]) {
      expect(issueReset(cle, seance)).toBe("accueil")
    }
  })
})

describe("issueReset (cas limites)", () => {
  it("renvoie à l'accueil pour une clé inconnue ou vide", () => {
    expect(issueReset("errors:inconnue", seance)).toBe("accueil")
    expect(issueReset("", seance)).toBe("accueil")
  })

  it("ne tolère pas une clé de partie fermée sans séance, même vide", () => {
    expect(issueReset("errors:game.expired", null)).toBe("accueil")
    expect(issueReset("errors:game.managerDisconnected", null)).toBe("accueil")
  })
})

describe("etatConnexion", () => {
  it("reste connecté pendant une coupure courte", () => {
    expect(
      etatConnexion({
        connecte: false,
        enLigne: true,
        coupeDepuisMs: DELAI_ALERTE_MS - 1,
      }),
    ).toBe("connecte")
  })

  it("signale la reconnexion à partir de 1,5 s", () => {
    expect(
      etatConnexion({
        connecte: false,
        enLigne: true,
        coupeDepuisMs: DELAI_ALERTE_MS,
      }),
    ).toBe("reconnexion")
  })

  it("est connecté quand la socket l'est", () => {
    expect(
      etatConnexion({ connecte: true, enLigne: true, coupeDepuisMs: 0 }),
    ).toBe("connecte")
  })

  it("est hors ligne dès que le navigateur l'est", () => {
    expect(
      etatConnexion({ connecte: true, enLigne: false, coupeDepuisMs: 0 }),
    ).toBe("horsLigne")
  })
})

describe("etatConnexion (cas limites)", () => {
  it("est hors ligne même après une longue coupure de la socket", () => {
    expect(
      etatConnexion({ connecte: false, enLigne: false, coupeDepuisMs: 60_000 }),
    ).toBe("horsLigne")
  })

  it("est hors ligne quand le navigateur l'est et la socket aussi, dès 0 ms", () => {
    expect(
      etatConnexion({ connecte: false, enLigne: false, coupeDepuisMs: 0 }),
    ).toBe("horsLigne")
  })

  it("reste connecté si la socket l'est, quelle que soit la durée passée", () => {
    expect(
      etatConnexion({ connecte: true, enLigne: true, coupeDepuisMs: 99_999 }),
    ).toBe("connecte")
  })

  it("signale la reconnexion pour une très longue coupure en ligne", () => {
    expect(
      etatConnexion({ connecte: false, enLigne: true, coupeDepuisMs: 45_000 }),
    ).toBe("reconnexion")
  })

  it("fixe le seuil d'alerte à 1,5 s", () => {
    expect(DELAI_ALERTE_MS).toBe(1500)
  })
})

describe("secondesAffichees", () => {
  it("décompte à partir de la dernière valeur du serveur", () => {
    expect(
      secondesAffichees({ serveur: 20, recuA: 1000, maintenant: 3500 }),
    ).toBe(18)
  })

  it("ne descend jamais sous 0", () => {
    expect(
      secondesAffichees({ serveur: 2, recuA: 0, maintenant: 10_000 }),
    ).toBe(0)
  })

  it("ne compte pas un instant antérieur à la réception", () => {
    expect(
      secondesAffichees({ serveur: 9, recuA: 5000, maintenant: 3000 }),
    ).toBe(9)
  })

  it("donne la valeur du serveur dès qu'elle arrive", () => {
    expect(
      secondesAffichees({ serveur: 12, recuA: 5000, maintenant: 5000 }),
    ).toBe(12)
  })
})

describe("secondesAffichees (cas limites)", () => {
  it("garde la valeur du serveur tant qu'une seconde n'est pas écoulée", () => {
    expect(secondesAffichees({ serveur: 10, recuA: 0, maintenant: 999 })).toBe(
      10,
    )
    expect(secondesAffichees({ serveur: 10, recuA: 0, maintenant: 1000 })).toBe(
      9,
    )
  })

  it("retombe à 0 quand le serveur envoie 0", () => {
    expect(secondesAffichees({ serveur: 0, recuA: 0, maintenant: 5000 })).toBe(
      0,
    )
  })

  it("ne renvoie jamais une valeur négative si le serveur envoie un négatif", () => {
    expect(secondesAffichees({ serveur: -3, recuA: 0, maintenant: 0 })).toBe(0)
  })

  it("décompte une fois par seconde", () => {
    const valeurs = [0, 1000, 2000, 3000].map((maintenant) =>
      secondesAffichees({ serveur: 5, recuA: 0, maintenant }),
    )

    expect(valeurs).toEqual([5, 4, 3, 2])
  })
})

describe("erreurDefinitive (S2)", () => {
  it("quitte la séance pour toute erreur 4xx sauf 408 et 429", () => {
    for (const statut of [400, 401, 403, 404, 409, 410, 422]) {
      expect(erreurDefinitive(new ApiError(statut, "errors:x"))).toBe(true)
    }
  })

  it("réessaie après 408, 429, une erreur serveur ou réseau", () => {
    for (const statut of [408, 429, 500, 503]) {
      expect(erreurDefinitive(new ApiError(statut, "errors:x"))).toBe(false)
    }

    expect(erreurDefinitive(new TypeError("Failed to fetch"))).toBe(false)
  })
})

describe("erreurDefinitive (cas limites)", () => {
  it("traite 401 et 409 comme définitives (retour à l'accueil)", () => {
    expect(
      erreurDefinitive(new ApiError(401, "errors:auth.unauthorized")),
    ).toBe(true)
    expect(
      erreurDefinitive(new ApiError(409, "errors:seance.pseudoPris")),
    ).toBe(true)
  })

  it("borne les 4xx : 308 et 500 ne sont pas définitives", () => {
    expect(erreurDefinitive(new ApiError(308, "errors:x"))).toBe(false)
    expect(erreurDefinitive(new ApiError(400, "errors:x"))).toBe(true)
    expect(erreurDefinitive(new ApiError(451, "errors:x"))).toBe(true)
    expect(erreurDefinitive(new ApiError(500, "errors:x"))).toBe(false)
  })

  it("ignore ce qui n'est pas une ApiError", () => {
    expect(erreurDefinitive({ status: 404 })).toBe(false)
    expect(erreurDefinitive(null)).toBe(false)
    expect(erreurDefinitive(undefined)).toBe(false)
    expect(erreurDefinitive(new Error("boom"))).toBe(false)
  })
})

describe("delaiEssai (S2)", () => {
  it("double le délai à chaque échec, jusqu'à 12 s", () => {
    expect([1, 2, 3, 4, 10].map(delaiEssai)).toEqual([
      3000, 6000, 12_000, 12_000, 12_000,
    ])
  })

  it("ne descend jamais sous 3 s", () => {
    expect(delaiEssai(0)).toBe(3000)
  })
})

describe("delaiEssai (cas limites)", () => {
  it("reste croissant puis plafonné, sans dépasser 12 s", () => {
    const delais = [1, 2, 3, 4, 5, 6].map(delaiEssai)

    expect(delais).toEqual([3000, 6000, 12_000, 12_000, 12_000, 12_000])
    expect(Math.max(...delais)).toBe(12_000)
  })

  it("reste fini pour un très grand nombre d'échecs", () => {
    expect(delaiEssai(1000)).toBe(12_000)
  })

  it("donne 3 s pour une valeur négative", () => {
    expect(delaiEssai(-5)).toBe(3000)
  })
})

describe("estReponseEnvoyee", () => {
  it("reconnaît l'attente des autres réponses", () => {
    expect(
      estReponseEnvoyee({
        name: "WAIT",
        data: { text: "game:waitingForAnswers" },
      }),
    ).toBe(true)
  })

  it("ignore les autres attentes et statuts", () => {
    expect(
      estReponseEnvoyee({
        name: "WAIT",
        data: { text: "game:waitingForPlayers" },
      }),
    ).toBe(false)
    expect(
      estReponseEnvoyee({ name: "SHOW_RESULT", data: { correct: true } }),
    ).toBe(false)
  })
})

describe("estReponseEnvoyee (cas limites)", () => {
  it("refuse un autre statut portant le même texte", () => {
    expect(
      estReponseEnvoyee({
        name: "SHOW_RESULT",
        data: { text: "game:waitingForAnswers" },
      }),
    ).toBe(false)
  })

  it("ne plante pas quand data est nul, absent ou sans texte", () => {
    expect(estReponseEnvoyee({ name: "WAIT", data: null })).toBe(false)
    expect(estReponseEnvoyee({ name: "WAIT", data: undefined })).toBe(false)
    expect(estReponseEnvoyee({ name: "WAIT", data: {} })).toBe(false)
  })
})

describe("retourSurSeance (player:seanceJoined sur /party)", () => {
  const enQuestion = { name: "SELECT_ANSWER", data: {} }

  it("retourne sur S2 sans état dans la partie", () => {
    expect(
      retourSurSeance({
        statut: null,
        repriseEnAttente: false,
        partieFermee: false,
      }),
    ).toBe(true)
  })

  it("retourne sur S2 en réponse à une reprise (socket coupée sans rechargement)", () => {
    expect(
      retourSurSeance({
        statut: enQuestion,
        repriseEnAttente: true,
        partieFermee: false,
      }),
    ).toBe(true)
  })

  it("retourne sur S2 si la partie a été annoncée fermée", () => {
    expect(
      retourSurSeance({
        statut: { name: "FINISHED", data: {} },
        repriseEnAttente: false,
        partieFermee: true,
      }),
    ).toBe(true)
  })

  it("reste sur la partie tant qu'elle existe et qu'aucune reprise n'attend", () => {
    expect(
      retourSurSeance({
        statut: enQuestion,
        repriseEnAttente: false,
        partieFermee: false,
      }),
    ).toBe(false)
  })
})

describe("retourSurSeance (cas limites)", () => {
  const enQuestion = { name: "SELECT_ANSWER", data: {} }

  it("retourne sur S2 quand toutes les conditions sont réunies", () => {
    expect(
      retourSurSeance({
        statut: null,
        repriseEnAttente: true,
        partieFermee: true,
      }),
    ).toBe(true)
  })

  it("ne retire pas un étudiant qui a un état et aucune reprise (garde-fou player:leave)", () => {
    expect(
      retourSurSeance({
        statut: enQuestion,
        repriseEnAttente: false,
        partieFermee: false,
      }),
    ).toBe(false)
  })

  it("retourne sur S2 avec un statut FINISHED et une partie fermée", () => {
    expect(
      retourSurSeance({
        statut: { name: "FINISHED", data: null },
        repriseEnAttente: false,
        partieFermee: true,
      }),
    ).toBe(true)
  })
})
