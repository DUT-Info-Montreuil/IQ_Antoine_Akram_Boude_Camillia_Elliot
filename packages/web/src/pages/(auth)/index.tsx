import { createFileRoute } from "@tanstack/react-router"
import Username from "@razzia/web/features/game/components/join/Username"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import RejoindreSeance from "@razzia/web/features/seance/components/RejoindreSeance"

const PlayerAuthPage = () => {
  const { inviteCode } = usePlayerStore()

  if (inviteCode) {
    return <Username />
  }

  // IQ (CU 2.2) : écrans S0 et S1 ; Room de Razzia n'est plus affiché.
  return <RejoindreSeance />
}

export const Route = createFileRoute("/(auth)/")({
  component: PlayerAuthPage,
})
