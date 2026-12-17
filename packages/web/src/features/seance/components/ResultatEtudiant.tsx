import "@fontsource-variable/montserrat/wght.css"
import clsx from "clsx"
import { ArrowDown, ArrowUp } from "lucide-react"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import plume from "@razzia/web/assets/iq/plume.png"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useNumeroQuestion } from "@razzia/web/features/seance/hooks/useQuestionEnCours"
import { lettre } from "@razzia/web/features/seance/question"
import {
  evolutionPlaces,
  GROUPAGE,
  issueReponse,
  type SuiviQuestion,
} from "@razzia/web/features/seance/resultatEtudiant"

interface Props {
  data: CommonStatusDataMap["SHOW_RESULT"]
  suivi: SuiviQuestion
}

const TITRES = {
  juste: "game:seance.dansLeMille",
  fausse: "game:seance.pasCetteFois",
  sansReponse: "game:seance.pasDeReponse",
} as const

/** Rang court : « 5e », « 1er » (anglais : « #5 »). */
export const RangCourt = ({ rang }: { rang: number }) => {
  const { t } = useTranslation()

  return (
    <span className="text-5xl font-extrabold">
      {t(rang === 1 ? "game:seance.rangPremier" : "game:seance.rangCourt", {
        rang,
      })}
    </span>
  )
}

/** S4 « Résultat » sur le téléphone de l'étudiant (CU 2.3, SCRUM-36). */
const ResultatEtudiant = ({
  data: { correct, points, myPoints, rank },
  suivi,
}: Props) => {
  const { t, i18n } = useTranslation()
  const { updatePlayer } = usePlayerStore()
  const numero = useNumeroQuestion()
  const issue = issueReponse(correct, suivi.repondu)
  const evolution = evolutionPlaces(suivi.ancienRang, rank)
  const nombre = new Intl.NumberFormat(i18n.language, GROUPAGE)
  const signe = new Intl.NumberFormat(i18n.language, {
    ...GROUPAGE,
    signDisplay: "exceptZero",
  })
  const reponse = suivi.choix
    ?.map((indice) =>
      [lettre(indice), suivi.propositions.at(indice)]
        .filter(Boolean)
        .join(" · "),
    )
    .join(", ")

  // Total affiché ensuite sur l'écran de fin, comme le Result de Razzia.
  useEffect(() => {
    updatePlayer(({ player }) => ({ player: { ...player, points: myPoints } }))
  }, [myPoints, updatePlayer])

  return (
    <div className="fixed inset-0 z-10 overflow-y-auto bg-iq-fond font-iq text-iq-texte antialiased">
      <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 px-6 py-6">
        <p className="font-bold text-iq-gris">
          {numero &&
            t("game:seance.questionTerminee", {
              numero: numero.current,
              total: numero.total,
            })}
        </p>

        <section
          role="status"
          className={clsx(
            "flex flex-col items-center rounded-3xl px-6 pt-6 pb-7 text-center text-iq-creme",
            issue === "juste"
              ? "bg-iq-olive shadow-[0_6px_0_var(--color-iq-olive-fonce)]"
              : "bg-iq-foret shadow-[0_6px_0_#0f1d0b]",
          )}
        >
          <img src={plume} alt="" className="w-32 rounded-[2rem]" />
          <h1 className="mt-4 text-4xl font-extrabold">{t(TITRES[issue])}</h1>
          {issue === "juste" && reponse && (
            <p className="mt-2">
              {t("game:seance.bonneReponse")}{" "}
              <strong className="font-bold">{reponse}</strong>
            </p>
          )}
          {issue !== "juste" && (
            <p className="mt-2">
              {t(
                issue === "fausse"
                  ? "game:seance.fausseAide"
                  : "game:seance.sansReponseAide",
              )}
            </p>
          )}
        </section>

        <section className="rounded-3xl bg-iq-foret p-5 text-iq-creme">
          <h2 className="font-bold">{t("game:seance.pointsClassement")}</h2>
          <p className="mt-1 text-4xl font-extrabold text-iq-citron">
            {signe.format(points)}
          </p>
        </section>

        <section className="flex items-center gap-5 rounded-3xl bg-white p-5 shadow-[0_3px_0_var(--color-iq-bordure)]">
          <RangCourt rang={rank} />
          <div>
            <p className="flex flex-wrap items-center gap-x-1.5 font-extrabold">
              {suivi.totalJoueurs !== null && (
                <span>
                  {t("game:seance.surJoueurs", { nb: suivi.totalJoueurs })}
                </span>
              )}
              {evolution !== null && evolution !== 0 && (
                <span className="flex items-center gap-1">
                  {suivi.totalJoueurs !== null && <span aria-hidden>·</span>}
                  {evolution > 0 ? (
                    <ArrowUp className="size-4 text-iq-mousse" aria-hidden />
                  ) : (
                    <ArrowDown className="size-4 text-[#c4553f]" aria-hidden />
                  )}
                  {t(
                    evolution > 0
                      ? "game:seance.placesGagnees"
                      : "game:seance.placesPerdues",
                    { nb: Math.abs(evolution) },
                  )}
                </span>
              )}
            </p>
            <p className="text-iq-gris">
              {t("game:seance.totalPoints", { total: nombre.format(myPoints) })}
            </p>
          </div>
        </section>

        <p className="mt-auto rounded-2xl border-2 border-iq-bordure bg-white px-5 py-4 text-center font-extrabold">
          {t("game:seance.attenteSuivante")}
        </p>
      </div>
    </div>
  )
}

export default ResultatEtudiant
