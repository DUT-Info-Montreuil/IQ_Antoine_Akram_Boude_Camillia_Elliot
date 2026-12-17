import type { PGlite } from "@electric-sql/pglite"
import fs from "fs"
import { StatusCodes } from "http-status-codes"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import type { SeanceTicketClaims, SessionRole } from "@razzia/common/types/auth"
import type { Socket } from "@razzia/common/types/game/socket"
import type { QuestionSaisie, QuizSaisie } from "@razzia/common/validators/quiz"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import {
  caracteres,
  FILTRE_MOTS_INTERDITS_ACTIF,
} from "@razzia/common/validators/pseudo"
import { limiteurAcces } from "@razzia/socket/api/routes/acces"
import { app } from "@razzia/socket/app"
import { lireTicket, mintToken } from "@razzia/socket/services/auth"
import { getPath } from "@razzia/socket/services/config"
import { setIo } from "@razzia/socket/services/io"
import {
  connecterParticipant,
  retirerDeLaSeance,
  viderTicketsUtilises,
} from "@razzia/socket/services/participation"
import Registry from "@razzia/socket/services/registry"
import { repondre } from "@razzia/socket/services/reponse"
import {
  ouvrirQuiz,
  seanceOuverte,
  viderSeancesOuvertes,
} from "@razzia/socket/services/seance"
import { creerBaseTest } from "@razzia/socket/test/db"
import { createFakeIo } from "@razzia/socket/test/fake-io"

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

const QCM: QuestionSaisie = {
  type: "QCM",
  enonce: "Quel modèle stocke des paires clé-valeur ?",
  dureeSecondes: 30,
  pointsMax: 1000,
  propositions: [
    { libelle: "Clé-valeur", estCorrecte: true, points: 1000 },
    { libelle: "Graphe", estCorrecte: false, points: 0 },
  ],
  paires: [],
  expressions: [],
  options: {
    delaiLecture: 3,
    penalite: 0,
    modeScore: "STRICT",
    categorie: "",
    note: "",
    media: null,
  },
}

const quiz = (pseudosGeneres: boolean): QuizSaisie => ({
  titre: "Quiz",
  apresPage: 1,
  rang: 0,
  modeAffichage: "STATISTIQUES",
  afficherLeaderboard: true,
  sertNotation: false,
  optionsPartie: { pseudosGeneres, reponsesSeulement: false },
  questions: [QCM],
})

const ANIMATEUR = { clientId: "manager", role: SESSION_ROLES.MANAGER }

const contexte = {} as {
  base: PGlite
  fake: ReturnType<typeof createFakeIo>
  sockets: Map<string, Socket>
  tokenAnimateur: string
  idSeance: number
  codeAcces: string
}

type Corps = Record<string, unknown> & { error?: string }

const requete = async (
  chemin: string,
  {
    token,
    corps,
    methode = "POST",
  }: {
    token?: string
    corps?: unknown
    methode?: string
  } = {},
) => {
  const reponse = await app.request(`/api${chemin}`, {
    method: methode,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      "Content-Type": "application/json",
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  })

  return { statut: reponse.status, corps: (await reponse.json()) as Corps }
}

const sessionEtudiant = async (clientId: string) =>
  (await mintToken(clientId, SESSION_ROLES.PLAYER)).token

/** POST /api/seances/{id}/participants pour l'étudiant `clientId`. */
const rejoindre = async (
  clientId: string,
  pseudo: unknown,
  idSeance = contexte.idSeance,
) =>
  requete(`/seances/${idSeance}/participants`, {
    token: await sessionEtudiant(clientId),
    corps: { pseudo },
  })

/** Socket.IO de l'étudiant `clientId`, connecté au serveur. */
const socketEtudiant = (
  clientId: string,
  role: SessionRole = SESSION_ROLES.PLAYER,
) => {
  const socket = contexte.fake.createSocket(`socket-${clientId}`, clientId)

  socket.data.role = role
  contexte.sockets.set(socket.id, socket)

  return socket
}

/** Inscription puis player:login avec le ticket de séance. */
const arriver = async (clientId: string, pseudo: string) => {
  const { corps } = await rejoindre(clientId, pseudo)
  const lu = await lireTicket(corps.ticket as string)
  const socket = socketEtudiant(clientId)

  await connecterParticipant(socket, lu.claims as SeanceTicketClaims)

  return { socket, claims: lu.claims as SeanceTicketClaims }
}

const dernier = (socket: Socket, event: string) =>
  contexte.fake.lastEvent(socket.id, event)?.data

const lignes = async (sql: string) =>
  (await contexte.base.query<Record<string, unknown>>(sql)).rows

const terminer = () =>
  requete(`/seances/${contexte.idSeance}/fin`, {
    token: contexte.tokenAnimateur,
  })

beforeAll(async () => {
  contexte.tokenAnimateur = (
    await mintToken(ANIMATEUR.clientId, SESSION_ROLES.MANAGER)
  ).token
})

beforeEach(async () => {
  contexte.base = await creerBaseTest()
  contexte.fake = createFakeIo()
  contexte.sockets = new Map()
  Object.assign(contexte.fake.io, { sockets: { sockets: contexte.sockets } })
  setIo(contexte.fake.io)

  const form = new FormData()

  form.append("fichier", new File([new Uint8Array(PDF)], "c.pdf"))
  form.append("titre", "R5.A.10 NoSQL")
  await app.request("/api/cours", {
    method: "POST",
    headers: { Authorization: `Bearer ${contexte.tokenAnimateur}` },
    body: form,
  })
  await requete("/cours/1/quiz", {
    token: contexte.tokenAnimateur,
    corps: quiz(false),
  })
  await requete("/cours/1/quiz", {
    token: contexte.tokenAnimateur,
    corps: quiz(true),
  })

  const { corps } = await requete("/seances", {
    token: contexte.tokenAnimateur,
    corps: { idCours: 1 },
  })

  contexte.idSeance = corps.idSeance as number
  contexte.codeAcces = corps.codeAcces as string
})

afterEach(async () => {
  vi.useRealTimers()
  viderSeancesOuvertes()
  viderTicketsUtilises()
  limiteurAcces.vider()

  for (const game of Registry.getInstance().getAllGames()) {
    Registry.getInstance().removeGame(game.gameId)
  }

  await contexte.base.close()
  fs.rmSync(getPath("pdf"), { recursive: true, force: true })
})

describe("GET /api/acces/{code} (CU 2.2, étape 2)", () => {
  it("donne la séance et le titre du cours, sans session", async () => {
    expect(
      await requete(`/acces/${contexte.codeAcces}`, { methode: "GET" }),
    ).toEqual({
      statut: StatusCodes.OK,
      corps: { idSeance: contexte.idSeance, titreCours: "R5.A.10 NoSQL" },
    })
  })

  it.each(["12345", "1234567", "abcdef", "12 456"])(
    "répond 400 au code mal formé %j",
    async (code) => {
      expect(
        await requete(`/acces/${encodeURIComponent(code)}`, { methode: "GET" }),
      ).toEqual({
        statut: StatusCodes.BAD_REQUEST,
        corps: { error: "errors:seance.codeInvalide" },
      })
    },
  )

  it("répond 404 à un code inconnu", async () => {
    const autre = contexte.codeAcces === "000000" ? "111111" : "000000"

    expect(await requete(`/acces/${autre}`, { methode: "GET" })).toEqual({
      statut: StatusCodes.NOT_FOUND,
      corps: { error: "errors:seance.codeInconnu" },
    })
  })

  it("répond 404 une fois la séance terminée", async () => {
    await terminer()

    expect(
      (await requete(`/acces/${contexte.codeAcces}`, { methode: "GET" }))
        .statut,
    ).toBe(StatusCodes.NOT_FOUND)
  })

  it("répond 404 pour une séance perdue au redémarrage du serveur", async () => {
    viderSeancesOuvertes()

    expect(
      (await requete(`/acces/${contexte.codeAcces}`, { methode: "GET" }))
        .statut,
    ).toBe(StatusCodes.NOT_FOUND)
  })
})

describe("recherches de code répétées (CU 2.2, cas 2b)", () => {
  const chercher = (code: string) =>
    requete(`/acces/${code}`, { methode: "GET" })
  const faux = () => (contexte.codeAcces === "000000" ? "111111" : "000000")
  const plusieurs = async (nb: number, code: () => string) =>
    (await Promise.all(Array.from({ length: nb }, () => chercher(code())))).map(
      (r) => r.statut,
    )

  it("bloque une adresse après 60 codes faux en une minute, puis la libère", async () => {
    expect(new Set(await plusieurs(60, faux))).toEqual(
      new Set([StatusCodes.NOT_FOUND]),
    )
    expect(await chercher(contexte.codeAcces)).toEqual({
      statut: StatusCodes.TOO_MANY_REQUESTS,
      corps: { error: "errors:seance.tropDeTentatives" },
    })

    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(Date.now() + 60_001)

    expect((await chercher(contexte.codeAcces)).statut).toBe(StatusCodes.OK)
  })

  it("ne compte pas les codes justes", async () => {
    await plusieurs(100, () => contexte.codeAcces)
    await plusieurs(59, faux)

    expect((await chercher(contexte.codeAcces)).statut).toBe(StatusCodes.OK)
  })
})

describe("POST /api/seances/{id}/participants (CU 2.2, étapes 4 et 5)", () => {
  it("inscrit l'étudiant et renvoie un ticket de séance de 5 minutes", async () => {
    const { statut, corps } = await rejoindre("alice", "  Alice  ")

    expect(statut).toBe(StatusCodes.CREATED)
    expect(corps.participation).toMatchObject({
      idSeance: contexte.idSeance,
      pseudo: "Alice",
    })

    const lu = await lireTicket(corps.ticket as string)

    expect(lu).toMatchObject({
      type: "seance",
      claims: { sub: "alice", idSeance: contexte.idSeance, pseudo: "Alice" },
    })
    expect(lu.claims.exp - lu.claims.iat).toBe(300)
    expect(
      await lignes(
        "SELECT p.pseudo, u.login, u.role FROM participation p JOIN utilisateur u ON u.id_utilisateur = p.id_etudiant",
      ),
    ).toEqual([{ pseudo: "Alice", login: "razzia:alice", role: "ETUDIANT" }])
  })

  it("répond 200 à un étudiant déjà inscrit, avec son pseudo d'origine", async () => {
    const premiere = await rejoindre("alice", "Alice")
    const seconde = await rejoindre("alice", "Autre")

    expect(seconde.statut).toBe(StatusCodes.OK)
    expect(seconde.corps.participation).toEqual(premiere.corps.participation)
    expect(seconde.corps.ticket).not.toBe(premiere.corps.ticket)
    expect(await lignes("SELECT pseudo FROM participation")).toEqual([
      { pseudo: "Alice" },
    ])
  })

  it("répond 409 à un pseudo pris, sans casse ni accents, avec une suggestion", async () => {
    await rejoindre("a", "Élise")
    await rejoindre("b", "elise2")

    expect(await rejoindre("c", "ELISE")).toEqual({
      statut: StatusCodes.CONFLICT,
      corps: { error: "errors:participation.pseudoPris", suggestion: "ELISE3" },
    })
  })

  it("garde la suggestion dans les 16 caractères", async () => {
    await rejoindre("a", "Abcdefghijklmnop")

    expect((await rejoindre("b", "abcdefghijklmnop")).corps.suggestion).toBe(
      "abcdefghijklmno2",
    )
  })

  it("départage deux inscriptions simultanées sous le même pseudo", async () => {
    const statuts = (
      await Promise.all([rejoindre("a", "Bob"), rejoindre("b", "bob")])
    ).map((r) => r.statut)

    expect(statuts.toSorted((a, b) => a - b)).toEqual([
      StatusCodes.CREATED,
      StatusCodes.CONFLICT,
    ])
    expect(
      await lignes("SELECT count(*)::int AS nb FROM participation"),
    ).toEqual([{ nb: 1 }])
  })

  it.each([
    ["", "errors:participation.pseudoVide"],
    ["x".repeat(17), "errors:participation.pseudoTropLong"],
    ["Ali​ce", "errors:participation.pseudoInvalide"],
    [42, "errors:participation.pseudoVide"],
  ])("répond 400 au pseudo %j", async (pseudo, cle) => {
    expect(await rejoindre("alice", pseudo)).toEqual({
      statut: StatusCodes.BAD_REQUEST,
      corps: { error: cle },
    })
    expect(await lignes("SELECT * FROM participation")).toEqual([])
  })

  it("répond 401 sans session et 403 à un enseignant", async () => {
    const chemin = `/seances/${contexte.idSeance}/participants`

    expect((await requete(chemin, { corps: { pseudo: "Alice" } })).statut).toBe(
      StatusCodes.UNAUTHORIZED,
    )
    expect(
      await requete(chemin, {
        token: contexte.tokenAnimateur,
        corps: { pseudo: "Prof" },
      }),
    ).toEqual({
      statut: StatusCodes.FORBIDDEN,
      corps: { error: "errors:game.managerCannotJoin" },
    })
  })

  it("répond 404 à une séance inconnue ou perdue, 400 à un identifiant invalide", async () => {
    expect((await rejoindre("alice", "Alice", 99)).corps).toEqual({
      error: "errors:seance.introuvable",
    })
    expect((await rejoindre("alice", "Alice", 0)).statut).toBe(
      StatusCodes.BAD_REQUEST,
    )

    viderSeancesOuvertes()

    expect((await rejoindre("alice", "Alice")).statut).toBe(
      StatusCodes.NOT_FOUND,
    )
  })

  it("répond 410 une fois la séance terminée", async () => {
    await terminer()

    expect(await rejoindre("alice", "Alice")).toEqual({
      statut: StatusCodes.GONE,
      corps: { error: "errors:seance.terminee" },
    })
  })

  it("compte les participants inscrits dans le bilan de fin de séance", async () => {
    await rejoindre("a", "Alice")
    await rejoindre("b", "Bob")

    expect((await terminer()).corps.nbParticipants).toBe(2)
  })
})

describe("player:login avec un ticket de séance (CU 2.2, étape 6)", () => {
  it("fait attendre l'étudiant arrivé avant le premier quiz, puis l'y inscrit sous son pseudo", async () => {
    const { socket } = await arriver("alice", "Alice")

    expect(dernier(socket, EVENTS.PLAYER.SEANCE_JOINED)).toEqual({
      idSeance: contexte.idSeance,
      pseudo: "Alice",
      titreCours: "R5.A.10 NoSQL",
    })

    // Quiz à pseudos générés : le pseudo de la séance est gardé.
    const { gameId } = await ouvrirQuiz(
      { idSeance: contexte.idSeance, idQuiz: 2 },
      ANIMATEUR,
    )

    expect(dernier(socket, EVENTS.GAME.SUCCESS_JOIN)).toMatchObject({
      gameId,
      username: "Alice",
    })
  })

  it("rejoint le quiz ouvert et prévient l'enseignant", async () => {
    const { gameId } = await ouvrirQuiz(
      { idSeance: contexte.idSeance, idQuiz: 1 },
      ANIMATEUR,
    )
    const partie = Registry.getInstance().getGameById(gameId)

    partie?.reconnect(contexte.fake.createSocket("socket-prof", "manager"))

    const { socket } = await arriver("alice", "Alice")

    expect(dernier(socket, EVENTS.GAME.SUCCESS_JOIN)).toMatchObject({
      gameId,
      username: "Alice",
    })
    expect(
      contexte.fake.lastEvent("socket-prof", EVENTS.MANAGER.NEW_PLAYER)?.data,
    ).toMatchObject({ username: "Alice" })
  })

  it("fait attendre le prochain quiz si celui en cours est verrouillé", async () => {
    const { gameId } = await ouvrirQuiz(
      { idSeance: contexte.idSeance, idQuiz: 1 },
      ANIMATEUR,
    )
    const partie = Registry.getInstance().getGameById(gameId)

    partie?.setLocked(true)

    const { socket } = await arriver("alice", "Alice")

    expect(partie?.players).toEqual([])
    expect(dernier(socket, EVENTS.PLAYER.SEANCE_JOINED)).toMatchObject({
      pseudo: "Alice",
    })
  })

  it("reprend l'état d'un étudiant déjà dans le quiz (nouvel onglet)", async () => {
    await ouvrirQuiz({ idSeance: contexte.idSeance, idQuiz: 1 }, ANIMATEUR)
    await arriver("alice", "Alice")

    const { corps } = await rejoindre("alice", "Alice")
    const lu = await lireTicket(corps.ticket as string)
    const onglet = contexte.fake.createSocket("onglet-2", "alice")

    onglet.data.role = SESSION_ROLES.PLAYER
    await connecterParticipant(onglet, lu.claims as SeanceTicketClaims)

    expect(dernier(onglet, EVENTS.PLAYER.SUCCESS_RECONNECT)).toMatchObject({
      player: { username: "Alice" },
    })
  })

  it.each([
    {
      cas: "un ticket déjà utilisé",
      preparer: async (claims: SeanceTicketClaims) => {
        await connecterParticipant(socketEtudiant("alice"), claims)

        const rejoue = contexte.fake.createSocket("onglet-2", "alice")

        rejoue.data.role = SESSION_ROLES.PLAYER

        return rejoue
      },
      cle: "errors:seance.ticketDejaUtilise",
    },
    {
      cas: "le ticket d'un autre étudiant",
      preparer: () => Promise.resolve(socketEtudiant("intrus")),
      cle: "errors:auth.unauthorized",
    },
    {
      cas: "une session d'enseignant",
      preparer: () =>
        Promise.resolve(socketEtudiant("alice", SESSION_ROLES.MANAGER)),
      cle: "errors:game.managerCannotJoin",
    },
    {
      cas: "une séance terminée depuis",
      preparer: async () => {
        await terminer()

        return socketEtudiant("alice")
      },
      cle: "errors:seance.terminee",
    },
  ])("renvoie à l'accueil avec $cas", async ({ preparer, cle }) => {
    const { corps } = await rejoindre("alice", "Alice")
    const { claims } = await lireTicket(corps.ticket as string)
    const socket = await preparer(claims as SeanceTicketClaims)

    await connecterParticipant(socket, claims as SeanceTicketClaims)

    expect(dernier(socket, EVENTS.GAME.RESET)).toBe(cle)
    expect(dernier(socket, EVENTS.PLAYER.SEANCE_JOINED)).toBeUndefined()
  })

  it("refuse un ticket expiré ou falsifié", async () => {
    const { corps } = await rejoindre("alice", "Alice")
    const ticket = corps.ticket as string

    await expect(lireTicket(`${ticket.slice(0, -2)}xx`)).rejects.toThrow()

    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(Date.now() + 301_000)

    await expect(lireTicket(ticket)).rejects.toThrow()
  })

  it("prévient les étudiants en attente quand la séance se termine", async () => {
    const { socket } = await arriver("alice", "Alice")

    await terminer()

    expect(
      contexte.fake.lastEvent(`seance:${contexte.idSeance}`, EVENTS.GAME.RESET)
        ?.data,
    ).toBe("errors:seance.terminee")
    expect(dernier(socket, EVENTS.PLAYER.SEANCE_JOINED)).toBeDefined()
  })

  it("n'inscrit plus d'office l'étudiant qui a quitté le quiz, jusqu'à son retour", async () => {
    const premiere = await ouvrirQuiz(
      { idSeance: contexte.idSeance, idQuiz: 1 },
      ANIMATEUR,
    )
    const joueurs = (gameId: string) =>
      Registry.getInstance()
        .getGameById(gameId)
        ?.players.map((p) => p.username)

    await arriver("alice", "Alice")
    await arriver("bob", "Bob")
    // Quiz commencé : Alice reste dans la liste des joueurs, déconnectée.
    retirerDeLaSeance(premiere.gameId, "alice")

    const seconde = await ouvrirQuiz(
      { idSeance: contexte.idSeance, idQuiz: 2 },
      ANIMATEUR,
    )

    expect(joueurs(seconde.gameId)).toEqual(["Bob"])

    // Elle revient avec le code : elle retrouve son pseudo et le quiz.
    await arriver("alice", "Autre pseudo")

    expect(joueurs(seconde.gameId)).toEqual(["Bob", "Alice"])
  })

  it("enregistre les réponses sur la participation créée à l'arrivée", async () => {
    const { gameId } = await ouvrirQuiz(
      { idSeance: contexte.idSeance, idQuiz: 1 },
      ANIMATEUR,
    )
    const { socket, claims } = await arriver("alice", "Alice")
    const partie = Registry.getInstance().getGameById(gameId)

    if (!partie) {
      throw new Error("Partie introuvable")
    }

    Object.defineProperty(partie, "accepteReponses", { value: true })
    // Lancement de la question, comme le ferait le moteur.
    await contexte.base.query(
      `INSERT INTO lancement (id_seance, id_question, date_cloture_prevue) VALUES (${contexte.idSeance}, 1, now() + interval '30 seconds')`,
    )
    const enCours = seanceOuverte(contexte.idSeance)

    if (enCours) {
      enCours.lancement = {
        idLancement: 1,
        indice: 0,
        dateCloturePrevue: new Date(Date.now() + 30_000),
      }
    }

    await repondre(partie, socket, [0])

    expect(await lignes("SELECT id_participation FROM reponse")).toEqual([
      { id_participation: claims.idParticipation },
    ])
  })
})

describe("écran Razzia sur une partie de séance (POST /api/games/join)", () => {
  const joindre = async (clientId: string, username?: string) =>
    requete("/games/join", {
      token: await sessionEtudiant(clientId),
      corps: { inviteCode: contexte.codeAcces, username },
    })

  it("passe par l'inscription à la séance et renvoie un ticket de séance", async () => {
    const { gameId } = await ouvrirQuiz(
      { idSeance: contexte.idSeance, idQuiz: 1 },
      ANIMATEUR,
    )
    const { statut, corps } = await joindre("alice", " Alice ")

    expect(statut).toBe(StatusCodes.OK)
    expect(corps).toMatchObject({ gameId, username: "Alice" })
    expect((await lireTicket(corps.ticket as string)).type).toBe("seance")
    expect(await lignes("SELECT pseudo FROM participation")).toEqual([
      { pseudo: "Alice" },
    ])
  })

  it("applique les règles du pseudo de séance", async () => {
    await ouvrirQuiz({ idSeance: contexte.idSeance, idQuiz: 1 }, ANIMATEUR)
    await joindre("a", "Alice")

    expect((await joindre("b", "alice")).statut).toBe(StatusCodes.CONFLICT)
    // Filtre des mots interdits désactivé (SCRUM-164) : le pseudo passe.
    expect((await joindre("c", "Gros Connard")).corps.error).toBe(
      FILTRE_MOTS_INTERDITS_ACTIF
        ? "errors:participation.pseudoRefuse"
        : undefined,
    )
    expect((await joindre("d", "x".repeat(20))).corps.error).toBe(
      "errors:participation.pseudoTropLong",
    )
  })

  it("génère un pseudo de séance si le quiz l'impose", async () => {
    await ouvrirQuiz({ idSeance: contexte.idSeance, idQuiz: 2 }, ANIMATEUR)

    const { corps } = await joindre("alice")

    expect(caracteres(corps.username as string).length).toBeLessThanOrEqual(16)
    expect(await lignes("SELECT pseudo FROM participation")).toEqual([
      { pseudo: corps.username },
    ])
  })
})

describe("GET /api/seances/{id}/participants/moi (SCRUM-165, reconnexion)", () => {
  const moi = async (token: string, idSeance = contexte.idSeance) =>
    requete(`/seances/${idSeance}/participants/moi`, {
      token,
      methode: "GET",
    })

  it("renvoie le pseudo d'origine de la session déjà inscrite", async () => {
    await rejoindre("alice", "Alice")

    expect(await moi(await sessionEtudiant("alice"))).toEqual({
      statut: StatusCodes.OK,
      corps: { pseudo: "Alice" },
    })
  })

  it("répond 404 à une session qui n'est pas inscrite, et à l'enseignant", async () => {
    await rejoindre("alice", "Alice")

    expect((await moi(await sessionEtudiant("bob"))).statut).toBe(
      StatusCodes.NOT_FOUND,
    )
    expect((await moi(contexte.tokenAnimateur)).statut).toBe(
      StatusCodes.NOT_FOUND,
    )
    expect(
      (await moi(await sessionEtudiant("alice"), contexte.idSeance + 99))
        .statut,
    ).toBe(StatusCodes.NOT_FOUND)
  })
})
