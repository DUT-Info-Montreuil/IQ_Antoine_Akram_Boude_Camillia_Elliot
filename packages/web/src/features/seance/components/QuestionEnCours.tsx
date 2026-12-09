import "@fontsource-variable/montserrat/wght.css"
import { useQuery } from "@tanstack/react-query"
import { ArrowRight, Square } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import type { QuestionMedia as Media } from "@razzia/common/types/game"
import { EVENTS } from "@razzia/common/constants"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import { coursQuery } from "@razzia/web/features/cours/queries"
import { bouton } from "@razzia/web/features/cours/ui"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { quizQuery } from "@razzia/web/features/quiz/queries"
import {
  type ContexteSeance,
  formaterCode,
} from "@razzia/web/features/seance/contexte"
import {
  useNumeroQuestion,
  useTempsRestant,
} from "@razzia/web/features/seance/hooks/useQuestionEnCours"
import {
  couleurProposition,
  lettre,
  type Phase,
  partRestante,
} from "@razzia/web/features/seance/question"

const RAYON = 52
const CIRCONFERENCE = 2 * Math.PI * RAYON

interface Props {
  phase: Phase
  question: string
  propositions: string[]
  media?: Media
  /** Délai de lecture (lecture) ou durée de la question (réponse), en secondes. */
  duree: number
  totalJoueurs: number
  inviteCode: string
  contexte: ContexteSeance
  onClore: () => void
  /** Mode AUCUN : après la clôture, ouvre la question suivante (ou termine). */
  onSuivante: () => void
}

/** Minuteur rond, calé sur le serveur (maquette E5). */
const Minuteur = ({ restant, duree }: { restant: number; duree: number }) => {
  const { t } = useTranslation()

  return (
    <div
      role="timer"
      aria-label={t("manager:seance.tempsRestant", { secondes: restant })}
      className="relative grid size-32 shrink-0 place-items-center"
    >
      <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90">
        <circle
          cx="60"
          cy="60"
          r={RAYON}
          className="fill-iq-foret-clair stroke-iq-foret-clair"
          strokeWidth="10"
        />
        <circle
          cx="60"
          cy="60"
          r={RAYON}
          fill="none"
          className="stroke-iq-citron transition-[stroke-dashoffset] duration-1000 ease-linear"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={CIRCONFERENCE}
          strokeDashoffset={CIRCONFERENCE * (1 - partRestante(restant, duree))}
        />
      </svg>
      <span className="relative text-5xl font-extrabold">{restant}</span>
    </div>
  )
}

/** E5 « Question en cours » au projecteur (CU 2.1, SCRUM-27). */
const QuestionEnCours = ({
  phase,
  question,
  propositions,
  media,
  duree,
  totalJoueurs,
  inviteCode,
  contexte,
  onClore,
  onSuivante,
}: Props) => {
  const { t, i18n } = useTranslation()
  const restant = useTempsRestant(phase, duree)
  const numero = useNumeroQuestion()
  const [nbReponses, setNbReponses] = useState(0)
  const [cloture, setCloture] = useState(false)
  const [close, setClose] = useState(false)
  const [envoye, setEnvoye] = useState(false)

  const cours = useQuery({
    ...coursQuery(contexte.cours ?? 0),
    enabled: Boolean(contexte.cours),
  })
  const quiz = useQuery({
    ...quizQuery(contexte.quiz ?? 0),
    enabled: Boolean(contexte.quiz),
  })

  useEvent(EVENTS.GAME.PLAYER_ANSWER, setNbReponses)
  useEvent(EVENTS.GAME.QUESTION_CLOSED, () => setClose(true))

  // SCRUM-33 : en mode AUCUN, le moteur n'envoie aucun résultat à l'enseignant.
  const enchainer = close && quiz.data?.modeAffichage === "AUCUN"
  const derniere = numero !== null && numero.current >= numero.total

  // Seuls les QCM sont joués en séance, dans l'ordre du quiz.
  const pointsMax = numero
    ? quiz.data?.questions
        .filter((q) => q.type === "QCM")
        .at(numero.current - 1)?.pointsMax
    : undefined
  const surtitre = [
    numero &&
      t("manager:seance.questionNumero", {
        numero: numero.current,
        total: numero.total,
      }),
    pointsMax !== undefined &&
      t("manager:seance.points", {
        points: pointsMax.toLocaleString(i18n.language),
      }),
  ]
    .filter(Boolean)
    .join(" · ")
  const piedDePage = [
    cours.data?.codeRessource,
    quiz.data?.titre,
    t("manager:seance.minuteurServeur"),
  ]
    .filter(Boolean)
    .join(" · ")

  const clore = () => {
    setCloture(true)
    onClore()
  }

  const suivante = () => {
    setEnvoye(true)
    onSuivante()
    // Un clic pendant l'enregistrement de la clôture est ignoré par le moteur :
    // le bouton revient si l'écran n'a pas changé.
    setTimeout(() => setEnvoye(false), 2000)
  }

  return (
    <div className="fixed inset-0 z-10 flex flex-col overflow-y-auto bg-iq-foret bg-[radial-gradient(rgb(255_255_255/0.05)_1px,transparent_1px)] bg-size-[22px_22px] font-iq text-iq-creme antialiased">
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-10 pt-10 pb-8">
        <header className="flex items-start justify-between gap-8">
          <div>
            <p className="text-lg font-extrabold tracking-[0.15em] text-iq-citron uppercase">
              {surtitre}
            </p>
            <p className="mt-1 text-iq-creme/80">
              {t("manager:seance.rejoindreRetard")}{" "}
              <strong className="text-iq-creme">{window.location.host}</strong>
              {" · "}
              {t("manager:seance.codeCourt")}{" "}
              <strong className="text-iq-creme">
                {formaterCode(inviteCode)}
              </strong>
            </p>
          </div>

          <div className="flex items-center gap-6">
            {phase === "reponse" && (
              <div className="w-60">
                <p className="text-right font-bold">
                  <span className="text-4xl font-extrabold text-iq-citron">
                    {nbReponses}
                  </span>{" "}
                  {t("manager:seance.reponsesRecues", { total: totalJoueurs })}
                </p>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-iq-foret-clair">
                  <div
                    className="h-full rounded-full bg-iq-citron transition-[width]"
                    style={{
                      width: `${partRestante(nbReponses, totalJoueurs) * 100}%`,
                    }}
                  />
                </div>
              </div>
            )}
            <Minuteur restant={restant} duree={duree} />
          </div>
        </header>

        <div className="mt-10 rounded-3xl bg-iq-creme px-10 py-8 text-center text-iq-foret shadow-[0_8px_0_rgb(0_0_0/0.25)]">
          <h1 className="text-4xl leading-tight font-extrabold lg:text-5xl">
            {question}
          </h1>
        </div>

        {media && (
          <div className="mt-6 flex justify-center">
            <QuestionMedia media={media} alt={question} />
          </div>
        )}

        {phase === "reponse" ? (
          <ul className="mt-8 grid grid-cols-2 gap-5">
            {propositions.map((proposition, indice) => {
              const couleur = couleurProposition(indice)

              return (
                <li
                  key={indice}
                  className={`flex items-center gap-5 rounded-2xl px-6 py-5 text-3xl font-extrabold ${couleur.fond} ${couleur.ombre} ${couleur.texte}`}
                >
                  <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-black/15">
                    {lettre(indice)}
                  </span>
                  {proposition}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-12 text-center text-2xl font-bold text-iq-citron">
            {t("manager:seance.lectureEnCours", { secondes: restant })}
          </p>
        )}
      </main>

      <footer className="sticky bottom-0 flex items-center justify-between gap-6 bg-black/30 px-10 py-4">
        <p className="text-sm text-iq-creme/70">{piedDePage}</p>
        {enchainer ? (
          <button
            type="button"
            onClick={suivante}
            disabled={envoye}
            className={`${bouton.base} bg-iq-citron px-6 py-3 text-iq-foret shadow-[0_4px_0_#8fa65a] hover:brightness-105`}
          >
            {t(
              derniere
                ? "manager:seance.terminerQuiz"
                : "manager:seance.questionSuivante",
            )}
            <ArrowRight className="size-4" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            onClick={clore}
            disabled={phase !== "reponse" || cloture || close}
            className={`${bouton.base} bg-iq-creme px-6 py-3 text-iq-foret shadow-[0_4px_0_#b9b49c] hover:brightness-105`}
          >
            <Square className="size-4 fill-current" aria-hidden />
            {t("manager:seance.cloreQuestion")}
          </button>
        )}
      </footer>
    </div>
  )
}

export default QuestionEnCours
