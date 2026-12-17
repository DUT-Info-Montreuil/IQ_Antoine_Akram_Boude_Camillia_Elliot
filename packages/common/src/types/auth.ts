import type { SESSION_ROLES } from "@razzia/common/constants"

export type SessionRole = (typeof SESSION_ROLES)[keyof typeof SESSION_ROLES]

export interface SessionClaims {
  sub: string
  role: SessionRole
  iat: number
  exp: number
}

export interface SessionResponse {
  token: string
  clientId: string
  role: SessionRole
  expiresAt: number
}

/**
 * IQ (CU 2.2) : ticket de connexion à une séance, valable 5 minutes et à usage
 * unique. Il désigne la séance et non une partie : l'étudiant peut arriver
 * avant l'ouverture du premier quiz.
 */
export interface SeanceTicketClaims {
  typ: "seance"
  sub: string
  idSeance: number
  idParticipation: number
  pseudo: string
  jti: string
  iat: number
  exp: number
}

export interface JoinTicketClaims {
  sub: string
  gameId: string
  username?: string
  iat: number
  exp: number
}
