import { describe, expect, it } from "vitest"
import { type SeanceEnCours, sousVerrou } from "@razzia/socket/services/seance"

const seance = () => ({ verrou: Promise.resolve() }) as SeanceEnCours

describe("sousVerrou (CU 2.2, inscriptions une par une)", () => {
  it("attend la fin de l'inscription en cours avant de lancer la suivante", async () => {
    const enCours = seance()
    const ordre: string[] = []
    let finirPremiere: () => void = () => undefined

    const premiere = sousVerrou(enCours, async () => {
      ordre.push("début 1")
      await new Promise<void>((resolve) => {
        finirPremiere = resolve
      })
      ordre.push("fin 1")
    })
    const seconde = sousVerrou(enCours, () => {
      ordre.push("début 2")

      return Promise.resolve()
    })

    await Promise.resolve()
    await Promise.resolve()

    expect(ordre).toEqual(["début 1"])

    finirPremiere()
    await Promise.all([premiere, seconde])

    expect(ordre).toEqual(["début 1", "fin 1", "début 2"])
  })

  it("ne bloque pas la séance après une inscription en échec", async () => {
    const enCours = seance()
    const echec = sousVerrou(enCours, () => Promise.reject(new Error("409")))

    await expect(echec).rejects.toThrow("409")
    await expect(
      sousVerrou(enCours, () => Promise.resolve("ok")),
    ).resolves.toBe("ok")
  })
})
