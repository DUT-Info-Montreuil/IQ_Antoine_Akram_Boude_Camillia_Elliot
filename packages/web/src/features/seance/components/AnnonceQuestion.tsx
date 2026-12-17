import "@fontsource-variable/montserrat/wght.css"
import clsx from "clsx"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { EVENTS } from "@razzia/common/constants"
import plume from "@razzia/web/assets/iq/plume.png"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { useNumeroQuestion } from "@razzia/web/features/seance/hooks/useQuestionEnCours"

interface Props {
  /** Titre du quiz au début (SHOW_START), sinon numéro de la question (SHOW_PREPARED). */
  titreQuiz?: string
  numero?: number
  /** Projecteur (fond forêt) ou téléphone (fond crème). */
  projecteur?: boolean
}

/** Annonce avant la question, en séance (remplace les écrans Razzia SHOW_START et SHOW_PREPARED). */
const AnnonceQuestion = ({ titreQuiz, numero, projecteur }: Props) => {
  const { t } = useTranslation()
  const questions = useNumeroQuestion()
  const [decompte, setDecompte] = useState<number | null>(null)

  // Décompte 3, 2, 1 envoyé par le serveur avant la première question.
  useEvent(EVENTS.GAME.COOLDOWN, setDecompte)

  const titre =
    numero === undefined
      ? titreQuiz
      : t("game:seance.questionNumero", {
          numero,
          total: questions?.total ?? "…",
        })

  return (
    <div
      className={clsx(
        "fixed inset-0 z-10 flex flex-col items-center justify-center gap-8 px-6 text-center font-iq antialiased",
        projecteur
          ? "bg-iq-foret bg-[radial-gradient(rgb(255_255_255/0.05)_1px,transparent_1px)] bg-size-[22px_22px] text-iq-creme"
          : "bg-iq-fond text-iq-texte",
      )}
    >
      <img
        src={plume}
        alt=""
        className={clsx("rounded-[2.5rem]", projecteur ? "w-52" : "w-36")}
      />
      <p
        className={clsx(
          "font-extrabold tracking-[0.15em] uppercase",
          projecteur ? "text-xl text-iq-citron" : "text-iq-olive",
        )}
      >
        {numero === undefined
          ? t("game:seance.quizCommence")
          : t("game:seance.preparezVous")}
      </p>
      <h1
        className={clsx(
          "max-w-4xl leading-tight font-extrabold",
          projecteur ? "text-6xl" : "text-4xl",
        )}
      >
        {titre}
      </h1>
      {numero === undefined && decompte !== null && decompte > 0 && (
        <span
          role="timer"
          key={decompte}
          className={clsx(
            "grid place-items-center rounded-full font-extrabold motion-safe:animate-pulse",
            projecteur
              ? "size-28 bg-iq-citron text-5xl text-iq-foret"
              : "size-20 bg-iq-foret text-4xl text-iq-citron",
          )}
        >
          {decompte}
        </span>
      )}
    </div>
  )
}

export default AnnonceQuestion
