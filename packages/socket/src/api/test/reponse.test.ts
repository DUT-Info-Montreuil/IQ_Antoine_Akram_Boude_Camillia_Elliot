import type { PGlite } from "@electric-sql/pglite"
import fs from "fs"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import type { Socket } from "@razzia/common/types/game/socket"
import type { QuestionSaisie, QuizSaisie } from "@razzia/common/validators/quiz"
import type { CrochetsQuestion } from "@razzia/socket/services/game/round-manager"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import { app } from "@razzia/socket/app"
import { mintToken } from "@razzia/socket/services/auth"
import { getPath } from "@razzia/socket/services/config"
import Game from "@razzia/socket/services/game"
import { setIo } from "@razzia/socket/services/io"
import Registry from "@razzia/socket/services/registry"
import { repondre } from "@razzia/socket/services/reponse"
import {
  ouvrirQuiz,
  seanceOuverte,
  versMoteur,
  viderSeancesOuvertes,
} from "@razzia/socket/services/seance"
import { creerBaseTest } from "@razzia/socket/test/db"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import * as attente from "@razzia/socket/utils/attente"

const PDF = Buffer.from(
  [
    "%PDF-1.4",
    "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
    "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj",
    "trailer<</Root 1 0 R>>",
    "%%EOF",
  ].join("\n"),
)

const OPTIONS = {
  delaiLecture: 3,
  penalite: 0,
  // Points partiels : bonnes réponses cochées moins les mauvaises.
  modeScore: "EQUILIBRE",
  categorie: "",
  note: "",
  media: null,
} as const

/** QCM de 30 s : A (600) et C (400) justes, B fausse. */
const QCM: QuestionSaisie = {
  type: "QCM",
  enonce: "Quels modèles sont NoSQL ?",
  dureeSecondes: 30,
  pointsMax: 1000,
  propositions: [
    { libelle: "Clé-valeur", estCorrecte: true, points: 600 },
    { libelle: "Relationnel", estCorrecte: false, points: 0 },
    { libelle: "Document", estCorrecte: true, points: 400 },
  ],
  paires: [],
  expressions: [],
  options: OPTIONS,
}

const quiz: QuizSaisie = {
  titre: "Quiz 1",
  apresPage: 1,
  rang: 0,
  modeAffichage: "CLASSEMENT",
  afficherLeaderboard: true,
  sertNotation: true,
  optionsPartie: { pseudosGeneres: false, reponsesSeulement: false },
  questions: [QCM, { ...QCM, enonce: "Deuxième question" }],
}

const ANIMATEUR = { clientId: "manager", role: SESSION_ROLES.MANAGER }

let token = ""

const contexte = {} as {
  base: PGlite
  fake: ReturnType<typeof createFakeIo>
  partie: Game
  crochets: CrochetsQuestion
  selectAnswer: ReturnType<typeof vi.spyOn>
}

const appel = (chemin: string, corps?: unknown) =>
  app.request(`/api${chemin}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  })

const etudiant = (clientId: string, pseudo: string) => {
  const socket = contexte.fake.createSocket(`socket-${clientId}`, clientId)

  socket.data.role = SESSION_ROLES.PLAYER
  contexte.partie.join(socket, pseudo)

  return socket
}

/** Ouvre la question d'indice donné comme le ferait le moteur au passage en SELECT_ANSWER. */
const ouvrirQuestion = async (indice = 0) => {
  Object.defineProperty(contexte.partie, "accepteReponses", {
    value: true,
    configurable: true,
  })
  await contexte.crochets.ouverture?.(indice)
}

const fermerQuestion = async () => {
  Object.defineProperty(contexte.partie, "accepteReponses", {
    value: false,
    configurable: true,
  })
  await contexte.crochets.cloture?.(0)
}

const erreur = (socket: Socket) =>
  contexte.fake.lastEvent(socket.id, EVENTS.GAME.ERROR_MESSAGE)?.data

const lignes = async (sql: string) =>
  (await contexte.base.query<Record<string, unknown>>(sql)).rows

beforeAll(async () => {
  ;({ token } = await mintToken("manager", SESSION_ROLES.MANAGER))
})

beforeEach(async () => {
  contexte.base = await creerBaseTest()
  contexte.fake = createFakeIo()
  Object.assign(contexte.fake.io, { sockets: { sockets: new Map() } })
  setIo(contexte.fake.io)

  const form = new FormData()

  form.append("fichier", new File([new Uint8Array(PDF)], "c.pdf"))
  form.append("titre", "R5.A.10")
  await app.request("/api/cours", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  await appel("/cours/1/quiz", quiz)

  const setCrochets = vi.spyOn(Game.prototype, "setCrochets")

  contexte.selectAnswer = vi.spyOn(Game.prototype, "selectAnswer")

  const { idSeance } = (await (
    await appel("/seances", { idCours: 1 })
  ).json()) as {
    idSeance: number
  }
  const { gameId } = await ouvrirQuiz({ idSeance, idQuiz: 1 }, ANIMATEUR)

  const partie = Registry.getInstance().getGameById(gameId)

  if (!partie) {
    throw new Error("Partie de la séance introuvable")
  }

  contexte.partie = partie
  ;[[contexte.crochets]] = setCrochets.mock.calls
})

afterEach(async () => {
  vi.restoreAllMocks()
  viderSeancesOuvertes()

  for (const game of Registry.getInstance().getAllGames()) {
    Registry.getInstance().removeGame(game.gameId)
  }

  await contexte.base.close()
  fs.rmSync(getPath("pdf"), { recursive: true, force: true })
})

describe("lancements (CU 2.1, étapes 4 et 6)", () => {
  it("enregistre l'ouverture avec sa clôture prévue, puis la clôture", async () => {
    const avant = Date.now()

    await ouvrirQuestion()

    const [ouvert] = await lignes(
      "SELECT id_question, statut, date_cloture_prevue FROM lancement",
    )

    expect(ouvert).toMatchObject({ id_question: 1, statut: "OUVERTE" })
    expect(
      (ouvert.date_cloture_prevue as Date).getTime() - avant,
    ).toBeGreaterThanOrEqual(30_000 - 50)

    await fermerQuestion()

    expect(
      await lignes(
        "SELECT statut, date_cloture IS NOT NULL AS close FROM lancement",
      ),
    ).toEqual([{ statut: "CLOSE", close: true }])
  })

  it("clôt en base une question interrompue par la fin de séance", async () => {
    await ouvrirQuestion()
    await appel("/seances/1/fin")

    expect(await lignes("SELECT statut FROM lancement")).toEqual([
      { statut: "CLOSE" },
    ])
  })
})

describe("réponses à un QCM (CU 2.3)", () => {
  it("note la réponse, l'écrit en base, puis la transmet au moteur avec les points IQ", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0, 2])

    const [ligne] = await lignes(
      "SELECT contenu, points_reponse, points_classement, taux_reussite, mode_correction, temps_restant_ms FROM reponse",
    )

    expect(ligne).toMatchObject({
      contenu: [1, 3],
      points_reponse: 1000,
      taux_reussite: 1,
      mode_correction: "AUTO",
    })
    // Réponse quasi immédiate : près du double des points de réponse.
    expect(ligne.points_classement as number).toBeGreaterThan(1990)
    // SCRUM-32 : le moteur classe avec les points de la base et le temps de réponse.
    expect(contexte.selectAnswer).toHaveBeenLastCalledWith(lacle, [0, 2], {
      points: ligne.points_classement,
      tempsReponseMs: 30_000 - (ligne.temps_restant_ms as number),
    })
    expect(
      await lignes(
        "SELECT p.pseudo, u.login, u.role FROM participation p JOIN utilisateur u ON u.id_utilisateur = p.id_etudiant",
      ),
    ).toEqual([{ pseudo: "LaClé", login: "razzia:lacle", role: "ETUDIANT" }])
  })

  it("donne des points partiels et 0 à une mauvaise réponse", async () => {
    const a = etudiant("a", "Alice")
    const b = etudiant("b", "Bob")

    await ouvrirQuestion()
    await repondre(contexte.partie, a, [0])
    await repondre(contexte.partie, b, [1])

    expect(
      await lignes(
        "SELECT points_reponse, taux_reussite FROM reponse ORDER BY id_reponse",
      ),
    ).toEqual([
      { points_reponse: 600, taux_reussite: 0.6 },
      { points_reponse: 0, taux_reussite: 0 },
    ])
  })

  it("refuse une deuxième réponse à la même question", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0])
    await repondre(contexte.partie, lacle, [2])

    expect(erreur(lacle)).toBe("errors:reponse.dejaEnregistree")
    expect(await lignes("SELECT contenu FROM reponse")).toEqual([
      { contenu: [1] },
    ])
  })

  it.each([
    {
      cas: "avant l'ouverture",
      avant: () => Promise.resolve(),
      cle: "errors:reponse.tempsEcoule",
    },
    {
      cas: "après la clôture",
      avant: async () => {
        await ouvrirQuestion()
        await fermerQuestion()
      },
      cle: "errors:reponse.tempsEcoule",
    },
  ])("refuse une réponse $cas", async ({ avant, cle }) => {
    const lacle = etudiant("lacle", "LaClé")

    await avant()
    await repondre(contexte.partie, lacle, [0])

    expect(erreur(lacle)).toBe(cle)
    expect(await lignes("SELECT * FROM reponse")).toEqual([])
  })

  it("refuse une réponse arrivée après la clôture prévue, même si le minuteur tarde", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(Date.now() + 31_000)
    await repondre(contexte.partie, lacle, [0])
    vi.useRealTimers()

    expect(erreur(lacle)).toBe("errors:reponse.tempsEcoule")
  })

  it("refuse un étudiant qui ne participe pas et un contenu mal formé", async () => {
    const intrus = contexte.fake.createSocket("socket-intrus", "intrus")
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    await repondre(contexte.partie, intrus, [0])
    await repondre(contexte.partie, lacle, [7])

    expect(erreur(intrus)).toBe("errors:reponse.nonInscrit")
    expect(erreur(lacle)).toBe("errors:reponse.contenuInvalide")
    expect(await lignes("SELECT * FROM reponse")).toEqual([])
  })

  it("garde une seule participation par étudiant sur toute la séance", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion(0)
    await repondre(contexte.partie, lacle, [0])
    await fermerQuestion()
    await ouvrirQuestion(1)
    await repondre(contexte.partie, lacle, [2])

    expect(
      await lignes(
        "SELECT count(DISTINCT id_participation)::int AS participations, count(*)::int AS reponses FROM reponse",
      ),
    ).toEqual([{ participations: 1, reponses: 2 }])
  })

  it("laisse une partie Razzia classique au calcul d'origine", async () => {
    const razzia = new Game(contexte.fake.io, "manager", {
      gameMode: "quiz",
      subject: "Razzia",
      questions: [],
    })
    const socket = contexte.fake.createSocket("s", "s")

    await repondre(razzia, socket, [0])

    expect(contexte.selectAnswer).toHaveBeenLastCalledWith(socket, [0])
  })
})

describe("clôture d'une question (SCRUM-31)", () => {
  it("attend une réponse reçue à temps avant de passer le lancement en CLOSE", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()

    // Admise tout de suite, écrite en base pendant la clôture.
    const envoi = repondre(contexte.partie, lacle, [0, 2])

    await fermerQuestion()

    expect(
      await lignes(
        "SELECT l.statut, r.date_reponse <= l.date_cloture AS avant FROM reponse r JOIN lancement l USING (id_lancement)",
      ),
    ).toEqual([{ statut: "CLOSE", avant: true }])
    expect(contexte.selectAnswer).toHaveBeenCalledWith(lacle, [0, 2], {
      points: expect.any(Number) as number,
      tempsReponseMs: expect.any(Number) as number,
    })

    await envoi

    expect(erreur(lacle)).toBeUndefined()
  })

  it("refuse et retire une réponse dont l'écriture finit après la clôture", async () => {
    const lacle = etudiant("lacle", "LaClé")

    // Base trop lente : la clôture n'attend plus la réponse.
    vi.spyOn(attente, "attendreAuPlus").mockResolvedValue(false)
    await ouvrirQuestion()

    const envoi = repondre(contexte.partie, lacle, [0, 2])

    await fermerQuestion()
    await envoi

    expect(erreur(lacle)).toBe("errors:reponse.tempsEcoule")
    expect(contexte.selectAnswer).not.toHaveBeenCalled()
    expect(await lignes("SELECT * FROM reponse")).toEqual([])
    expect(await lignes("SELECT statut FROM lancement")).toEqual([
      { statut: "CLOSE" },
    ])
  })

  it("refuse une réponse arrivée pendant la clôture, sans rien écrire", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()

    const cloture = fermerQuestion()

    await repondre(contexte.partie, lacle, [0])
    await cloture

    expect(erreur(lacle)).toBe("errors:reponse.tempsEcoule")
    expect(await lignes("SELECT * FROM reponse")).toEqual([])
  })

  it("garde la date de la clôture anticipée si la séance se termine ensuite", async () => {
    await ouvrirQuestion()
    await fermerQuestion()

    const [close] = await lignes("SELECT date_cloture FROM lancement")

    await appel("/seances/1/fin")

    expect(await lignes("SELECT date_cloture FROM lancement")).toEqual([close])
  })

  it("enregistre une clôture anticipée avant la clôture prévue", async () => {
    await ouvrirQuestion()
    await fermerQuestion()

    expect(
      await lignes(
        "SELECT statut, date_cloture < date_cloture_prevue AS anticipee FROM lancement",
      ),
    ).toEqual([{ statut: "CLOSE", anticipee: true }])
  })
})

describe("lancer une question (SCRUM-27)", () => {
  const reglages = (corps: unknown) =>
    app.request(`/api/games/${contexte.partie.gameId}/settings`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(corps),
    })

  it("enregistre comme clôture prévue l'échéance du minuteur du moteur", async () => {
    const echeance = new Date(Date.now() + 29_987)

    await contexte.crochets.ouverture?.(0, echeance)

    const [ouvert] = await lignes(
      "SELECT statut, date_cloture_prevue FROM lancement",
    )

    expect(ouvert.statut).toBe("OUVERTE")
    expect((ouvert.date_cloture_prevue as Date).getTime()).toBe(
      echeance.getTime(),
    )
    expect(seanceOuverte(1)?.lancement).toMatchObject({
      indice: 0,
      dateCloturePrevue: echeance,
    })
  })

  it("refuse d'ouvrir une question absente du barème, sans rien écrire", async () => {
    await expect(contexte.crochets.ouverture?.(5)).rejects.toMatchObject({
      message: "errors:seance.lancementImpossible",
    })
    expect(await lignes("SELECT * FROM lancement")).toEqual([])
    expect(seanceOuverte(1)?.lancement).toBeNull()
  })

  it("clôt aussitôt un lancement écrit après la fin de la séance", async () => {
    const { crochets } = contexte

    await appel("/seances/1/fin")
    await crochets.ouverture?.(0)

    expect(
      await lignes(
        "SELECT statut, date_cloture IS NOT NULL AS close FROM lancement",
      ),
    ).toEqual([{ statut: "CLOSE", close: true }])

    // La clôture de cette partie ne touche plus à rien.
    await expect(crochets.cloture?.(0)).resolves.toBeUndefined()
  })

  it("laisse au quiz suivant l'état de la séance quand l'ancien se clôt", async () => {
    const ancien = contexte.crochets
    const setCrochets = vi.spyOn(Game.prototype, "setCrochets")

    await ouvrirQuiz({ idSeance: 1, idQuiz: 1 }, ANIMATEUR)

    const [nouveaux] = setCrochets.mock.calls.at(-1) ?? []

    await nouveaux?.ouverture?.(0)

    const ouvert = seanceOuverte(1)?.lancement

    expect(ouvert).not.toBeNull()

    // L'ancienne partie se clôt (retirée du registre) après coup.
    await ancien.cloture?.(0)

    expect(seanceOuverte(1)?.lancement).toEqual(ouvert)
    expect(await lignes("SELECT statut FROM lancement")).toEqual([
      { statut: "OUVERTE" },
    ])
  })

  it("coupe l'avance automatique d'une partie de séance, même demandée", async () => {
    expect(contexte.partie.settings.autoAdvance.enable).toBe(false)

    const reponseHttp = await reglages({
      generatedUsernames: false,
      answersOnly: false,
      autoAdvance: { enable: true, responsesDelay: 5, leaderboardDelay: 5 },
    })

    expect(reponseHttp.status).toBe(200)
    expect(await reponseHttp.json()).toMatchObject({
      settings: { autoAdvance: { enable: false } },
    })
    expect(contexte.partie.settings.autoAdvance.enable).toBe(false)
  })

  it("borne le délai de lecture et la durée lus en base", () => {
    const question = (options: Record<string, unknown>, duree: number) => ({
      type: "QCM",
      enonce: "Q",
      dureeSecondes: duree,
      pointsMax: 1000,
      propositions: [
        { libelle: "A", estCorrecte: true, points: 1000 },
        { libelle: "B", estCorrecte: false, points: 0 },
      ],
      options: { ...OPTIONS, ...options },
    })
    const quizz = versMoteur({
      titre: "Q",
      questions: [
        question({ delaiLecture: 0 }, 2),
        question({ delaiLecture: 60 }, 900),
        question({ delaiLecture: null }, 30),
        question({ delaiLecture: "5" }, 30),
        question({ delaiLecture: 7 }, 45),
      ],
    } as unknown as Parameters<typeof versMoteur>[0])

    expect(quizz.questions.map((q) => [q.cooldown, q.time])).toEqual([
      [3, 5],
      [15, 300],
      [3, 30],
      [3, 30],
      [7, 45],
    ])
  })

  it("joue la question avec le vrai moteur : base et minuteur sur la même échéance", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "Date"] })

    try {
      const manager = contexte.fake.createSocket("socket-manager", "manager")

      contexte.partie.reconnect(manager)

      const lacle = etudiant("lacle", "LaClé")

      void contexte.partie.start(manager)
      // Début (3 s), décompte (3 s), annonce (2 s), lecture (3 s).
      await vi.advanceTimersByTimeAsync(11_000)
      // L'écriture du lancement en base se termine.
      await vi.waitFor(() => {
        expect(contexte.partie.accepteReponses).toBe(true)
      })

      const ouvertLe = Date.now()
      const [ouvert] = await lignes(
        "SELECT statut, date_cloture_prevue FROM lancement",
      )

      expect(ouvert.statut).toBe("OUVERTE")
      expect(
        (ouvert.date_cloture_prevue as Date).getTime() - ouvertLe,
      ).toBeLessThanOrEqual(30_000)
      expect(contexte.fake.lastStatus(contexte.partie.gameId)).toMatchObject({
        name: STATUS.SELECT_ANSWER,
        data: { time: 30 },
      })

      await vi.advanceTimersByTimeAsync(
        (ouvert.date_cloture_prevue as Date).getTime() - Date.now() - 1,
      )

      expect(contexte.partie.accepteReponses).toBe(true)

      await vi.advanceTimersByTimeAsync(1)

      expect(contexte.partie.accepteReponses).toBe(false)
      await vi.waitFor(async () => {
        expect(await lignes("SELECT statut FROM lancement")).toEqual([
          { statut: "CLOSE" },
        ])
      })
      expect(erreur(lacle)).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("calculer le score (SCRUM-32)", () => {
  it("retire la pénalité saisie dans E4 au classement d'une mauvaise réponse, pas à la note", async () => {
    await contexte.base.query(
      `UPDATE question SET options = jsonb_set(options, '{penalite}', '150')`,
    )

    const setCrochets = vi.spyOn(Game.prototype, "setCrochets")
    const { gameId } = await ouvrirQuiz({ idSeance: 1, idQuiz: 1 }, ANIMATEUR)
    const partie = Registry.getInstance().getGameById(gameId)
    const [crochets] = setCrochets.mock.calls.at(-1) ?? []

    if (!partie) {
      throw new Error("Partie du quiz rouvert introuvable")
    }

    expect(seanceOuverte(1)?.questions[0]).toMatchObject({ penalite: 150 })

    contexte.partie = partie
    Object.defineProperty(contexte.partie, "accepteReponses", {
      value: true,
      configurable: true,
    })
    await crochets?.ouverture?.(0)

    const lacle = etudiant("lacle", "LaClé")

    // Seule la proposition fausse : 0 point.
    await repondre(contexte.partie, lacle, [1])

    expect(
      await lignes(
        "SELECT points_reponse, points_classement, taux_reussite FROM reponse",
      ),
    ).toEqual([
      { points_reponse: 0, points_classement: -150, taux_reussite: 0 },
    ])
    expect(contexte.selectAnswer).toHaveBeenLastCalledWith(lacle, [1], {
      points: -150,
      tempsReponseMs: expect.any(Number) as number,
    })
  })

  it("enregistre une note sans rapidité et des points de classement avec", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0, 2])

    const [ligne] = await lignes(
      "SELECT points_reponse, points_classement, temps_restant_ms FROM reponse",
    )
    const restant = ligne.temps_restant_ms as number

    expect(ligne.points_reponse).toBe(1000)
    expect(ligne.points_classement).toBe(
      Math.round(1000 * (1 + Math.min(restant / 30_000, 1))),
    )
  })
})

describe("afficher le résultat après question (SCRUM-33)", () => {
  it("compte les réponses enregistrées en base pour la question close", async () => {
    const lacle = etudiant("lacle", "LaClé")
    const bob = etudiant("bob", "Bob")
    const carole = etudiant("carole", "Carole")
    const dede = etudiant("dede", "Dédé")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0, 2])
    await repondre(contexte.partie, bob, [0, 1])
    await repondre(contexte.partie, carole, [2])
    await repondre(contexte.partie, dede, [])
    await fermerQuestion()

    const enBase = await lignes(
      "SELECT contenu FROM reponse ORDER BY id_reponse",
    )

    expect(enBase).toHaveLength(4)
    await expect(contexte.crochets.statistiques?.(0)).resolves.toEqual({
      // Clé-valeur : LaClé, Bob ; Relationnel : Bob ; Document : LaClé, Carole.
      parProposition: [2, 1, 2],
      total: 4,
    })
  })

  it("ne compte que les réponses de la question close, pas celles d'une autre", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0, 2])
    await fermerQuestion()
    await ouvrirQuestion(1)
    await repondre(contexte.partie, lacle, [1])
    await contexte.crochets.cloture?.(1)

    await expect(contexte.crochets.statistiques?.(1)).resolves.toEqual({
      parProposition: [0, 1, 0],
      total: 1,
    })
    // La question 0 n'est plus la dernière close : le moteur retombe sur ses réponses.
    await expect(contexte.crochets.statistiques?.(0)).rejects.toThrow()
  })

  it("ignore un contenu mal formé ou une proposition inconnue sans fausser le total", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0])
    await fermerQuestion()
    const [{ id }] = (await lignes(
      "SELECT id_proposition AS id FROM proposition ORDER BY id_question, ordre LIMIT 1",
    )) as Array<{ id: number }>

    await contexte.base.query(
      `UPDATE reponse SET contenu = '[999, ${id}, ${id}]'::jsonb`,
    )

    await expect(contexte.crochets.statistiques?.(0)).resolves.toEqual({
      parProposition: [1, 0, 0],
      total: 1,
    })

    await contexte.base.query(`UPDATE reponse SET contenu = '"texte"'::jsonb`)

    await expect(contexte.crochets.statistiques?.(0)).resolves.toEqual({
      parProposition: [0, 0, 0],
      total: 1,
    })
  })

  it("refuse les statistiques avant toute clôture", async () => {
    await ouvrirQuestion()

    await expect(contexte.crochets.statistiques?.(0)).rejects.toThrow()
  })

  it("règle le moteur sur le mode d'affichage du quiz (E4)", async () => {
    await contexte.base.query(`UPDATE quiz SET mode_affichage = 'STATISTIQUES'`)

    const definirAffichage = vi.spyOn(Game.prototype, "definirAffichage")

    await ouvrirQuiz({ idSeance: 1, idQuiz: 1 }, ANIMATEUR)

    expect(definirAffichage).toHaveBeenLastCalledWith("STATISTIQUES")
  })
})

describe("consulter son résultat et son rang (SCRUM-36)", () => {
  /** Pénalité de 150 sur les deux questions du quiz. */
  const avecPenalite = () =>
    contexte.base.query(
      `UPDATE question SET options = jsonb_set(options, '{penalite}', '150')`,
    )

  it("recalcule en base les points de la question, le total et le temps de chaque participant", async () => {
    const lacle = etudiant("lacle", "LaClé")
    const bob = etudiant("bob", "Bob")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0, 2])
    await repondre(contexte.partie, bob, [0])
    await fermerQuestion()

    const q1 = await lignes(
      `SELECT p.pseudo, r.points_classement, r.temps_restant_ms
         FROM reponse r
         JOIN participation p ON p.id_participation = r.id_participation`,
    )
    const ligneDe = (pseudo: string) => {
      const ligne = q1.find((l) => l.pseudo === pseudo)

      return {
        points: ligne?.points_classement as number,
        temps: 30_000 - (ligne?.temps_restant_ms as number),
      }
    }
    const scores = await contexte.crochets.scores?.(0)

    expect(scores?.get("lacle")).toEqual({
      pointsQuestion: ligneDe("LaClé").points,
      total: ligneDe("LaClé").points,
      tempsCumuleMs: ligneDe("LaClé").temps,
    })
    expect(scores?.get("bob")).toEqual({
      pointsQuestion: ligneDe("Bob").points,
      total: ligneDe("Bob").points,
      tempsCumuleMs: ligneDe("Bob").temps,
    })

    // Question 2 : Bob ne répond pas, elle lui compte toute sa durée.
    await ouvrirQuestion(1)
    await repondre(contexte.partie, lacle, [0, 2])
    await contexte.crochets.cloture?.(1)

    const [{ somme }] = (await lignes(
      `SELECT SUM(r.points_classement)::int AS somme FROM reponse r
         JOIN participation p ON p.id_participation = r.id_participation
        WHERE p.pseudo = 'LaClé'`,
    )) as Array<{ somme: number }>
    const apres = await contexte.crochets.scores?.(1)

    expect(apres?.get("lacle")?.total).toBe(somme)
    expect(apres?.get("bob")).toEqual({
      pointsQuestion: 0,
      total: ligneDe("Bob").points,
      tempsCumuleMs: ligneDe("Bob").temps + 30_000,
    })
  })

  it("garde la pénalité de la question et ne fait pas passer le total sous 0", async () => {
    await avecPenalite()

    const setCrochets = vi.spyOn(Game.prototype, "setCrochets")
    const { gameId } = await ouvrirQuiz({ idSeance: 1, idQuiz: 1 }, ANIMATEUR)
    const partie = Registry.getInstance().getGameById(gameId)
    const [crochets] = setCrochets.mock.calls.at(-1) ?? []

    if (!partie || !crochets) {
      throw new Error("Partie du quiz rouvert introuvable")
    }

    contexte.partie = partie
    contexte.crochets = crochets

    const lacle = etudiant("lacle", "LaClé")

    // Q1 : fausse (−150, total 0) ; Q2 : juste.
    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [1])
    await fermerQuestion()

    expect((await contexte.crochets.scores?.(0))?.get("lacle")).toMatchObject({
      pointsQuestion: -150,
      total: 0,
    })

    await ouvrirQuestion(1)
    await repondre(contexte.partie, lacle, [0, 2])
    await contexte.crochets.cloture?.(1)

    const [{ points }] = (await lignes(
      "SELECT points_classement AS points FROM reponse ORDER BY id_reponse DESC LIMIT 1",
    )) as Array<{ points: number }>

    expect((await contexte.crochets.scores?.(1))?.get("lacle")).toMatchObject({
      pointsQuestion: points,
      total: points,
    })
  })

  it("ne compte pas les questions d'un quiz précédent de la séance", async () => {
    const lacle = etudiant("lacle", "LaClé")

    await ouvrirQuestion()
    await repondre(contexte.partie, lacle, [0, 2])
    await fermerQuestion()

    const setCrochets = vi.spyOn(Game.prototype, "setCrochets")

    await ouvrirQuiz({ idSeance: 1, idQuiz: 1 }, ANIMATEUR)

    const [crochets] = setCrochets.mock.calls.at(-1) ?? []

    await crochets?.ouverture?.(0)
    await crochets?.cloture?.(0)

    expect((await crochets?.scores?.(0))?.get("lacle")).toEqual({
      pointsQuestion: 0,
      total: 0,
      tempsCumuleMs: 30_000,
    })
  })

  it("refuse les scores d'une question pas encore close", async () => {
    await ouvrirQuestion()

    await expect(contexte.crochets.scores?.(0)).rejects.toThrow()
  })
})
