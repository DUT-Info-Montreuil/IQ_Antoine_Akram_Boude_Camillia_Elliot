import { z } from "zod"
import { pseudoSeanceValidator } from "@razzia/common/validators/pseudo"

/** Corps de POST /api/seances (CU 2.1, étape 1). */
export const ouvrirSeanceValidator = z.object({
  idCours: z.number().int().positive(),
})

export const seanceParamsValidator = z.object({
  idSeance: z.coerce.number().int().positive(),
})

/** Paramètre de GET /api/acces/{code} (CU 2.2, étape 2) : 6 chiffres. */
export const codeAccesParamsValidator = z.object({
  code: z.string().regex(/^[0-9]{6}$/u, "errors:seance.codeInvalide"),
})

/** Corps de POST /api/seances/{id}/participants (CU 2.2, étape 4). */
export const rejoindreSeanceValidator = z.object({
  pseudo: pseudoSeanceValidator,
})
