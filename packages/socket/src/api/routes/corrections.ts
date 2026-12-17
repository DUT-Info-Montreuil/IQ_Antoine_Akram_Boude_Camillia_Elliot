import { zValidator } from "@hono/zod-validator"
import { StatusCodes } from "http-status-codes"
import { z } from "zod"

import { apiFactory } from "@razzia/socket/api/factory"
import { requireManager } from "@razzia/socket/api/middleware"
import { i18nHook } from "@razzia/socket/api/validation"

import { utilisateurCourant } from "@razzia/socket/services/cours"

import {
    corrigerReponsesLibres,
    listerReponsesACorriger,
} from "@razzia/socket/services/correction"

const lancementParams = z.object({
    idLancement: z.coerce.number().int().positive(),
})

const correctionBody = z.object({
    idsReponses: z
        .array(z.number().int().positive())
        .min(1)
        .max(500),

    points: z.number().int().nonnegative(),
})

/**
 * CU 2.4 — Routes de correction manuelle des réponses libres.
 */
const routes = apiFactory
    .createApp()
    .use(requireManager)

    // Liste des réponses à corriger.
    .get(
        "/:idLancement/reponses-a-corriger",
        zValidator("param", lancementParams, i18nHook),
        async (c) =>
            c.json(
                await listerReponsesACorriger(
                    c.req.valid("param").idLancement,
                    await utilisateurCourant(),
                ),
            ),
    )

    // Correction individuelle ou groupée.
    .post(
        "/:idLancement/corrections",
        zValidator("param", lancementParams, i18nHook),
        zValidator("json", correctionBody, i18nHook),
        async (c) => {
            const { idLancement } = c.req.valid("param")
            const { idsReponses, points } = c.req.valid("json")

            return c.json(
                await corrigerReponsesLibres(
                    idLancement,
                    idsReponses,
                    points,
                    await utilisateurCourant(),
                ),
                StatusCodes.OK,
            )
        },
    )

export const correctionsRoutes = routes