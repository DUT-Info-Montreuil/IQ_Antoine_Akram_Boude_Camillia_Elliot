import type { PGlite } from "@electric-sql/pglite"
import fs from "fs"
import { StatusCodes } from "http-status-codes"
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import type { Classement } from "@razzia/common/validators/classement"
import type { QuestionSaisie, QuizSaisie } from "@razzia/common/validators/quiz"
import { SESSION_ROLES } from "@razzia/common/constants"
import { app } from "@razzia/socket/app"
import { mintToken } from "@razzia/socket/services/auth"
import { getPath } from "@razzia/socket/services/config"
import { setIo } from "@razzia/socket/services/io"
import { viderSeancesOuvertes } from "@razzia/socket/services/seance"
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

const quiz = (titre: string): QuizSaisie => ({
  titre,
  apresPage: 1,
  rang: 0,
  modeAffichage: "CLASSEMENT",
  afficherLeaderboard: true,
  sertNotation: false,
  optionsPartie: { pseudosGeneres: false, reponsesSeulement: false },
  questions: [QCM, { ...QCM, enonce: "Deuxième question" }],
})

let token = ""

const contexte = {} as { base: PGlite }

/** GET sans corps, POST JSON avec un corps. */
const requete = (chemin: string, corps?: unknown) =>
  app.request(`/api${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  })

const classement = async (chemin: string) => {
  const reponse = await requete(chemin)

  return {
    statut: reponse.status,
    corps: (await reponse.json()) as Classement & { error?: string },
  }
}

const sql = (texte: string) => contexte.base.exec(texte)

const T0 = "2026-12-10T10:00:00Z"

/**
 * Séance 1 : quiz 1 joué (questions 1 et 2) par Alice, Bob et Chloé.
 * Q1 : Alice 1500, Bob 1800, Chloé rien. Q2 : Alice 1000, Bob 0, Chloé 2000.
 */
const jouerSeance1 = async () => {
  await sql(`
    INSERT INTO utilisateur (login, nom, prenom, role) VALUES
      ('alice', 'A', 'Alice', 'ETUDIANT'),
      ('bob', 'B', 'Bob', 'ETUDIANT'),
      ('chloe', 'C', 'Chloé', 'ETUDIANT');
    INSERT INTO participation (id_seance, id_etudiant, pseudo)
      SELECT 1, id_utilisateur, prenom FROM utilisateur
      WHERE role = 'ETUDIANT' ORDER BY id_utilisateur;
    INSERT INTO lancement (id_seance, id_question, date_ouverture, date_cloture_prevue, statut) VALUES
      (1, 1, '${T0}', '2026-12-10T10:00:30Z', 'CLOSE'),
      (1, 2, '2026-12-10T10:01:00Z', '2026-12-10T10:01:30Z', 'CLOSE');
    INSERT INTO reponse (id_lancement, id_participation, contenu, temps_restant_ms, points_reponse, points_classement) VALUES
      (1, 1, '[1]', 15000, 1000, 1500),
      (1, 2, '[1]', 24000, 1000, 1800),
      (2, 1, '[3]', 0, 1000, 1000),
      (2, 2, '[4]', 20000, 0, 0),
      (2, 3, '[3]', 30000, 1000, 2000);
  `)
}

beforeAll(async () => {
  ;({ token } = await mintToken("manager", SESSION_ROLES.MANAGER))
})

beforeEach(async () => {
  contexte.base = await creerBaseTest()
  setIo(createFakeIo().io)

  const form = new FormData()

  form.append("fichier", new File([new Uint8Array(PDF)], "c.pdf"))
  form.append("titre", "R5.A.10")
  await app.request("/api/cours", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  await requete("/cours/1/quiz", quiz("Quiz 1"))
  await requete("/cours/1/quiz", quiz("Quiz 2"))
  await requete("/seances", { idCours: 1 })
})

afterEach(async () => {
  viderSeancesOuvertes()
  await contexte.base.close()
  fs.rmSync(getPath("pdf"), { recursive: true, force: true })
})

describe("GET /api/quiz/{idQuiz}/classement (SCRUM-39)", () => {
  it("classe les participants d'une séance avec leur rang précédent", async () => {
    await jouerSeance1()

    const { statut, corps } = await classement("/quiz/1/classement?seance=1")

    expect(statut).toBe(StatusCodes.OK)
    expect(corps).toEqual({
      idQuiz: 1,
      idSeance: 1,
      nbParticipants: 3,
      lignes: [
        { rang: 1, rangPrecedent: 2, pseudo: "Alice", points: 2500 },
        { rang: 2, rangPrecedent: 3, pseudo: "Chloé", points: 2000 },
        { rang: 3, rangPrecedent: 1, pseudo: "Bob", points: 1800 },
      ],
    })
  })

  it("prend la dernière séance où le quiz a été joué sans paramètre", async () => {
    await jouerSeance1()
    await sql(`
      UPDATE seance SET statut = 'TERMINEE', date_fin = now() WHERE id_seance = 1;
      INSERT INTO seance (id_version, id_animateur, code_acces, statut)
        SELECT id_version, id_animateur, '123456', 'TERMINEE' FROM seance WHERE id_seance = 1;
      INSERT INTO participation (id_seance, id_etudiant, pseudo)
        SELECT 2, id_utilisateur, 'Bobby' FROM utilisateur WHERE login = 'bob';
      INSERT INTO lancement (id_seance, id_question, date_ouverture, date_cloture_prevue, statut)
        VALUES (2, 1, '2026-12-11T10:00:00Z', '2026-12-11T10:00:30Z', 'CLOSE');
      INSERT INTO reponse (id_lancement, id_participation, contenu, temps_restant_ms, points_reponse, points_classement)
        VALUES (3, 4, '[1]', 0, 1000, 1000);
    `)

    const derniere = await classement("/quiz/1/classement")
    const premiere = await classement("/quiz/1/classement?seance=1")

    expect(derniere.corps).toMatchObject({
      idSeance: 2,
      nbParticipants: 1,
      lignes: [{ rang: 1, rangPrecedent: null, pseudo: "Bobby", points: 1000 }],
    })
    expect(premiere.corps).toMatchObject({ idSeance: 1, nbParticipants: 3 })
  })

  it("ne garde que la dernière partie d'un quiz rouvert dans la séance", async () => {
    await jouerSeance1()
    await sql(`
      INSERT INTO lancement (id_seance, id_question, date_ouverture, date_cloture_prevue, statut)
        VALUES (1, 1, '2026-12-10T10:05:00Z', '2026-12-10T10:05:30Z', 'CLOSE');
      INSERT INTO reponse (id_lancement, id_participation, contenu, temps_restant_ms, points_reponse, points_classement)
        VALUES (3, 2, '[1]', 0, 1000, 1000);
    `)

    const { corps } = await classement("/quiz/1/classement?seance=1")

    expect(corps.nbParticipants).toBe(1)
    expect(corps.lignes).toEqual([
      { rang: 1, rangPrecedent: null, pseudo: "Bob", points: 1000 },
    ])
  })

  it("limite le nombre de lignes sans changer le nombre de participants", async () => {
    await jouerSeance1()

    const { corps } = await classement("/quiz/1/classement?seance=1&limite=2")

    expect(corps.nbParticipants).toBe(3)
    expect(corps.lignes.map((l) => l.pseudo)).toEqual(["Alice", "Chloé"])
  })

  it("renvoie un classement vide pour un quiz jamais joué", async () => {
    await jouerSeance1()

    expect((await classement("/quiz/2/classement")).corps).toEqual({
      idQuiz: 2,
      idSeance: null,
      lignes: [],
      nbParticipants: 0,
    })
    expect((await classement("/quiz/2/classement?seance=1")).corps).toEqual({
      idQuiz: 2,
      idSeance: 1,
      lignes: [],
      nbParticipants: 0,
    })
  })

  it("refuse un quiz ou une séance inconnus (404)", async () => {
    const quizInconnu = await classement("/quiz/99/classement")
    const seanceInconnue = await classement("/quiz/1/classement?seance=99")

    expect(quizInconnu).toEqual({
      statut: StatusCodes.NOT_FOUND,
      corps: { error: "errors:quiz.introuvable" },
    })
    expect(seanceInconnue).toEqual({
      statut: StatusCodes.NOT_FOUND,
      corps: { error: "errors:seance.introuvable" },
    })
  })

  it("refuse une séance d'un autre cours (404)", async () => {
    const form = new FormData()

    form.append("fichier", new File([new Uint8Array(PDF)], "d.pdf"))
    form.append("titre", "Autre cours")
    await app.request("/api/cours", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    })
    await requete("/seances", { idCours: 2 })

    const { statut, corps } = await classement("/quiz/1/classement?seance=2")

    expect(statut).toBe(StatusCodes.NOT_FOUND)
    expect(corps.error).toBe("errors:seance.introuvable")
  })

  it.each(["limite=0", "limite=101", "limite=abc", "seance=-1"])(
    "refuse une requête invalide (%s)",
    async (query) => {
      const { statut, corps } = await classement(`/quiz/1/classement?${query}`)

      expect(statut).toBe(StatusCodes.BAD_REQUEST)
      expect(corps.error).toBe("errors:invalidRequest")
    },
  )

  it("exige d'être connecté en enseignant (401)", async () => {
    const { token: jetonEtudiant } = await mintToken(
      "etudiant",
      SESSION_ROLES.PLAYER,
    )
    const sansJeton = await app.request("/api/quiz/1/classement")
    const etudiant = await app.request("/api/quiz/1/classement", {
      headers: { Authorization: `Bearer ${jetonEtudiant}` },
    })

    expect(sansJeton.status).toBe(StatusCodes.UNAUTHORIZED)
    expect(etudiant.status).toBe(StatusCodes.UNAUTHORIZED)
  })
})
