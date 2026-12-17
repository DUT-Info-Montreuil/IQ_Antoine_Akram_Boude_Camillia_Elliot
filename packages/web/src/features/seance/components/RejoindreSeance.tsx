import "@fontsource-variable/montserrat/wght.css"
import { useMutation } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { StatusCodes } from "http-status-codes"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import Reconnect from "@razzia/web/features/game/components/join/Reconnect"
import { checkInviteCode } from "@razzia/web/features/game/queries"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import ChoixPseudo from "@razzia/web/features/seance/components/ChoixPseudo"
import SaisieCode from "@razzia/web/features/seance/components/SaisieCode"
import {
  type AccesSeance,
  codeComplet,
  consulterAcces,
  nettoyerCode,
  oublierSeanceEtudiant,
} from "@razzia/web/features/seance/etudiant"
import { ApiError } from "@razzia/web/lib/api"

type Acces = AccesSeance & { code: string }

/**
 * Accueil étudiant (CU 2.2) : S0 (code) puis S1 (pseudo). Un code qui ne
 * correspond à aucune séance est essayé comme partie Razzia classique, dont
 * l'écran de pseudo reste celui de Razzia.
 */
const RejoindreSeance = () => {
  const { updatePlayer } = usePlayerStore()
  const { pin } = useSearch({ from: "/(auth)/" })
  const [acces, setAcces] = useState<Acces | null>(null)
  const dejaVerifie = useRef(false)
  const { t } = useTranslation()

  const signaler = (erreur: unknown) => {
    toast.error(
      t(erreur instanceof ApiError ? erreur.key : "errors:route.description"),
    )
  }

  const { mutate: verifier, isPending } = useMutation({
    mutationFn: async (code: string) => {
      try {
        return { ...(await consulterAcces(code)), code }
      } catch (erreur) {
        if (
          !(erreur instanceof ApiError) ||
          erreur.status !== StatusCodes.NOT_FOUND
        ) {
          throw erreur
        }

        // Pas de séance avec ce code : partie Razzia classique ?
        const partie = await checkInviteCode(code).catch(() => {
          throw erreur
        })

        oublierSeanceEtudiant()
        updatePlayer({
          inviteCode: code,
          generatedUsernames: partie.generatedUsernames,
        })

        return null
      }
    },
    onSuccess: setAcces,
    onError: signaler,
  })

  // QR code : /?pin=482913 préremplit et vérifie le code.
  useEffect(() => {
    const code = nettoyerCode(pin ?? "")

    if (!codeComplet(code) || dejaVerifie.current) {
      return
    }

    dejaVerifie.current = true
    verifier(code)
  }, [pin, verifier])

  return (
    <div className="fixed inset-0 z-10 overflow-y-auto bg-iq-fond font-iq text-iq-texte antialiased">
      <div className="mx-auto flex min-h-full max-w-md flex-col">
        {acces ? (
          <ChoixPseudo acces={acces} onRetour={() => setAcces(null)} />
        ) : (
          <>
            <SaisieCode
              codeInitial={pin ?? ""}
              enCours={isPending}
              onValider={verifier}
            />
            <div className="px-6 pb-6 empty:hidden">
              <Reconnect />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default RejoindreSeance
