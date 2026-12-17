/**
 * IQ (CU 2.2, cas 2b) : compteur à fenêtre fixe par clé (adresse IP), en
 * mémoire. Un seul serveur Node.js sert les séances (dossier, § charge).
 */
export class Limiteur {
  private readonly maximum: number
  private readonly fenetreMs: number
  private readonly compteurs = new Map<string, { nb: number; fin: number }>()

  constructor(maximum: number, fenetreMs: number) {
    this.maximum = maximum
    this.fenetreMs = fenetreMs
  }

  /** Vrai si la clé a déjà atteint le maximum dans la fenêtre en cours. */
  estBloque(cle: string): boolean {
    const compteur = this.compteurs.get(cle)

    return compteur !== undefined && compteur.fin > Date.now()
      ? compteur.nb >= this.maximum
      : false
  }

  compter(cle: string): void {
    const maintenant = Date.now()

    for (const [autre, { fin }] of this.compteurs) {
      if (fin <= maintenant) {
        this.compteurs.delete(autre)
      }
    }

    const compteur = this.compteurs.get(cle)

    if (compteur) {
      compteur.nb += 1

      return
    }

    this.compteurs.set(cle, { nb: 1, fin: maintenant + this.fenetreMs })
  }

  vider(): void {
    this.compteurs.clear()
  }
}
