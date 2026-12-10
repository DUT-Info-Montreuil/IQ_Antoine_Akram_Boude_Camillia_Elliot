import "@fontsource-variable/montserrat/wght.css"
import clsx from "clsx"
import { Trans, useTranslation } from "react-i18next"
import type { EtatConnexion } from "@razzia/web/features/seance/reprise"
import plume from "@razzia/web/assets/iq/plume.png"

interface Props {
  pseudo: string
  titreCours: string
  /** Pastille à trois états (SCRUM-26). */
  etat: EtatConnexion
}

const PASTILLE: Record<EtatConnexion, { couleur: string; cle: string }> = {
  connecte: { couleur: "bg-iq-citron", cle: "game:seance.connecte" },
  reconnexion: {
    couleur: "bg-iq-or motion-safe:animate-pulse",
    cle: "game:seance.reconnexion",
  },
  horsLigne: { couleur: "bg-iq-saumon", cle: "game:seance.deconnecte" },
}

const POINTS = ["", "[animation-delay:200ms]", "[animation-delay:400ms]"]

/** S2 : l'étudiant attend que l'enseignant ouvre ou lance le quiz (CU 2.2). */
const AttenteSeance = ({ pseudo, titreCours, etat }: Props) => {
  const { t } = useTranslation()
  const pastille = PASTILLE[etat]

  return (
    <div className="fixed inset-0 z-10 overflow-y-auto bg-iq-foret font-iq text-iq-creme antialiased">
      <div className="mx-auto flex min-h-full max-w-md flex-col px-6 py-6">
        <div className="flex items-center justify-between gap-3">
          <p className="truncate text-sm font-semibold text-iq-creme/70">
            {titreCours}
          </p>
          <span
            role="status"
            className="flex shrink-0 items-center gap-2 rounded-full bg-iq-foret-clair px-3 py-1.5 text-sm font-bold"
          >
            <span
              aria-hidden
              className={clsx("size-2.5 rounded-full", pastille.couleur)}
            />
            {t(pastille.cle)}
          </span>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
          <img src={plume} alt="" className="w-44 rounded-[2.5rem]" />
          <h1 className="mt-8 text-3xl font-extrabold">
            <Trans
              i18nKey="game:seance.cestParti"
              values={{ pseudo }}
              components={{ pseudo: <span className="text-iq-citron" /> }}
            />
          </h1>
          <p className="mt-4 text-iq-creme/80">
            {t("game:seance.attenteAide")}
          </p>
          <div aria-hidden className="mt-6 flex gap-2">
            {POINTS.map((delai) => (
              <span
                key={delai}
                className={clsx(
                  "size-3 rounded-full bg-iq-citron motion-safe:animate-pulse",
                  delai,
                )}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default AttenteSeance
