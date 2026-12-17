import { Hono } from "hono"
import { openapi, pageSwagger } from "@razzia/socket/api/openapi"
import { accesRoutes } from "@razzia/socket/api/routes/acces"
import { auth } from "@razzia/socket/api/routes/auth"
import { correctionsRoutes } from "@razzia/socket/api/routes/corrections"
import { coursRoutes } from "@razzia/socket/api/routes/cours"
import { games } from "@razzia/socket/api/routes/games"
import { media } from "@razzia/socket/api/routes/media"
import { quizRoutes } from "@razzia/socket/api/routes/quiz"
import { quizz } from "@razzia/socket/api/routes/quizz"
import { results } from "@razzia/socket/api/routes/results"
import { seancesRoutes } from "@razzia/socket/api/routes/seances"

const routes = new Hono()
  .get("/health", (c) => c.json({ status: "ok" }))
  .get("/openapi.json", (c) => c.json(openapi))
  .get("/docs", (c) => c.html(pageSwagger))
  .route("/auth", auth)
  .route("/quizz", quizz)
  .route("/results", results)
  .route("/games", games)
  .route("/media", media)
  .route("/cours", coursRoutes)
  .route("/quiz", quizRoutes)
  .route("/seances", seancesRoutes)
  .route("/corrections", correctionsRoutes)
  .route("/acces", accesRoutes)

export const api = routes

export type ApiType = typeof routes
