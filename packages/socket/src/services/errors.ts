import { StatusCodes } from "http-status-codes"

type DomainErrorStatus =
  | StatusCodes.BAD_REQUEST
  | StatusCodes.FORBIDDEN
  | StatusCodes.NOT_FOUND
  | StatusCodes.CONFLICT
  | StatusCodes.GONE
  | StatusCodes.REQUEST_TOO_LONG
  | StatusCodes.UNSUPPORTED_MEDIA_TYPE
  | StatusCodes.UNPROCESSABLE_ENTITY
  | StatusCodes.INTERNAL_SERVER_ERROR

export class DomainError extends Error {
  readonly key: string
  readonly status: DomainErrorStatus
  /** IQ : champs ajoutés au corps de la réponse (ex. suggestion de pseudo). */
  readonly details: Record<string, unknown>

  constructor(
    key: string,
    status: DomainErrorStatus,
    details: Record<string, unknown> = {},
  ) {
    super(key)
    this.key = key
    this.status = status
    this.details = details
  }
}

export const notFound = (key: string) =>
  new DomainError(key, StatusCodes.NOT_FOUND)

export const invalidInput = (key: string) =>
  new DomainError(key, StatusCodes.BAD_REQUEST)

export const forbidden = (key: string) =>
  new DomainError(key, StatusCodes.FORBIDDEN)

export const conflict = (key: string, details?: Record<string, unknown>) =>
  new DomainError(key, StatusCodes.CONFLICT, details)

/** IQ (CU 2.2, cas 5c) : ressource qui a existé mais n'est plus disponible. */
export const gone = (key: string) => new DomainError(key, StatusCodes.GONE)

export const tooLarge = (key: string) =>
  new DomainError(key, StatusCodes.REQUEST_TOO_LONG)

export const unprocessable = (key: string) =>
  new DomainError(key, StatusCodes.UNPROCESSABLE_ENTITY)

export const unsupportedMediaType = (key: string) =>
  new DomainError(key, StatusCodes.UNSUPPORTED_MEDIA_TYPE)

export const serverError = (key: string) =>
  new DomainError(key, StatusCodes.INTERNAL_SERVER_ERROR)
