import "@fontsource-variable/montserrat/wght.css"
import { Check } from "lucide-react"
import { useTranslation } from "react-i18next"
import plume from "@razzia/web/assets/iq/plume.png"
import { useNumeroQuestion } from "@razzia/web/features/seance/hooks/useQuestionEnCours"

const POINTS = ["", "[animation-delay:200ms]", "[animation-delay:400ms]"]

/**
 * Après « Valider », et à la reprise d'un étudiant qui a déjà répondu
 * (WAIT game:waitingForAnswers, SCRUM-26) : la réponse est enregistrée et ne
 * peut plus être modifiée. Remplace l'écran d'attente Razzia en séance.
 */
const ReponseEnvoyee = () => {
  const { t } = useTranslation()
  const numero = useNumeroQuestion()

  return (
    <div className="fixed inset-0 z-10 overflow-y-auto bg-iq-fond font-iq text-iq-texte antialiased">
      <div className="mx-auto flex min-h-full max-w-md flex-col px-6 py-6">
        <p className="font-bold">
          {numero &&
            t("game:seance.questionNumero", {
              numero: numero.current,
              total: numero.total,
            })}
        </p>
        <div
          role="status"
          className="flex flex-1 flex-col items-center justify-center py-10 text-center"
        >
          <span className="grid size-24 place-items-center rounded-full bg-iq-citron shadow-[0_6px_0_#9fb866]">
            <Check
              className="size-12 text-iq-foret"
              strokeWidth={3}
              aria-hidden
            />
          </span>
          <h1 className="mt-8 text-3xl font-extrabold">
            {t("game:seance.reponseEnvoyee")}
          </h1>
          <p className="mt-4 text-iq-gris">
            {t("game:seance.reponseEnvoyeeAide")}
          </p>
        </div>
      </div>
    </div>
  )
}

/** Reprise après un rechargement, en attendant l'état du serveur (SCRUM-26). */
export const RepriseEnCours = () => {
  const { t } = useTranslation()

  return (
    <div
      role="status"
      className="fixed inset-0 z-10 flex flex-col items-center justify-center gap-6 bg-iq-foret px-6 text-center font-iq text-iq-creme antialiased"
    >
      <img src={plume} alt="" className="w-36 rounded-[2.5rem]" />
      <p className="text-2xl font-extrabold">{t("game:seance.reprise")}</p>
      <div aria-hidden className="flex gap-2">
        {POINTS.map((delai) => (
          <span
            key={delai}
            className={`size-3 rounded-full bg-iq-citron motion-safe:animate-pulse ${delai}`}
          />
        ))}
      </div>
    </div>
  )
}

export default ReponseEnvoyee
