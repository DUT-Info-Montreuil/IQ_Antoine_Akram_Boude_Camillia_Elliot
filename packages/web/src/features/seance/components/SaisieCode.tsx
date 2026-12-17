import { ArrowRight } from "lucide-react"
import { type SubmitEvent, useState } from "react"
import { useTranslation } from "react-i18next"
import logoIq from "@razzia/web/assets/iq/logo-iq.png"
import { bouton } from "@razzia/web/features/cours/ui"
import { formaterCode } from "@razzia/web/features/seance/contexte"
import { codeComplet, nettoyerCode } from "@razzia/web/features/seance/etudiant"

interface Props {
  codeInitial: string
  enCours: boolean
  onValider: (_code: string) => void
}

/** S0 : saisir le code à 6 chiffres affiché sous le QR code (CU 2.2, étape 1). */
const SaisieCode = ({ codeInitial, enCours, onValider }: Props) => {
  const [code, setCode] = useState(() => nettoyerCode(codeInitial))
  const { t } = useTranslation()

  const valider = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()

    if (codeComplet(code)) {
      onValider(code)
    }
  }

  return (
    <>
      <header className="rounded-b-[2rem] bg-iq-foret px-6 pt-10 pb-10 text-center text-iq-creme shadow-[0_8px_0_var(--color-iq-olive)]">
        <img src={logoIq} alt="IQ" className="mx-auto h-32 w-auto" />
        <h1 className="mt-4 text-3xl font-extrabold">
          {t("game:seance.rejoindreTitre")}
        </h1>
        <p className="mt-3 text-sm text-iq-creme/80">
          {t("game:seance.rejoindreAide")}
        </p>
      </header>

      <form
        onSubmit={valider}
        className="flex flex-1 flex-col gap-4 px-6 pt-10 pb-6"
      >
        <label htmlFor="code-seance" className="font-bold">
          {t("game:seance.codeLabel")}
        </label>
        <input
          id="code-seance"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000 000"
          value={formaterCode(code)}
          onChange={(e) => setCode(nettoyerCode(e.target.value))}
          className="w-full rounded-2xl border-[3px] border-iq-foret bg-white py-4 text-center text-4xl font-extrabold tracking-[0.2em] placeholder:text-iq-bordure focus:border-iq-mousse focus:outline-none"
        />
        <button
          type="submit"
          className={`${bouton.principal} w-full text-lg`}
          disabled={!codeComplet(code) || enCours}
        >
          {t("game:seance.continuer")}
          <ArrowRight className="size-5" aria-hidden />
        </button>
        <p className="mt-auto pt-8 text-center text-sm text-iq-gris">
          {t("game:seance.lienSeance")}
        </p>
      </form>
    </>
  )
}

export default SaisieCode
