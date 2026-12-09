import "@fontsource-variable/montserrat/wght.css"
import clsx from "clsx"
import { ArrowRight, Check } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import plume from "@razzia/web/assets/iq/plume.png"
import { bouton } from "@razzia/web/features/cours/ui"
import { useNumeroQuestion } from "@razzia/web/features/seance/hooks/useQuestionEnCours"
import {
  couleurProposition,
  lettre,
} from "@razzia/web/features/seance/question"
import {
  pourcentage,
  type Statistiques,
} from "@razzia/web/features/seance/resultat"

interface Props {
  question: string
  propositions: string[]
  statistiques: Statistiques
  connectes: number
  /** Sans statistiques (mode CLASSEMENT), seule la bonne réponse est montrée. */
  avecStatistiques: boolean
  onClassement: () => void
  onSuivante: () => void
}

/** E5b « Bonne réponse et statistiques » au projecteur (CU 2.1, SCRUM-33). */
const ResultatQuestion = ({
  question,
  propositions,
  statistiques,
  connectes,
  avecStatistiques,
  onClassement,
  onSuivante,
}: Props) => {
  const { t } = useTranslation()
  const numero = useNumeroQuestion()
  const [envoye, setEnvoye] = useState(false)
  const { nbReponses, nbCorrectes, bonneReponse, repartition } = statistiques
  // Après la dernière question, le moteur termine le quiz : pas de classement intermédiaire.
  const derniere = numero !== null && numero.current >= numero.total

  const agir = (action: () => void) => () => {
    setEnvoye(true)
    action()
  }

  return (
    <div className="fixed inset-0 z-10 flex flex-col overflow-y-auto bg-iq-foret bg-[radial-gradient(rgb(255_255_255/0.05)_1px,transparent_1px)] bg-size-[22px_22px] font-iq text-iq-creme antialiased">
      <main className="mx-auto flex w-full max-w-7xl flex-1 gap-10 px-10 pt-10 pb-8">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-baseline justify-between gap-6">
            <p className="text-lg font-extrabold tracking-[0.15em] text-iq-citron uppercase">
              {numero &&
                t("manager:seance.resultatsNumero", {
                  numero: numero.current,
                  total: numero.total,
                })}
            </p>
            <p className="text-iq-creme/80">
              {t("manager:seance.reponsesSurConnectes", {
                nb: nbReponses,
                total: connectes,
              })}
            </p>
          </div>

          <h1 className="mt-4 text-4xl leading-tight font-extrabold">
            {question}
          </h1>

          <ul className="mt-8 flex flex-col gap-4">
            {propositions.map((proposition, indice) => {
              const bonne = bonneReponse.includes(indice)
              const part = pourcentage(
                repartition[indice]?.nombre ?? 0,
                nbReponses,
              )
              const couleur = couleurProposition(indice)

              return (
                <li
                  key={indice}
                  className={clsx(
                    "flex items-center gap-5 rounded-2xl px-6 py-4",
                    bonne
                      ? "border-[3px] border-iq-citron bg-iq-foret-clair"
                      : "border-[3px] border-transparent bg-black/20",
                  )}
                >
                  <span
                    className={`grid size-14 shrink-0 place-items-center rounded-xl text-2xl font-extrabold ${couleur.fond} ${couleur.texte}`}
                  >
                    {lettre(indice)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-4">
                      <span className="text-2xl font-extrabold">
                        {proposition}
                      </span>
                      {bonne && (
                        <span className="flex items-center gap-1.5 rounded-full bg-iq-citron px-3 py-1 text-sm font-bold text-iq-foret">
                          <Check className="size-4" aria-hidden />
                          {t("manager:seance.bonneReponse")}
                        </span>
                      )}
                      {avecStatistiques && (
                        <span className="ml-auto text-2xl font-extrabold">
                          {t("manager:seance.pourcentage", { valeur: part })}
                        </span>
                      )}
                    </div>
                    {avecStatistiques && (
                      <div className="mt-3 h-3 overflow-hidden rounded-full bg-white/10">
                        <div
                          className={clsx(
                            "h-full rounded-full",
                            bonne ? "bg-iq-citron" : "bg-iq-sauge",
                          )}
                          style={{ width: `${part}%` }}
                        />
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>

          {avecStatistiques && (
            <p className="mt-6 text-iq-creme/70">
              {t("manager:seance.statistiquesAnonymes")}
            </p>
          )}
        </div>

        <aside className="flex w-72 shrink-0 flex-col items-center justify-center text-center">
          <img src={plume} alt="" className="w-56 rounded-[2.5rem]" />
          {avecStatistiques && nbCorrectes !== null && (
            <>
              <p className="mt-8 text-7xl font-extrabold text-iq-citron">
                {t("manager:seance.pourcentage", {
                  valeur: pourcentage(nbCorrectes, nbReponses),
                })}
              </p>
              <p className="mt-2 text-xl font-bold">
                {t("manager:seance.dansLeMille")}
              </p>
            </>
          )}
        </aside>
      </main>

      <footer className="sticky bottom-0 flex items-center justify-between gap-6 bg-black/30 px-10 py-4">
        <p className="text-sm text-iq-creme/70">
          {t("manager:seance.resultatTelephone")}
        </p>
        <div className="flex gap-4">
          {!derniere && (
            <button
              type="button"
              onClick={agir(onClassement)}
              disabled={envoye}
              className={clsx(
                bouton.base,
                "px-6 py-3",
                avecStatistiques
                  ? "border-2 border-iq-sauge text-iq-creme hover:bg-white/10"
                  : "bg-iq-citron text-iq-foret shadow-[0_4px_0_#8fa65a] hover:brightness-105",
              )}
            >
              {t("manager:seance.afficherClassement")}
            </button>
          )}
          <button
            type="button"
            onClick={agir(onSuivante)}
            disabled={envoye}
            className={clsx(
              bouton.base,
              "px-6 py-3",
              avecStatistiques || derniere
                ? "bg-iq-citron text-iq-foret shadow-[0_4px_0_#8fa65a] hover:brightness-105"
                : "border-2 border-iq-sauge text-iq-creme hover:bg-white/10",
            )}
          >
            {t(
              derniere
                ? "manager:seance.terminerQuiz"
                : "manager:seance.questionSuivante",
            )}
            <ArrowRight className="size-4" aria-hidden />
          </button>
        </div>
      </footer>
    </div>
  )
}

export default ResultatQuestion
