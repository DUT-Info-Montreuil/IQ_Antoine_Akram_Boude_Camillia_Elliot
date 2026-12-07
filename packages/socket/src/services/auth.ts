import { sign, verify } from "hono/jwt"
import { v7 as uuid } from "uuid"
import type {
  JoinTicketClaims,
  SeanceTicketClaims,
  SessionClaims,
  SessionResponse,
  SessionRole,
} from "@razzia/common/types/auth"
import { SESSION_ROLES } from "@razzia/common/constants"
import {
  joinTicketClaimsValidator,
  seanceTicketClaimsValidator,
  sessionClaimsValidator,
} from "@razzia/common/validators/auth"
import { jwtSecret } from "@razzia/socket/env"

const ALGORITHM = "HS256"
const PLAYER_TTL = 60 * 60 * 24 * 30
const MANAGER_TTL = 60 * 60 * 12

export const newClientId = (): string => uuid()

const parseClaims = (payload: unknown): SessionClaims => {
  const result = sessionClaimsValidator.safeParse(payload)

  if (!result.success) {
    throw new Error("Invalid session claims")
  }

  return result.data
}

export const mintToken = async (
  sub: string,
  role: SessionRole,
): Promise<SessionResponse> => {
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + (role === SESSION_ROLES.MANAGER ? MANAGER_TTL : PLAYER_TTL)

  const token = await sign({ sub, role, iat, exp }, jwtSecret, ALGORITHM)

  return { token, clientId: sub, role, expiresAt: exp }
}

export const verifyToken = async (token: string): Promise<SessionClaims> =>
  parseClaims(await verify(token, jwtSecret, ALGORITHM))

export const verifyIgnoringExpiry = async (
  token: string,
): Promise<SessionClaims> =>
  parseClaims(await verify(token, jwtSecret, { alg: ALGORITHM, exp: false }))

const JOIN_TICKET_TTL = 60 * 5

export const mintJoinTicket = (
  sub: string,
  gameId: string,
  username?: string,
): Promise<string> => {
  const iat = Math.floor(Date.now() / 1000)

  return sign(
    { sub, gameId, username, iat, exp: iat + JOIN_TICKET_TTL },
    jwtSecret,
    ALGORITHM,
  )
}

export const verifyJoinTicket = async (
  ticket: string,
): Promise<JoinTicketClaims> => {
  const result = joinTicketClaimsValidator.safeParse(
    await verify(ticket, jwtSecret, ALGORITHM),
  )

  if (!result.success) {
    throw new Error("Invalid join ticket")
  }

  return result.data
}

/** IQ (CU 2.2, étape 5) : ticket de séance, valable 5 minutes. */
export const mintSeanceTicket = (
  claims: Pick<
    SeanceTicketClaims,
    "sub" | "idSeance" | "idParticipation" | "pseudo"
  >,
): Promise<{ ticket: string; jti: string; exp: number }> => {
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + JOIN_TICKET_TTL
  const jti = uuid()

  return sign(
    { ...claims, typ: "seance", jti, iat, exp },
    jwtSecret,
    ALGORITHM,
  ).then((ticket) => ({ ticket, jti, exp }))
}

export type TicketLu =
  | { type: "seance"; claims: SeanceTicketClaims }
  | { type: "partie"; claims: JoinTicketClaims }

/**
 * IQ : lit le ticket de player:login. Un ticket de séance (CU 2.2) et un ticket
 * de partie Razzia ont des formes disjointes. Lève une erreur si la signature,
 * l'expiration ou la forme ne conviennent pas.
 */
export const lireTicket = async (ticket: string): Promise<TicketLu> => {
  const payload = await verify(ticket, jwtSecret, ALGORITHM)
  const seance = seanceTicketClaimsValidator.safeParse(payload)

  if (seance.success) {
    return { type: "seance", claims: seance.data }
  }

  const partie = joinTicketClaimsValidator.safeParse(payload)

  if (partie.success) {
    return { type: "partie", claims: partie.data }
  }

  throw new Error("Invalid join ticket")
}
