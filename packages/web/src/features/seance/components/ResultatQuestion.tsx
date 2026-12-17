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
  partCorrecte,
  type Statistiques,
} from "@razzia/web/features/seance/resultat"

interface Props {
  question: string
  propositions: string[]
  solutions: number[]
  /** Vaut null en mode CLASSEMENT : seule la bonne réponse est montrée. */
  statistiques: Statistiques | null
  /** Le moteur montre le classement à l'étape suivante (mode CLASSEMENT). */
  classementEnSuite: boolean
  onSuivante: () => void
}

/** E5b « Bonne réponse et statistiques » au projecteur (CU 2.1, SCRUM-33). */
const ResultatQuestion = ({
  question,
  propositions,
  solutions,
  statistiques,
  classementEnSuite,
  onSuivante,
}: Props) => {
  const { t } = useTranslation()
  const numero = useNumeroQuestion()
  const [envoye, setEnvoye] = useState(false)
  const dansLeMille = statistiques && partCorrecte(statistiques)
  // Après la dernière question, le moteur termine le quiz : pas de classement intermédiaire.
  const derniere = numero !== null && numero.current >= numero.total
  let libelle = "manager:seance.questionSuivante"

  if (derniere) {
    libelle = "manager:seance.terminerQuiz"
  } else if (classementEnSuite) {
    libelle = "manager:seance.afficherClassement"
  }

  const suivante = () => {
    setEnvoye(true)
    onSuivante()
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
            {statistiques && (
              <p className="text-iq-creme/80">
                {t("manager:seance.reponsesSurConnectes", {
                  nb: statistiques.totalReponses,
                  total: statistiques.totalJoueurs,
                })}
              </p>
            )}
          </div>

          <h1 className="mt-4 text-4xl leading-tight font-extrabold">
            {question}
          </h1>

          <ul className="mt-8 flex flex-col gap-4">
            {propositions.map((proposition, indice) => {
              const bonne = solutions.includes(indice)
              const part = statistiques?.pourcentages.at(indice) ?? 0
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
                      {statistiques && (
                        <span className="ml-auto text-2xl font-extrabold">
                          {t("manager:seance.pourcentage", { valeur: part })}
                        </span>
                      )}
                    </div>
                    {statistiques && (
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

          {statistiques && (
            <p className="mt-6 text-iq-creme/70">
              {t("manager:seance.statistiquesAnonymes")}
            </p>
          )}
        </div>

        <aside className="flex w-72 shrink-0 flex-col items-center justify-center text-center">
          <img src={plume} alt="" className="w-56 rounded-[2.5rem]" />
          {dansLeMille !== null && (
            <>
              <p className="mt-8 text-7xl font-extrabold text-iq-citron">
                {t("manager:seance.pourcentage", { valeur: dansLeMille })}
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
        <button
          type="button"
          onClick={suivante}
          disabled={envoye}
          className={clsx(
            bouton.base,
            "bg-iq-citron px-6 py-3 text-iq-foret shadow-[0_4px_0_#8fa65a] hover:brightness-105",
          )}
        >
          {t(libelle)}
          <ArrowRight className="size-4" aria-hidden />
        </button>
      </footer>
    </div>
  )
}

export default ResultatQuestion
