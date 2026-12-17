import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { attendreAuPlus } from "@razzia/socket/utils/attente"

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("attendreAuPlus", () => {
  it("rend la main dès que tout est terminé, échecs compris", async () => {
    const attente = attendreAuPlus(
      [Promise.resolve(1), Promise.reject(new Error("base"))],
      5000,
    )

    await expect(attente).resolves.toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("rend la main sans attendre au-delà du délai", async () => {
    const jamais = new Promise<never>(() => {
      // Écriture bloquée : ne se termine jamais.
    })
    const attente = attendreAuPlus([jamais], 5000)
    let fini = false

    void attente.then(() => {
      fini = true
    })
    await vi.advanceTimersByTimeAsync(4999)

    expect(fini).toBe(false)

    await vi.advanceTimersByTimeAsync(1)

    await expect(attente).resolves.toBe(false)
  })

  it("rend la main tout de suite sans promesse", async () => {
    await expect(attendreAuPlus([], 5000)).resolves.toBe(true)
  })
})
