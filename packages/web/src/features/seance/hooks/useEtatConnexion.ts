import { useEffect, useState } from "react"
import {
  socketClient,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import {
  DELAI_ALERTE_MS,
  type EtatConnexion,
  etatConnexion,
} from "@razzia/web/features/seance/reprise"

const enLigneAuDepart = () =>
  typeof navigator === "undefined" ? true : navigator.onLine

/**
 * État de connexion affiché en séance (SCRUM-26) : socket, réseau du
 * navigateur (online / offline, vus tout de suite) et durée de la coupure.
 */
export const useEtatConnexion = (): EtatConnexion => {
  const { isConnected } = useSocket()
  const [enLigne, setEnLigne] = useState(enLigneAuDepart)
  // Début de la coupure de la socket (null si elle est connectée).
  const [coupeDepuis, setCoupeDepuis] = useState<number | null>(() =>
    socketClient.connected ? null : Date.now(),
  )
  const [maintenant, setMaintenant] = useState(() => Date.now())

  useEffect(() => {
    const enLigneOui = () => setEnLigne(true)

    const enLigneNon = () => setEnLigne(false)

    window.addEventListener("online", enLigneOui)
    window.addEventListener("offline", enLigneNon)

    return () => {
      window.removeEventListener("online", enLigneOui)
      window.removeEventListener("offline", enLigneNon)
    }
  }, [])

  useEffect(() => {
    const connexion = () => setCoupeDepuis(null)

    const coupure = () => {
      const debut = Date.now()

      setCoupeDepuis(debut)
      setMaintenant(debut)
    }

    socketClient.on("connect", connexion)
    socketClient.on("disconnect", coupure)

    return () => {
      socketClient.off("connect", connexion)
      socketClient.off("disconnect", coupure)
    }
  }, [])

  // Réveil après DELAI_ALERTE_MS pour passer en « reconnexion ».
  useEffect(() => {
    if (coupeDepuis === null) {
      return undefined
    }

    const reveil = setTimeout(
      () => setMaintenant(Date.now()),
      coupeDepuis + DELAI_ALERTE_MS - Date.now(),
    )

    return () => clearTimeout(reveil)
  }, [coupeDepuis])

  return etatConnexion({
    connecte: isConnected,
    enLigne,
    coupeDepuisMs:
      isConnected || coupeDepuis === null ? 0 : maintenant - coupeDepuis,
  })
}
