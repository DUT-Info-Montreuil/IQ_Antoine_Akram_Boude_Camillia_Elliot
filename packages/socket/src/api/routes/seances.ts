import { zValidator } from "@hono/zod-validator"
import { StatusCodes } from "http-status-codes"

import {
    ouvrirSeanceValidator,
    rejoindreSeanceValidator,
    seanceParamsValidator,
} from "@razzia/common/validators/seance"

import { apiFactory } from "@razzia/socket/api/factory"
import {
    requireManager,
    requireSession,
} from "@razzia/socket/api/middleware"
import { i18nHook } from "@razzia/socket/api/validation"
import { utilisateurCourant } from "@razzia/socket/services/cours"

import {
    inscrire,
    obtenirMaParticipation,
} from "@razzia/socket/services/participation"

import {
    ouvrirSeance,
    terminerSeance,
} from "@razzia/socket/services/seance"

/** Routes des CU 2.1 et 2.2. */
const routes = apiFactory
    .createApp()

    // Animateur : ouverture de séance.
    .post(
        "/",
        requireManager,
        zValidator("json", ouvrirSeanceValidator, i18nHook),
        async (c) =>
            c.json(
                await ouvrirSeance(
                    c.req.valid("json").idCours,
                    await utilisateurCourant(),
                    c.get("claims").sub,
                ),
                StatusCodes.CREATED,
            ),
    )

    // Animateur : fin de séance.
    .post(
        "/:idSeance/fin",
        requireManager,
        zValidator("param", seanceParamsValidator, i18nHook),
        async (c) =>
            c.json(
                await terminerSeance(
                    c.req.valid("param").idSeance,
                    await utilisateurCourant(),
                ),
            ),
    )

    // SCRUM-26 : retrouver le pseudo de l'étudiant déjà inscrit.
    .get(
        "/:idSeance/participants/moi",
        requireSession,
        zValidator("param", seanceParamsValidator, i18nHook),
        async (c) => {
            const { sub, role } = c.get("claims")

            return c.json(
                await obtenirMaParticipation(
                    c.req.valid("param").idSeance,
                    {
                        clientId: sub,
                        role,
                    },
                ),
                StatusCodes.OK,
            )
        },
    )

    // Étudiant : inscription à la séance.
    .post(
        "/:idSeance/participants",
        requireSession,
        zValidator("param", seanceParamsValidator, i18nHook),
        zValidator("json", rejoindreSeanceValidator, i18nHook),
        async (c) => {
            const { sub, role } = c.get("claims")

            const { dejaInscrit, ...inscrit } = await inscrire(
                c.req.valid("param").idSeance,
                {
                    clientId: sub,
                    role,
                },
                c.req.valid("json").pseudo,
            )

            return c.json(
                inscrit,
                dejaInscrit
                    ? StatusCodes.OK
                    : StatusCodes.CREATED,
            )
        },
    )

export const seancesRoutes = routes