import { zValidator } from "@hono/zod-validator"
import { StatusCodes } from "http-status-codes"
import {
  ouvrirSeanceValidator,
  rejoindreSeanceValidator,
  seanceParamsValidator,
} from "@razzia/common/validators/seance"
import { apiFactory } from "@razzia/socket/api/factory"
import { requireManager, requireSession } from "@razzia/socket/api/middleware"
import { i18nHook } from "@razzia/socket/api/validation"
import { utilisateurCourant } from "@razzia/socket/services/cours"
import {
  inscrire,
  obtenirMaParticipation,
} from "@razzia/socket/services/participation"
import { ouvrirSeance, terminerSeance } from "@razzia/socket/services/seance"

/** Routes des CU 2.1 et 2.2 (dossier de conception, Tableau 30). */
const routes = apiFactory
  .createApp()
  // Animateur : en attendant le rôle ENSEIGNANT issu du LDAP (CU 1.1).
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
  // Reconnexion (SCRUM-26) : pseudo de la session déjà inscrite, 404 sinon
  // et 403 pour l'enseignant.
  .get(
    "/:idSeance/participants/moi",
    requireSession,
    zValidator("param", seanceParamsValidator, i18nHook),
    async (c) => {
      const { sub, role } = c.get("claims")

      return c.json(
        await obtenirMaParticipation(c.req.valid("param").idSeance, {
          clientId: sub,
          role,
        }),
      )
    },
  )
  // Étudiant (CU 2.2, étapes 4 et 5) : 201 inscrit, 200 déjà inscrit.
  .post(
    "/:idSeance/participants",
    requireSession,
    zValidator("param", seanceParamsValidator, i18nHook),
    zValidator("json", rejoindreSeanceValidator, i18nHook),
    async (c) => {
      const { sub, role } = c.get("claims")
      const { dejaInscrit, ...inscrit } = await inscrire(
        c.req.valid("param").idSeance,
        { clientId: sub, role },
        c.req.valid("json").pseudo,
      )

      return c.json(inscrit, dejaInscrit ? StatusCodes.OK : StatusCodes.CREATED)
    },
  )

export const seancesRoutes = routes
