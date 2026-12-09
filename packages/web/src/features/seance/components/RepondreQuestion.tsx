import "@fontsource-variable/montserrat/wght.css"
import clsx from "clsx"
import { Check, Timer } from "lucide-react"
import { useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import type { QuestionMedia as Media } from "@razzia/common/types/game"
import { EVENTS } from "@razzia/common/constants"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import { bouton } from "@razzia/web/features/cours/ui"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import {
  useNumeroQuestion,
  useTempsRestant,
} from "@razzia/web/features/seance/hooks/useQuestionEnCours"
import {
  basculer,
  couleurProposition,
  lettre,
  type Phase,
  partRestante,
} from "@razzia/web/features/seance/question"

// Refus définitifs (SCRUM-28), après lesquels on ne peut pas renvoyer.
const REFUS_DEFINITIFS = new Set([
  "errors:reponse.tempsEcoule",
  "errors:reponse.dejaEnregistree",
])

interface Props {
  phase: Phase
  question: string
  propositions: string[]
  media?: Media
  /** Délai de lecture (lecture) ou durée de la question (réponse), en secondes. */
  duree: number
}

/** S3 « Répondre » sur le téléphone de l'étudiant (CU 2.3, SCRUM-27). */
const RepondreQuestion = ({
  phase,
  question,
  propositions,
  media,
  duree,
}: Props) => {
  const { socket } = useSocket()
  const { gameId } = usePlayerStore()
  const { t } = useTranslation()
  const restant = useTempsRestant(phase, duree)
  const numero = useNumeroQuestion()
  const [selection, setSelection] = useState<number[]>([])
  // La réponse est écrite en base avant l'accusé WAIT : on bloque dès l'envoi.
  const [envoyee, setEnvoyee] = useState(false)

  // GameWrapper, qui affiche ces refus chez Razzia, n'est pas affiché ici.
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (cle) => {
    toast.error(t(cle))

    if (!REFUS_DEFINITIFS.has(cle)) {
      setEnvoyee(false)
    }
  })

  const valider = () => {
    if (!gameId || envoyee || selection.length === 0) {
      return
    }

    setEnvoyee(true)
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: { answerKeys: selection },
    })
  }

  return (
    <div className="fixed inset-0 z-10 overflow-y-auto bg-iq-fond font-iq text-iq-texte antialiased">
      <div className="mx-auto flex min-h-full max-w-md flex-col px-6 py-6">
        <div className="flex items-center justify-between gap-3">
          <p className="font-bold">
            {numero &&
              t("game:seance.questionNumero", {
                numero: numero.current,
                total: numero.total,
              })}
          </p>
          <span
            role="timer"
            className="flex items-center gap-1.5 rounded-full bg-iq-foret px-3 py-1.5 font-extrabold text-iq-citron"
          >
            <Timer className="size-4" aria-hidden />
            {t("game:seance.secondes", { secondes: restant })}
          </span>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-iq-bordure">
          <div
            className="h-full rounded-full bg-iq-olive transition-[width] duration-1000 ease-linear"
            style={{ width: `${partRestante(restant, duree) * 100}%` }}
          />
        </div>

        <h1 className="mt-6 text-2xl leading-snug font-extrabold">
          {question}
        </h1>

        {media && (
          <div className="mt-4 flex justify-center">
            <QuestionMedia media={media} alt={question} />
          </div>
        )}

        {phase === "lecture" ? (
          <p className="mt-10 text-center text-lg font-bold text-iq-olive">
            {t("game:seance.reponsesDans", { secondes: restant })}
          </p>
        ) : (
          <ul className="mt-6 flex flex-col gap-3">
            {propositions.map((proposition, indice) => {
              const cochee = selection.includes(indice)
              const couleur = couleurProposition(indice)

              return (
                <li key={indice}>
                  <button
                    type="button"
                    aria-pressed={cochee}
                    disabled={envoyee}
                    onClick={() => setSelection((s) => basculer(s, indice))}
                    className={clsx(
                      "flex w-full items-center gap-4 rounded-2xl border-[3px] bg-white p-3 text-left font-bold transition-transform active:translate-y-px disabled:opacity-60",
                      cochee
                        ? "border-iq-foret shadow-[0_5px_0_var(--color-iq-foret)]"
                        : "border-iq-bordure shadow-[0_5px_0_var(--color-iq-bordure)]",
                    )}
                  >
                    <span
                      className={`grid size-12 shrink-0 place-items-center rounded-xl text-xl font-extrabold ${couleur.fond} ${couleur.texte}`}
                    >
                      {lettre(indice)}
                    </span>
                    <span className="flex-1">{proposition}</span>
                    {cochee && (
                      <span className="grid size-7 place-items-center rounded-full bg-iq-citron">
                        <Check className="size-4" aria-hidden />
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        <div className="mt-auto pt-8">
          <button
            type="button"
            onClick={valider}
            disabled={phase !== "reponse" || envoyee || selection.length === 0}
            className={`${bouton.principal} w-full text-lg`}
          >
            {t("game:seance.valider")}
          </button>
          <p className="mt-3 text-center text-sm text-iq-gris">
            {t("game:seance.uneSeuleReponse")}
          </p>
        </div>
      </div>
    </div>
  )
}

export default RepondreQuestion
