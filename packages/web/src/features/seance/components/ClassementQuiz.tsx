import "@fontsource-variable/montserrat/wght.css"
import clsx from "clsx"
import { ArrowRight } from "lucide-react"
import { useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import { EVENTS } from "@razzia/common/constants"
import plume from "@razzia/web/assets/iq/plume.png"
import { bouton } from "@razzia/web/features/cours/ui"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { useNumeroQuestion } from "@razzia/web/features/seance/hooks/useQuestionEnCours"

interface Props {
  data: ManagerStatusDataMap["FINISHED"]
  onReprendre: () => void
}

/** Podium dans l'ordre de la maquette : 2e, 1er, 3e. */
const PLACES = [
  { indice: 1, hauteur: "h-40", fond: "bg-iq-sauge" },
  { indice: 0, hauteur: "h-56", fond: "bg-iq-citron" },
  // Bronze de la maquette E6, absent des tokens iq-*.
  { indice: 2, hauteur: "h-32", fond: "bg-[#c77a34]" },
]

/** E6 « Classement du quiz » au projecteur, à la fin du quiz (CU 2.1, SCRUM-37). */
const ClassementQuiz = ({
  data: { subject, top, classementMasque },
  onReprendre,
}: Props) => {
  const { t, i18n } = useTranslation()
  const numero = useNumeroQuestion()
  const [envoye, setEnvoye] = useState(false)

  // GameWrapper, qui affiche ces refus chez Razzia, n'est pas affiché ici.
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (cle) => {
    toast.error(t(cle))
    setEnvoye(false)
  })

  const sansPodium = classementMasque === true || top.length === 0

  const reprendre = () => {
    setEnvoye(true)
    onReprendre()
  }

  return (
    <div className="fixed inset-0 z-10 flex flex-col overflow-y-auto bg-iq-foret bg-[radial-gradient(rgb(255_255_255/0.05)_1px,transparent_1px)] bg-size-[22px_22px] font-iq text-iq-creme antialiased">
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-10 pt-10">
        <p className="text-lg font-extrabold tracking-[0.15em] text-iq-citron uppercase">
          {[
            t("manager:seance.classement"),
            subject,
            numero && t("manager:seance.apresQuestions", { nb: numero.total }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <h1 className="mt-2 text-6xl font-extrabold">
          {t("manager:seance.tableauHonneur")}
        </h1>

        {sansPodium ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 pb-10 text-center">
            <img src={plume} alt="" className="w-40 rounded-[2rem]" />
            <p className="max-w-xl text-2xl font-bold">
              {t(
                classementMasque
                  ? "manager:seance.classementMasque"
                  : "manager:seance.classementVide",
              )}
            </p>
          </div>
        ) : (
          <ol className="mt-auto flex items-end gap-6 pt-10">
            {PLACES.map(({ indice, hauteur, fond }) => {
              const joueur = top.at(indice)

              return (
                <li
                  key={indice}
                  className="flex min-w-0 flex-1 flex-col items-center text-center"
                >
                  {joueur && (
                    <>
                      {indice === 0 && (
                        <img
                          src={plume}
                          alt=""
                          className="mb-4 w-28 rounded-[1.5rem]"
                        />
                      )}
                      <p
                        className={clsx(
                          "w-full truncate font-extrabold",
                          indice === 0 ? "text-4xl text-iq-citron" : "text-3xl",
                        )}
                      >
                        {joueur.username}
                      </p>
                      <p className="mt-1 mb-4 font-bold text-iq-creme/70">
                        {t("manager:seance.pointsCourts", {
                          points: joueur.points.toLocaleString(i18n.language),
                        })}
                      </p>
                      <div
                        className={clsx(
                          "grid w-full place-items-center rounded-t-3xl text-7xl font-extrabold text-iq-foret",
                          hauteur,
                          fond,
                        )}
                      >
                        <span className="sr-only">
                          {t("manager:seance.rang", { rang: indice + 1 })}
                        </span>
                        <span aria-hidden>{indice + 1}</span>
                      </div>
                    </>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </main>

      <footer className="sticky bottom-0 flex items-center justify-between gap-6 bg-black/30 px-10 py-4">
        <p className="text-sm text-iq-creme/70">
          {!sansPodium && t("manager:seance.egaliteRapidite")}
        </p>
        <button
          type="button"
          onClick={reprendre}
          disabled={envoye}
          className={`${bouton.base} bg-iq-citron px-6 py-3 text-iq-foret shadow-[0_4px_0_#8fa65a] hover:brightness-105`}
        >
          {t("manager:seance.reprendreCours")}
          <ArrowRight className="size-4" aria-hidden />
        </button>
      </footer>
    </div>
  )
}

export default ClassementQuiz
