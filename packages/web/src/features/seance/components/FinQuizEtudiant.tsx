import "@fontsource-variable/montserrat/wght.css"
import { useTranslation } from "react-i18next"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import plume from "@razzia/web/assets/iq/plume.png"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { RangCourt } from "@razzia/web/features/seance/components/ResultatEtudiant"
import { GROUPAGE } from "@razzia/web/features/seance/resultatEtudiant"

interface Props {
  data: CommonStatusDataMap["FINISHED"]
  totalJoueurs: number | null
}

/**
 * Fin du quiz sur le téléphone de l'étudiant (SCRUM-36), dans le style de S4 :
 * la maquette n'a pas d'écran dédié. Classement masqué (E4) : le projecteur
 * annonce que chacun voit son rang sur son téléphone, on l'affiche donc.
 */
const FinQuizEtudiant = ({ data: { subject, rank }, totalJoueurs }: Props) => {
  const { t, i18n } = useTranslation()
  const { player } = usePlayerStore()
  const total = new Intl.NumberFormat(i18n.language, GROUPAGE).format(
    player?.points ?? 0,
  )
  const avecRang = typeof rank === "number"

  return (
    <div className="fixed inset-0 z-10 overflow-y-auto bg-iq-fond font-iq text-iq-texte antialiased">
      <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 px-6 py-6">
        <p className="font-bold text-iq-gris">{subject}</p>

        <section
          role="status"
          className="flex flex-col items-center rounded-3xl bg-iq-olive px-6 pt-6 pb-7 text-center text-iq-creme shadow-[0_6px_0_var(--color-iq-olive-fonce)]"
        >
          <img src={plume} alt="" className="w-32 rounded-[2rem]" />
          <h1 className="mt-4 text-4xl font-extrabold">
            {t("game:seance.quizTermine")}
          </h1>
          <p className="mt-2">{t("game:seance.quizTermineAide")}</p>
        </section>

        <section className="flex items-center gap-5 rounded-3xl bg-white p-5 shadow-[0_3px_0_var(--color-iq-bordure)]">
          {avecRang && <RangCourt rang={rank} />}
          <div>
            {avecRang && totalJoueurs !== null && (
              <p className="font-extrabold">
                {t("game:seance.surJoueurs", { nb: totalJoueurs })}
              </p>
            )}
            <p className={avecRang ? "text-iq-gris" : "text-xl font-extrabold"}>
              {t("game:seance.totalPoints", { total })}
            </p>
          </div>
        </section>

        <p className="mt-auto rounded-2xl border-2 border-iq-bordure bg-white px-5 py-4 text-center font-extrabold">
          {t("game:seance.attenteEnseignant")}
        </p>
      </div>
    </div>
  )
}

export default FinQuizEtudiant
