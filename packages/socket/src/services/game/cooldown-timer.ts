import type { Server } from "@razzia/common/types/game/socket"
import { EVENTS, NO_TIME_LIMIT } from "@razzia/common/constants"
import { SECOND_MS } from "@razzia/socket/utils/sleep"

export class CooldownTimer {
  private readonly io: Server
  private readonly gameId: string
  private active = false
  // IQ (SCRUM-31) : termine le compte à rebours en cours, sans attendre le tick suivant.
  private stop: (() => void) | null = null

  constructor(io: Server, gameId: string) {
    this.io = io
    this.gameId = gameId
  }

  start(seconds: number): Promise<void> {
    if (this.active) {
      return Promise.resolve()
    }

    this.active = true

    let count = seconds - 1

    return new Promise<void>((resolve) => {
      const interval = setInterval(() => {
        if (seconds === NO_TIME_LIMIT) {
          return
        }

        if (count <= 0) {
          this.finish()

          return
        }

        this.io.to(this.gameId).emit(EVENTS.GAME.COOLDOWN, count)
        count -= 1
      }, SECOND_MS)

      this.stop = () => {
        clearInterval(interval)
        resolve()
      }
    })
  }

  abort() {
    this.finish()
  }

  private finish() {
    const { stop } = this

    this.active = false
    this.stop = null
    stop?.()
  }
}
