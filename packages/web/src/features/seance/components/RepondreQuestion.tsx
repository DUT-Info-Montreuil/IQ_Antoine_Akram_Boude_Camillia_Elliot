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
import { useEtatConnexion } from "@razzia/web/features/seance/hooks/useEtatConnexion"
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

const DEJA_ENREGISTREE = "errors:reponse.dejaEnregistree"

interface Props {
  phase: Phase
  question: string
  propositions: string[]
  media?: Media
  /** Délai de lecture (lecture) ou durée de la question (réponse), en secondes. */
  duree: number
  /**
   * Réponse déjà enregistrée par le serveur (SCRUM-26), quand il la renverra
   * à la reprise : propositions cochées et boutons bloqués.
   */
  reponseEnvoyee?: number[]
  /** Propositions envoyées, gardées pour l'écran de résultat S4 (SCRUM-36). */
  onEnvoi?: (choix: number[]) => void
}

/** S3 « Répondre » sur le téléphone de l'étudiant (CU 2.3, SCRUM-27). */
const RepondreQuestion = ({
  phase,
  question,
  propositions,
  media,
  duree,
  reponseEnvoyee,
  onEnvoi,
}: Props) => {
  const { socket, isConnected } = useSocket()
  const etat = useEtatConnexion()
  const { gameId } = usePlayerStore()
  const { t } = useTranslation()
  const restant = useTempsRestant(phase, duree)
  const numero = useNumeroQuestion()
  const [selection, setSelection] = useState<number[]>(reponseEnvoyee ?? [])
  // La réponse est écrite en base avant l'accusé WAIT : on bloque dès l'envoi.
  const [envoyee, setEnvoyee] = useState(Boolean(reponseEnvoyee))
  // Refus définitif, affiché sous les boutons bloqués (pas seulement en toast).
  const [refus, setRefus] = useState<string | null>(
    reponseEnvoyee ? DEJA_ENREGISTREE : null,
  )
  // SCRUM-26 : socket.io garderait l'envoi pour la nouvelle connexion, où le
  // joueur n'est pas encore repris (refus nonInscrit). On bloque tout de suite.
  const coupe = !isConnected || etat !== "connecte"

  // GameWrapper, qui affiche ces refus chez Razzia, n'est pas affiché ici.
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (cle) => {
    toast.error(t(cle))

    if (REFUS_DEFINITIFS.has(cle)) {
      setRefus(cle)

      return
    }

    setEnvoyee(false)
  })

  const valider = () => {
    if (!gameId || envoyee || coupe || selection.length === 0) {
      return
    }

    setEnvoyee(true)
    onEnvoi?.(selection)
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
                    disabled={envoyee || coupe}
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
            disabled={
              phase !== "reponse" || envoyee || coupe || selection.length === 0
            }
            className={`${bouton.principal} w-full text-lg`}
          >
            {t(coupe ? "game:seance.reconnexion" : "game:seance.valider")}
          </button>
          {refus ? (
            <p
              role="alert"
              className="mt-3 rounded-xl bg-iq-citron/60 px-4 py-2 text-center text-sm font-bold text-iq-foret"
            >
              {refus === DEJA_ENREGISTREE
                ? t("game:seance.reponseDejaEnregistree")
                : t(refus)}
            </p>
          ) : (
            <p className="mt-3 text-center text-sm text-iq-gris">
              {t("game:seance.uneSeuleReponse")}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

export default RepondreQuestion
