import { useMutation, useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { StatusCodes } from "http-status-codes"
import { Check, ChevronLeft } from "lucide-react"
import { type SubmitEvent, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { PSEUDO_SEANCE } from "@razzia/common/validators/pseudo"
import plume from "@razzia/web/assets/iq/plume.png"
import { bouton } from "@razzia/web/features/cours/ui"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { formaterCode } from "@razzia/web/features/seance/contexte"
import {
  type AccesSeance,
  enregistrerSeanceEtudiant,
  erreurPseudo,
  ErreurInscription,
  longueurPseudo,
  pseudoConserve,
  pseudoDejaInscrit,
  rejoindreSeance,
} from "@razzia/web/features/seance/etudiant"
import { ApiError } from "@razzia/web/lib/api"

// Refus affichés sous le champ : l'étudiant corrige son pseudo.
const REFUS_PSEUDO = new Set<number>([
  StatusCodes.BAD_REQUEST,
  StatusCodes.CONFLICT,
])

// La séance n'existe plus : retour à la saisie du code.
const SEANCE_PERDUE = new Set<number>([StatusCodes.NOT_FOUND, StatusCodes.GONE])

interface Props {
  acces: AccesSeance & { code: string }
  onRetour: () => void
}

/** S1 : choisir son pseudo pour la séance (CU 2.2, étapes 4 et 5). */
const ChoixPseudo = ({ acces, onRetour }: Props) => {
  const { updatePlayer } = usePlayerStore()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState("")
  const [touche, setTouche] = useState(false)
  const [refus, setRefus] = useState<ErreurInscription | null>(null)
  const { t } = useTranslation()

  const {
    mutate: rejoindre,
    isPending,
    isIdle,
    isError,
  } = useMutation({
    mutationFn: (demande: string) => rejoindreSeance(acces.idSeance, demande),
    onSuccess: ({ ticket, pseudo: retenu, dejaInscrit }, demande) => {
      // Même session déjà inscrite : le pseudo d'origine est gardé, on le dit.
      if (dejaInscrit && pseudoConserve(demande, retenu)) {
        toast(t("game:seance.dejaInscrit", { pseudo: retenu }), {
          icon: "ℹ️",
          duration: 6000,
        })
      }

      enregistrerSeanceEtudiant({ ...acces, pseudo: retenu })
      updatePlayer({
        joinTicket: ticket,
        player: { username: retenu, points: 0 },
        status: null,
      })
      void navigate({
        to: "/seance/$idSeance",
        params: { idSeance: String(acces.idSeance) },
      })
    },
    onError: (erreur) => {
      if (
        erreur instanceof ErreurInscription &&
        REFUS_PSEUDO.has(erreur.status)
      ) {
        setRefus(erreur)

        return
      }

      toast.error(
        t(erreur instanceof ApiError ? erreur.key : "errors:route.description"),
      )

      if (erreur instanceof ApiError && SEANCE_PERDUE.has(erreur.status)) {
        onRetour()
      }
    },
  })

  // Reconnexion : la session est déjà inscrite, on rejoint sous son pseudo
  // d'origine sans afficher le formulaire.
  const { data: pseudoInscrit, isPending: verificationEnCours } = useQuery({
    queryKey: ["seance", acces.idSeance, "moi"],
    queryFn: () => pseudoDejaInscrit(acces.idSeance),
    retry: false,
    gcTime: 0,
  })

  useEffect(() => {
    if (pseudoInscrit && isIdle) {
      rejoindre(pseudoInscrit)
    }
  }, [pseudoInscrit, isIdle, rejoindre])

  if (verificationEnCours || (pseudoInscrit && !isError)) {
    return null
  }

  const erreur = refus?.key ?? (touche ? erreurPseudo(pseudo) : null)
  const valide = touche && !erreur

  const valider = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    setTouche(true)

    if (!erreurPseudo(pseudo)) {
      rejoindre(pseudo)
    }
  }

  const choisir = (valeur: string) => {
    setPseudo(valeur)
    setTouche(true)
    setRefus(null)
  }

  return (
    <div className="flex flex-1 flex-col gap-6 px-6 py-8">
      <button
        type="button"
        onClick={onRetour}
        aria-label={t("game:seance.retour")}
        className="grid size-12 place-items-center rounded-xl bg-iq-bordure/60 hover:bg-iq-bordure"
      >
        <ChevronLeft className="size-6" aria-hidden />
      </button>

      <div className="rounded-3xl bg-iq-foret px-6 py-5 text-iq-creme">
        <p className="text-xs font-bold tracking-widest text-iq-citron uppercase">
          {t("game:seance.seance", { code: formaterCode(acces.code) })}
        </p>
        <p className="mt-2 text-xl font-extrabold">{acces.titreCours}</p>
      </div>

      <div>
        <h1 className="text-3xl font-extrabold">
          {t("game:seance.pseudoTitre")}
        </h1>
        <p className="mt-2 text-iq-gris">{t("game:seance.pseudoAide")}</p>
      </div>

      <form id="form-pseudo" onSubmit={valider} className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <label htmlFor="pseudo-seance" className="font-bold">
            {t("game:seance.pseudoLabel")}
          </label>
          <span className="text-sm text-iq-gris">
            {longueurPseudo(pseudo.trim())} / {PSEUDO_SEANCE.MAX}
          </span>
        </div>
        <input
          id="pseudo-seance"
          value={pseudo}
          onChange={(e) => choisir(e.target.value)}
          autoComplete="off"
          aria-invalid={Boolean(erreur)}
          aria-describedby="pseudo-seance-aide"
          className="w-full rounded-2xl border-[3px] border-iq-foret bg-white px-5 py-4 text-2xl font-extrabold focus:border-iq-mousse focus:outline-none aria-invalid:border-red-700"
        />
        <p
          id="pseudo-seance-aide"
          role={erreur ? "alert" : undefined}
          className="flex min-h-6 items-center gap-1.5 text-sm font-semibold"
        >
          {erreur && <span className="text-red-700">{t(erreur)}</span>}
          {valide && (
            <span className="flex items-center gap-1.5 text-iq-olive">
              <Check className="size-4" aria-hidden />
              {t("game:seance.pseudoValide")}
            </span>
          )}
        </p>
        {refus?.suggestion && (
          <button
            type="button"
            className={bouton.contour}
            onClick={() => choisir(refus.suggestion ?? "")}
          >
            {t("game:seance.prendreSuggestion", { pseudo: refus.suggestion })}
          </button>
        )}
      </form>

      <div className="mt-auto flex items-end gap-3">
        <img src={plume} alt="" className="w-28 shrink-0 rounded-3xl" />
        <p className="mb-8 rounded-2xl bg-white px-4 py-3 text-sm font-semibold shadow-sm">
          {t("game:seance.conseilPlume")}
        </p>
      </div>

      <button
        type="submit"
        form="form-pseudo"
        className={`${bouton.principal} w-full text-lg`}
        disabled={isPending}
      >
        {t("game:seance.rejoindre")}
      </button>
    </div>
  )
}

export default ChoixPseudo
