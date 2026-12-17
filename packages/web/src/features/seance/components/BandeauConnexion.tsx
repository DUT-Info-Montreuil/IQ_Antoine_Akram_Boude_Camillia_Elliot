import "@fontsource-variable/montserrat/wght.css"
import clsx from "clsx"
import { LoaderCircle, WifiOff } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useEtatConnexion } from "@razzia/web/features/seance/hooks/useEtatConnexion"

interface Props {
  /** Projecteur : texte plus grand, lisible depuis le fond de la salle. */
  projecteur?: boolean
}

/**
 * Bandeau « reconnexion en cours » (SCRUM-26) fixé en haut des écrans de
 * séance. Il n'apparaît qu'après DELAI_ALERTE_MS de coupure et ne décale pas
 * la mise en page.
 */
const BandeauConnexion = ({ projecteur }: Props) => {
  const etat = useEtatConnexion()
  const { t } = useTranslation()

  const horsLigne = etat === "horsLigne"
  const Icone = horsLigne ? WifiOff : LoaderCircle

  // La zone role="status" reste montée (annonce fiable par les lecteurs
  // d'écran) : connectée, elle est vide et invisible.
  return (
    <div
      role="status"
      aria-live="polite"
      className={clsx(
        etat === "connecte"
          ? "sr-only"
          : "fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 px-4 text-center font-iq font-bold text-iq-foret antialiased shadow-md",
        etat !== "connecte" && (horsLigne ? "bg-iq-saumon" : "bg-iq-or"),
        etat !== "connecte" && (projecteur ? "py-3 text-xl" : "py-2 text-sm"),
      )}
    >
      {etat !== "connecte" && (
        <>
          <Icone
            aria-hidden
            className={clsx(
              "shrink-0",
              projecteur ? "size-6" : "size-4",
              !horsLigne && "motion-safe:animate-spin",
            )}
          />
          <span>
            {t(
              horsLigne
                ? "game:seance.horsLigneAide"
                : "game:seance.reconnexion",
            )}
          </span>
        </>
      )}
    </div>
  )
}

export default BandeauConnexion
