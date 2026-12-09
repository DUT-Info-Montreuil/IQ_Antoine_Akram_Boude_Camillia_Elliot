import { getConnInfo } from "@hono/node-server/conninfo"
import { zValidator } from "@hono/zod-validator"
import { type Context } from "hono"
import { StatusCodes } from "http-status-codes"
import { codeAccesParamsValidator } from "@razzia/common/validators/seance"
import { apiFactory } from "@razzia/socket/api/factory"
import { i18nHook } from "@razzia/socket/api/validation"
import { DomainError } from "@razzia/socket/services/errors"
import { consulterAcces } from "@razzia/socket/services/participation"
import { Limiteur } from "@razzia/socket/utils/limiteur"

/**
 * Cas 2b du CU 2.2 : au plus 60 codes faux par minute et par adresse. Seuls les
 * échecs comptent, et le seuil laisse de la marge aux fautes de frappe d'une
 * classe derrière une même adresse (Wi-Fi de l'IUT). Deviner un code ouvert
 * parmi le million possible prend alors en moyenne plus d'une journée.
 */
const ECHECS_PAR_MINUTE = 60
const MINUTE_MS = 60_000

export const limiteurAcces = new Limiteur(ECHECS_PAR_MINUTE, MINUTE_MS)

const adresse = (c: Context) => {
  try {
    return getConnInfo(c).remote.address ?? "inconnue"
  } catch {
    // Requête sans connexion réseau (tests) : une seule clé commune.
    return "inconnue"
  }
}

/**
 * GET /api/acces/{code} (CU 2.2, étape 2, Tableau 30) : public, sans session.
 * 400 code mal formé, 404 aucune séance en cours avec ce code, 429 trop de
 * codes faux depuis cette adresse.
 */
const routes = apiFactory.createApp().get(
  "/:code",
  async (c, next) => {
    if (limiteurAcces.estBloque(adresse(c))) {
      return c.json(
        { error: "errors:seance.tropDeTentatives" },
        StatusCodes.TOO_MANY_REQUESTS,
      )
    }

    await next()

    if (!c.res.ok) {
      limiteurAcces.compter(adresse(c))
    }

    return undefined
  },
  zValidator("param", codeAccesParamsValidator, i18nHook),
  async (c) => {
    try {
      return c.json(await consulterAcces(c.req.valid("param").code))
    } catch (error) {
      if (error instanceof DomainError) {
        return c.json({ error: error.key }, error.status)
      }

      throw error
    }
  },
)

export const accesRoutes = routes
