import { useMutation } from "@tanstack/react-query"
import clsx from "clsx"
import {
  CircleCheck,
  CircleHelp,
  FlaskConical,
  Info,
  Plus,
  X,
} from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import type {
  ExpressionSaisie,
  QuestionSaisie,
} from "@razzia/web/features/quiz/types"
import Loader from "@razzia/web/components/Loader"
import { bouton } from "@razzia/web/features/cours/ui"
import {
  afficher,
  champPoints,
  erreurDe,
  MessageErreur,
  nombre,
} from "@razzia/web/features/quiz/components/champs"
import {
  combinerResultats,
  type ResultatExemple,
  testable,
} from "@razzia/web/features/quiz/expressions"
import { testerExpressions } from "@razzia/web/features/quiz/queries"
import {
  compatibleRe2,
  compiler,
  contientAccents,
  type ErreurSaisie,
  EXPRESSIONS_MAX,
} from "@razzia/web/features/quiz/validation"
import { ApiError } from "@razzia/web/lib/api"

interface Props {
  question: QuestionSaisie
  erreurs: ErreurSaisie[]
  onChange: (changements: Partial<QuestionSaisie>) => void
}

/** Erreur affichée dès la saisie : syntaxe refusée par le moteur RE2. */
const erreurRe2 = (motif: string) =>
  motif.trim() !== "" && compiler(motif) !== null && !compatibleRe2(motif)
    ? "errors:quiz.expressionNonSupportee"
    : undefined

const lignesDe = (exemples: string) =>
  exemples.split("\n").filter((ligne) => ligne.trim())

const signature = (expressions: ExpressionSaisie[], exemples: string[]) =>
  JSON.stringify({ expressions, exemples })

/**
 * Test des expressions sur des exemples (CU 1.3, étape 3) : un appel à
 * POST /api/quiz/expressions/test par expression testable (vraie route par
 * défaut, mock avec VITE_API_MOCK=true). Les
 * résultats ne valent que pour la saisie testée : dès qu'un exemple ou une
 * expression change, ils ne sont plus affichés.
 */
const useTestExpressions = (expressions: ExpressionSaisie[]) => {
  const [exemples, setExemples] = useState("")
  const lignes = lignesDe(exemples)
  const test = useMutation({ mutationFn: testerExpressions })
  const actuel =
    test.variables !== undefined &&
    signature(test.variables.expressions, test.variables.exemples) ===
      signature(expressions, lignes)
  const resultats =
    actuel && test.data
      ? combinerResultats({
          expressions,
          resultatsParExpression: test.data.resultatsParExpression,
          exemples: lignes,
        })
      : null
  let erreurGlobale: string | null = null

  if (actuel && test.error) {
    erreurGlobale =
      test.error instanceof ApiError
        ? test.error.key
        : "errors:quiz.testExpressionEchoue"
  }

  const pret = lignes.length > 0 && expressions.some((e) => testable(e.motif))

  return {
    exemples,
    setExemples,
    lignes,
    pret,
    lancer: () => {
      // Le bouton reste focalisable pendant le test (aria-disabled) : on
      // ignore donc ici un second clic.
      if (!pret || test.isPending) {
        return
      }

      test.mutate({ expressions, exemples: lignes })
    },
    enCours: test.isPending,
    resultats,
    erreursParExpression: actuel && test.data ? test.data.erreurs : [],
    erreurGlobale,
    perimes: test.variables !== undefined && !actuel && !test.isPending,
  }
}

type EtatTest = ReturnType<typeof useTestExpressions>

const LigneResultat = ({ resultat }: { resultat: ResultatExemple }) => {
  const { t } = useTranslation()
  const { texte, nettoye, reconnuePar, points } = resultat

  return (
    <li
      className={clsx(
        "flex items-center gap-3 rounded-xl px-3 py-2",
        points === null ? "bg-iq-or/20" : "bg-iq-sauge/30",
      )}
    >
      {points === null ? (
        <CircleHelp className="size-5 shrink-0 text-iq-foret" />
      ) : (
        <CircleCheck className="size-5 shrink-0 text-iq-olive" />
      )}
      <span className="min-w-0 flex-1">
        <span className="font-semibold whitespace-pre-wrap">{texte}</span>
        <span className="block font-mono text-xs text-iq-gris">
          {t("manager:quiz.reponseNettoyee", { texte: nettoye })}
        </span>
        {reconnuePar.length > 0 && (
          <span className="block text-xs font-semibold text-iq-olive">
            {t("manager:quiz.reconnuePar", {
              numeros: reconnuePar.join(", "),
            })}
          </span>
        )}
      </span>
      <span className="shrink-0 font-bold">
        {points === null
          ? t("manager:quiz.aCorriger")
          : t("manager:quiz.nbPoints", { nb: points })}
      </span>
    </li>
  )
}

const TestExpressions = ({ etat }: { etat: EtatTest }) => {
  const { t } = useTranslation()
  const { exemples, setExemples, resultats, erreurGlobale, perimes } = etat
  const idAide = useId()
  const indisponible = !etat.pret && !etat.enCours

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-iq-fond p-5">
      <label className="flex flex-col gap-2">
        <span className="flex items-center gap-2 font-bold">
          <FlaskConical className="size-5 text-iq-olive" />
          {t("manager:quiz.testerExpressions")}
        </span>
        <span className="text-sm text-iq-gris">
          {t("manager:quiz.testerExpressionsAide")}
        </span>
        <textarea
          className="min-h-20 resize-y rounded-xl border-2 border-iq-bordure bg-white px-3 py-2 focus:border-iq-mousse focus:outline-none"
          value={exemples}
          placeholder={t("manager:quiz.exemplesPlaceholder")}
          onChange={(e) => setExemples(e.target.value)}
        />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={clsx(
            bouton.sombre,
            "w-fit py-2",
            etat.enCours && "cursor-wait",
          )}
          disabled={indisponible}
          aria-disabled={etat.enCours || undefined}
          aria-describedby={indisponible ? idAide : undefined}
          onClick={etat.lancer}
        >
          {etat.enCours ? (
            <span className="size-4" aria-hidden>
              <Loader className="size-4 text-white" />
            </span>
          ) : (
            <FlaskConical className="size-4" aria-hidden />
          )}
          {etat.enCours
            ? t("manager:quiz.testEnCours")
            : t("manager:quiz.tester")}
        </button>
        {indisponible && (
          <span id={idAide} className="text-sm text-iq-gris">
            {t("manager:quiz.testerIndisponible")}
          </span>
        )}
      </div>

      <div
        className="flex flex-col gap-2"
        aria-live="polite"
        aria-busy={etat.enCours}
      >
        {erreurGlobale && <MessageErreur cle={erreurGlobale} />}

        {perimes && (
          <p className="text-sm text-iq-gris">
            {t("manager:quiz.resultatsPerimes")}
          </p>
        )}

        {resultats && (
          <ul className="flex flex-col gap-2">
            {resultats.map((resultat, index) => (
              <LigneResultat key={index} resultat={resultat} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/**
 * Réponse libre (CU 1.3) : la réponse rapporte les points de la meilleure
 * expression reconnue ; sans expression reconnue, elle est corrigée à la main.
 */
const EditeurExpressions = ({ question, erreurs, onChange }: Props) => {
  const { t } = useTranslation()
  const erreur = erreurDe(erreurs)
  const { expressions, pointsMax } = question
  const etatTest = useTestExpressions(expressions)

  const modifier = (index: number, changements: Partial<ExpressionSaisie>) =>
    onChange({
      expressions: expressions.map((e, i) =>
        i === index ? { ...e, ...changements } : e,
      ),
    })

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3">
        <span className="font-bold">{t("manager:quiz.expressions")}</span>
        <span className="text-iq-gris">
          {" "}
          · {t("manager:quiz.expressionsAide")}
        </span>
      </legend>

      {expressions.length === 0 && (
        <p className="rounded-2xl border-2 border-dashed border-iq-bordure p-4 text-iq-gris">
          {t("manager:quiz.sansExpression")}
        </p>
      )}

      {expressions.map((expression, index) => {
        const erreurMotif =
          erreur("expressions", index, "motif") ?? erreurRe2(expression.motif)
        const erreurPoints = erreur("expressions", index, "points")
        const erreurTest = etatTest.erreursParExpression[index] ?? undefined

        return (
          <div key={index} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-iq-bordure bg-iq-champ p-3 sm:flex-nowrap">
              <span className="flex min-w-0 flex-1 items-center rounded-xl border-2 border-iq-bordure bg-white font-mono focus-within:border-iq-mousse">
                <span className="pl-3 text-iq-gris" aria-hidden>
                  /
                </span>
                <input
                  className={clsx(
                    "min-w-0 flex-1 bg-transparent px-1 py-2 placeholder:text-iq-gris/60 focus:outline-none",
                    (erreurMotif ?? erreurTest) && "text-red-600",
                  )}
                  value={expression.motif}
                  placeholder={t("manager:quiz.motifPlaceholder")}
                  aria-label={t("manager:quiz.expression", {
                    numero: index + 1,
                  })}
                  spellCheck={false}
                  onChange={(e) => modifier(index, { motif: e.target.value })}
                />
                <span className="pr-3 text-iq-gris" aria-hidden>
                  /i
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <input
                  type="number"
                  min={0}
                  className={clsx(
                    champPoints,
                    erreurPoints && "border-red-400",
                  )}
                  value={afficher(expression.points)}
                  aria-label={t("manager:quiz.pointsExpression", {
                    numero: index + 1,
                  })}
                  onChange={(e) =>
                    modifier(index, { points: nombre(e.target.value) })
                  }
                />
                <span className="text-iq-gris">{t("manager:quiz.pts")}</span>
              </span>
              <button
                type="button"
                className="shrink-0 rounded-lg p-2 text-iq-gris hover:bg-white hover:text-red-600"
                onClick={() =>
                  onChange({
                    expressions: expressions.filter((_, i) => i !== index),
                  })
                }
                title={t("manager:quiz.retirerExpression", {
                  numero: index + 1,
                })}
              >
                <X className="size-4" />
              </button>
            </div>
            <MessageErreur cle={erreurMotif ?? erreurTest ?? erreurPoints} />
            {contientAccents(expression.motif) && (
              <span className="flex items-center gap-2 text-sm text-iq-gris">
                <Info className="size-4 shrink-0 text-iq-or" />
                {t("manager:quiz.motifAvecAccents")}
              </span>
            )}
          </div>
        )
      })}

      <MessageErreur cle={erreur("expressions")} />

      {expressions.length < EXPRESSIONS_MAX && (
        <button
          type="button"
          className="mt-2 flex w-fit items-center gap-2 font-bold text-iq-olive hover:text-iq-mousse"
          onClick={() =>
            onChange({
              expressions: [
                ...expressions,
                { motif: "", points: pointsMax || 0 },
              ],
            })
          }
        >
          <Plus className="size-5" />
          {t("manager:quiz.ajouterExpression")}
        </button>
      )}

      <p className="max-w-xl text-sm text-iq-gris">
        {t("manager:quiz.expressionsBareme")}
      </p>

      <TestExpressions etat={etatTest} />
    </fieldset>
  )
}

export default EditeurExpressions
