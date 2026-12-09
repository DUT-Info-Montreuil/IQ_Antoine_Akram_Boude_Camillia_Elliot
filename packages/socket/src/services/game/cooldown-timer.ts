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
    if (seconds === NO_TIME_LIMIT) {
      return this.sansLimite()
    }

    return this.jusqua(Date.now() + seconds * SECOND_MS)
  }

  /**
   * IQ (SCRUM-27) : compte à rebours calé sur une échéance (horloge du serveur).
   * Chaque tick envoie les secondes restantes recalculées depuis l'échéance :
   * le minuteur ne dérive pas, même sur 300 s ou avec un serveur chargé, et
   * finit à l'instant exact de la clôture prévue du lancement en base.
   */
  jusqua(echeance: number): Promise<void> {
    if (this.active) {
      return Promise.resolve()
    }

    this.active = true

    return new Promise<void>((resolve) => {
      let minuteur: NodeJS.Timeout | null = null

      const planifier = () => {
        const restantMs = echeance - Date.now()

        if (restantMs <= 0) {
          this.finish()

          return
        }

        // Prochain passage sous une seconde entière (ou l'échéance elle-même).
        const prochain = Math.ceil(restantMs / SECOND_MS) - 1

        minuteur = setTimeout(
          () => {
            if (prochain > 0) {
              this.io.to(this.gameId).emit(EVENTS.GAME.COOLDOWN, prochain)
            }

            planifier()
          },
          restantMs - prochain * SECOND_MS,
        )
      }

      this.stop = () => {
        if (minuteur) {
          clearTimeout(minuteur)
        }

        resolve()
      }

      planifier()
    })
  }

  abort() {
    this.finish()
  }

  /** Question sans limite de temps (Razzia) : seule une clôture l'arrête. */
  private sansLimite(): Promise<void> {
    if (this.active) {
      return Promise.resolve()
    }

    this.active = true

    return new Promise<void>((resolve) => {
      this.stop = resolve
    })
  }

  private finish() {
    const { stop } = this

    this.active = false
    this.stop = null
    stop?.()
  }
}
