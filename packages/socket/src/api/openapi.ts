/**
 * Documentation OpenAPI 3 de l'API REST d'IQ (contrats du dossier de conception,
 * § 7 de context.md). Servie en JSON sur /api/openapi.json et rendue par
 * Swagger UI sur /api/docs.
 */

const erreur = {
  description: "Erreur",
  content: {
    "application/json": { schema: { $ref: "#/components/schemas/Erreur" } },
  },
}

const json = (ref: string, description = "Succès") => ({
  description,
  content: {
    "application/json": { schema: { $ref: `#/components/schemas/${ref}` } },
  },
})

const idCours = {
  name: "idCours",
  in: "path",
  required: true,
  schema: { type: "integer", minimum: 1 },
}

const idQuiz = {
  name: "idQuiz",
  in: "path",
  required: true,
  schema: { type: "integer", minimum: 1 },
}

const idSeance = {
  name: "idSeance",
  in: "path",
  required: true,
  schema: { type: "integer", minimum: 1 },
}

const idLancement = {
  name: "idLancement",
  in: "path",
  required: true,
  description: "Identifiant d'une question lancée dans une séance",
  schema: { type: "integer", minimum: 1 },
}

const enseignant = [{ jeton: [] }]

export const openapi = {
  openapi: "3.0.3",
  info: {
    title: "IQ — API REST",
    version: "1.0.0",
    description:
      "Outil de quiz intégré aux cours PDF de l'IUT de Montreuil (SAÉ 5.01A). " +
      "Fork de Razzia 4.1.0 : API Hono + temps réel Socket.IO sur /ws.\n\n" +
      "**Pour tester** : `POST /api/auth/manager` avec le mot de passe gestionnaire, " +
      "copier `token`, puis bouton **Authorize**. Les erreurs renvoient une clé i18n " +
      "(`errors:cours.titreVide`…).",
  },
  servers: [{ url: "/api" }],
  tags: [
    {
      name: "Authentification",
      description: "CU 1.1 — sessions et jetons JWT",
    },
    { name: "Cours", description: "CU 1.2 — importer un support PDF, déroulé" },
    { name: "Quiz", description: "CU 1.3 — insérer et paramétrer un quiz" },
    { name: "Séances", description: "CU 2.1 / 2.2 — animer et rejoindre" },
    {
      name: "Corrections",
      description: "CU 2.4 — corriger les réponses libres",
    },
    {
      name: "Razzia",
      description: "Routes héritées de Razzia (moteur de partie)",
    },
    { name: "Supervision", description: "État du service" },
  ],
  components: {
    securitySchemes: {
      jeton: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      Erreur: {
        type: "object",
        properties: {
          error: { type: "string", example: "errors:auth.unauthorized" },
        },
      },
      Session: {
        type: "object",
        properties: {
          token: { type: "string" },
          clientId: { type: "string" },
          role: { type: "string", enum: ["player", "manager"] },
          expiresAt: { type: "integer", description: "Horodatage Unix" },
        },
      },
      CoursResume: {
        type: "object",
        properties: {
          id: { type: "integer", example: 1 },
          titre: { type: "string", example: "Nouveaux paradigmes de BD" },
          codeRessource: { type: "string", nullable: true, example: "R5.A.10" },
          proprietaire: { type: "string" },
          droit: {
            type: "string",
            enum: ["PROPRIETAIRE", "LECTURE", "EDITION"],
          },
          versionCourante: { type: "integer", example: 1 },
          nbPages: { type: "integer", example: 28 },
          nbQuiz: { type: "integer", example: 3 },
          dateModification: { type: "string", format: "date-time" },
        },
      },
      ElementOrdre: {
        oneOf: [
          {
            type: "object",
            required: ["type", "numeroPdf"],
            properties: {
              type: { type: "string", enum: ["PAGE"] },
              numeroPdf: { type: "integer", minimum: 1 },
            },
          },
          {
            type: "object",
            required: ["type", "id"],
            properties: {
              type: { type: "string", enum: ["QUIZ"] },
              id: { type: "integer", minimum: 1 },
            },
          },
        ],
      },
      CoursDetail: {
        allOf: [
          { $ref: "#/components/schemas/CoursResume" },
          {
            type: "object",
            properties: {
              versions: { type: "array", items: { type: "object" } },
              deroule: { type: "array", items: { type: "object" } },
              misDeCote: { type: "array", items: { type: "object" } },
              ordre: {
                type: "array",
                description:
                  "Ordre affiché par l'éditeur E3 et la présentation",
                items: { $ref: "#/components/schemas/ElementOrdre" },
              },
            },
          },
        ],
      },
      Proposition: {
        type: "object",
        properties: {
          libelle: { type: "string", example: "Clé-valeur" },
          estCorrecte: { type: "boolean" },
          points: { type: "integer", minimum: 0, example: 1000 },
        },
      },
      QuestionSaisie: {
        type: "object",
        required: ["type", "enonce", "dureeSecondes", "pointsMax"],
        properties: {
          type: { type: "string", enum: ["QCM", "RELIER", "LIBRE"] },
          enonce: {
            type: "string",
            example:
              "Dans quel modèle de données Redis range-t-il ses données ?",
          },
          dureeSecondes: {
            type: "integer",
            minimum: 5,
            maximum: 300,
            example: 30,
          },
          pointsMax: { type: "integer", minimum: 1, example: 1000 },
          propositions: {
            type: "array",
            minItems: 2,
            maxItems: 4,
            items: { $ref: "#/components/schemas/Proposition" },
          },
          paires: { type: "array", items: { type: "object" } },
          expressions: { type: "array", items: { type: "object" } },
          options: {
            type: "object",
            description: "Délai de lecture (3–15 s), pénalité, mode de score…",
          },
        },
      },
      QuizSaisie: {
        type: "object",
        required: ["titre", "apresPage", "questions"],
        properties: {
          titre: { type: "string", example: "Les familles NoSQL" },
          apresPage: { type: "integer", minimum: 0, example: 4 },
          rang: { type: "integer", minimum: 0 },
          modeAffichage: {
            type: "string",
            enum: ["CLASSEMENT", "STATISTIQUES", "AUCUN"],
          },
          afficherLeaderboard: { type: "boolean" },
          sertNotation: { type: "boolean" },
          optionsPartie: { type: "object" },
          questions: {
            type: "array",
            minItems: 1,
            items: { $ref: "#/components/schemas/QuestionSaisie" },
          },
        },
      },
      Quiz: {
        allOf: [
          { $ref: "#/components/schemas/QuizSaisie" },
          {
            type: "object",
            properties: {
              id: { type: "integer" },
              idCours: { type: "integer" },
            },
          },
        ],
      },
      Seance: {
        type: "object",
        properties: {
          idSeance: { type: "integer", example: 3 },
          codeAcces: { type: "string", example: "482913" },
          urlAcces: { type: "string" },
        },
      },
      FinSeance: {
        type: "object",
        properties: {
          idSeance: { type: "integer" },
          statut: { type: "string", enum: ["TERMINEE"] },
          dateDebut: { type: "string", format: "date-time" },
          dateFin: { type: "string", format: "date-time" },
          nbParticipants: { type: "integer" },
        },
      },
      Acces: {
        type: "object",
        properties: {
          idSeance: { type: "integer" },
          titreCours: { type: "string" },
        },
      },
      Inscription: {
        type: "object",
        properties: {
          participation: { type: "object" },
          ticket: {
            type: "string",
            description: "Ticket signé, 5 min, à usage unique (player:login)",
          },
        },
      },
      MaParticipation: {
        type: "object",
        properties: {
          pseudo: { type: "string", example: "LaCle" },
        },
      },
      ReponsesACorriger: {
        type: "object",
        properties: {
          idLancement: { type: "integer", example: 12 },
          pointsMax: { type: "integer", example: 1000 },
          totalReponses: { type: "integer", example: 3 },
          reponses: {
            type: "array",
            description:
              "Réponses identiques regroupées (casse et espaces ignorés)",
            items: {
              type: "object",
              properties: {
                texte: { type: "string", example: "clé-valeur" },
                idsReponses: {
                  type: "array",
                  items: { type: "integer" },
                  example: [41, 44],
                },
                participants: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      idReponse: { type: "integer" },
                      pseudo: {
                        type: "string",
                        nullable: true,
                        description: "null si pseudos générés ou anonymisé",
                      },
                    },
                  },
                },
                pointsMax: { type: "integer", example: 1000 },
              },
            },
          },
        },
      },
      ResultatCorrection: {
        type: "object",
        properties: {
          idLancement: { type: "integer", example: 12 },
          idsReponses: {
            type: "array",
            items: { type: "integer" },
            example: [41, 44],
          },
          pointsAttribues: { type: "integer", example: 1000 },
          nbReponsesCorrigees: { type: "integer", example: 2 },
          classement: {
            type: "array",
            description: "Classement du quiz recalculé après la correction",
            items: {
              type: "object",
              properties: {
                rang: { type: "integer", example: 1 },
                idParticipation: { type: "integer" },
                pseudo: { type: "string", nullable: true },
                points: { type: "integer" },
              },
            },
          },
        },
      },
    },
  },
  paths: {
    "/health": {
      get: {
        tags: ["Supervision"],
        summary: "Vérifier que l'API répond",
        responses: { 200: { description: '`{ status: "ok" }`' } },
      },
    },
    "/auth/session": {
      post: {
        tags: ["Authentification"],
        summary: "Obtenir ou renouveler une session (joueur par défaut)",
        responses: { 200: json("Session") },
      },
    },
    "/auth/manager": {
      post: {
        tags: ["Authentification"],
        summary:
          "Connexion enseignant (mot de passe gestionnaire, LDAP en cours)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["password"],
                properties: {
                  password: { type: "string", format: "password" },
                },
              },
            },
          },
        },
        responses: { 200: json("Session"), 400: erreur, 403: erreur },
      },
    },
    "/auth/logout": {
      post: {
        tags: ["Authentification"],
        summary: "Se déconnecter (redevient joueur)",
        security: enseignant,
        responses: { 200: json("Session"), 401: erreur },
      },
    },
    "/cours": {
      get: {
        tags: ["Cours"],
        summary: "Lister mes cours (E2)",
        security: enseignant,
        responses: {
          200: {
            description: "Cours propres et partagés",
            content: {
              "application/json": {
                schema: {
                  type: "array",
                  items: { $ref: "#/components/schemas/CoursResume" },
                },
              },
            },
          },
          401: erreur,
        },
      },
      post: {
        tags: ["Cours"],
        summary: "Importer un support PDF (50 Mo max)",
        security: enseignant,
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["fichier", "titre"],
                properties: {
                  fichier: { type: "string", format: "binary" },
                  titre: { type: "string", maxLength: 120 },
                  codeRessource: { type: "string", maxLength: 20 },
                },
              },
            },
          },
        },
        responses: {
          201: json("CoursDetail", "Cours créé, version 1 du PDF"),
          400: { ...erreur, description: "Pas un PDF ou saisie invalide" },
          401: erreur,
          413: { ...erreur, description: "Fichier trop volumineux" },
          422: { ...erreur, description: "PDF illisible" },
        },
      },
    },
    "/cours/{idCours}": {
      get: {
        tags: ["Cours"],
        summary: "Détail d'un cours : versions, déroulé, quiz mis de côté",
        security: enseignant,
        parameters: [idCours],
        responses: {
          200: json("CoursDetail"),
          401: erreur,
          403: erreur,
          404: erreur,
        },
      },
    },
    "/cours/{idCours}/versions/{numero}/fichier": {
      get: {
        tags: ["Cours"],
        summary: "Télécharger le PDF d'une version",
        security: enseignant,
        parameters: [
          idCours,
          {
            name: "numero",
            in: "path",
            required: true,
            schema: { type: "integer" },
          },
        ],
        responses: {
          200: {
            description: "Fichier PDF",
            content: {
              "application/pdf": {
                schema: { type: "string", format: "binary" },
              },
            },
          },
          404: erreur,
        },
      },
    },
    "/cours/{idCours}/deroule": {
      put: {
        tags: ["Cours"],
        summary: "Réordonner pages et quiz du déroulé (glisser-déposer E3)",
        security: enseignant,
        parameters: [idCours],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  ordre: {
                    type: "array",
                    items: { $ref: "#/components/schemas/ElementOrdre" },
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Ordre enregistré, avec positions" },
          400: { ...erreur, description: "Page, quiz ou doublon invalide" },
          409: { ...erreur, description: "Une question est ouverte" },
        },
      },
    },
    "/cours/{idCours}/quiz": {
      post: {
        tags: ["Quiz"],
        summary: "Insérer un quiz dans le cours (E4)",
        security: enseignant,
        parameters: [idCours],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/QuizSaisie" },
            },
          },
        },
        responses: {
          201: json("Quiz", "Quiz créé et rangé dans le déroulé"),
          400: {
            ...erreur,
            description: "Saisie invalide (RG-06, RG-07) ou page inexistante",
          },
          401: erreur,
        },
      },
    },
    "/quiz/{idQuiz}": {
      get: {
        tags: ["Quiz"],
        summary: "Lire un quiz",
        security: enseignant,
        parameters: [idQuiz],
        responses: { 200: json("Quiz"), 404: erreur },
      },
      put: {
        tags: ["Quiz"],
        summary: "Modifier un quiz",
        security: enseignant,
        parameters: [idQuiz],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/QuizSaisie" },
            },
          },
        },
        responses: {
          200: json("Quiz"),
          400: erreur,
          409: { ...erreur, description: "Question ouverte ou quiz déjà joué" },
        },
      },
      delete: {
        tags: ["Quiz"],
        summary: "Supprimer un quiz",
        security: enseignant,
        parameters: [
          idQuiz,
          {
            name: "forcer",
            in: "query",
            schema: { type: "string", enum: ["true", "false"] },
            description: "Supprime aussi les réponses déjà enregistrées",
          },
        ],
        responses: {
          204: { description: "Supprimé" },
          409: {
            ...erreur,
            description: "Réponses existantes sans forcer=true",
          },
        },
      },
    },
    "/seances": {
      post: {
        tags: ["Séances"],
        summary: "Ouvrir une séance sur un cours (présentation E5)",
        security: enseignant,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["idCours"],
                properties: { idCours: { type: "integer", example: 1 } },
              },
            },
          },
        },
        responses: {
          201: json("Seance", "Séance ouverte, code d'accès à 6 chiffres"),
          409: { ...erreur, description: "Cours sans PDF" },
        },
      },
    },
    "/seances/{idSeance}/fin": {
      post: {
        tags: ["Séances"],
        summary: "Terminer la séance",
        security: enseignant,
        parameters: [idSeance],
        responses: {
          200: json("FinSeance"),
          409: { ...erreur, description: "Séance déjà terminée" },
        },
      },
    },
    "/acces/{code}": {
      get: {
        tags: ["Séances"],
        summary: "Vérifier un code d'accès (étudiant, public)",
        parameters: [
          {
            name: "code",
            in: "path",
            required: true,
            schema: {
              type: "string",
              pattern: "^[0-9]{6}$",
              example: "482913",
            },
          },
        ],
        responses: {
          200: json("Acces"),
          400: { ...erreur, description: "Code mal formé" },
          404: { ...erreur, description: "Aucune séance en cours" },
          429: { ...erreur, description: "Plus de 60 codes faux par minute" },
        },
      },
    },
    "/seances/{idSeance}/participants": {
      post: {
        tags: ["Séances"],
        summary: "Rejoindre la séance avec un pseudo (S1)",
        security: enseignant,
        parameters: [idSeance],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["pseudo"],
                properties: {
                  pseudo: { type: "string", maxLength: 16, example: "LaCle" },
                },
              },
            },
          },
        },
        responses: {
          200: json("Inscription", "Déjà inscrit (pseudo d'origine)"),
          201: json("Inscription", "Inscrit"),
          400: { ...erreur, description: "Pseudo invalide" },
          403: {
            ...erreur,
            description: "Un enseignant ne peut pas rejoindre",
          },
          409: { ...erreur, description: "Pseudo pris, avec une suggestion" },
          410: { ...erreur, description: "Séance terminée" },
        },
      },
    },
    "/seances/{idSeance}/participants/moi": {
      get: {
        tags: ["Séances"],
        summary: "Reconnexion : retrouver son pseudo dans la séance",
        description:
          "Pour une session étudiant déjà inscrite, renvoie son pseudo pour " +
          "revenir dans la séance sans le ressaisir.",
        security: enseignant,
        parameters: [idSeance],
        responses: {
          200: json("MaParticipation"),
          403: {
            ...erreur,
            description: "Un enseignant ne peut pas rejoindre",
          },
          404: {
            ...erreur,
            description: "Pas encore inscrit dans cette séance",
          },
        },
      },
    },
    "/corrections/{idLancement}/reponses-a-corriger": {
      get: {
        tags: ["Corrections"],
        summary: "Lister les réponses libres à corriger d'une question",
        security: enseignant,
        parameters: [idLancement],
        responses: {
          200: json("ReponsesACorriger"),
          400: {
            ...erreur,
            description: "La question n'est pas à réponse libre",
          },
          403: {
            ...erreur,
            description: "Ni animateur de la séance, ni propriétaire du cours",
          },
          404: { ...erreur, description: "Question lancée introuvable" },
        },
      },
    },
    "/corrections/{idLancement}/corrections": {
      post: {
        tags: ["Corrections"],
        summary: "Attribuer des points à une ou plusieurs réponses libres",
        security: enseignant,
        parameters: [idLancement],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["idsReponses", "points"],
                properties: {
                  idsReponses: {
                    type: "array",
                    items: { type: "integer", minimum: 1 },
                    minItems: 1,
                    maxItems: 500,
                    example: [41, 44],
                  },
                  points: { type: "integer", minimum: 0, example: 1000 },
                },
              },
            },
          },
        },
        responses: {
          200: json("ResultatCorrection", "Réponses corrigées"),
          400: {
            ...erreur,
            description:
              "Points hors barème, réponses invalides, déjà corrigées ou non libres",
          },
          403: {
            ...erreur,
            description: "Ni animateur de la séance, ni propriétaire du cours",
          },
          404: { ...erreur, description: "Question lancée introuvable" },
        },
      },
    },
    "/quizz": {
      get: {
        tags: ["Razzia"],
        summary: "Quiz au format Razzia (JSON)",
        security: enseignant,
        responses: { 200: { description: "Liste des quiz Razzia" } },
      },
    },
    "/games": {
      post: {
        tags: ["Razzia"],
        summary: "Créer une partie Razzia",
        security: enseignant,
        responses: { 200: { description: "Partie créée" } },
      },
    },
    "/results": {
      get: {
        tags: ["Razzia"],
        summary: "Résultats des parties Razzia",
        security: enseignant,
        responses: { 200: { description: "Liste des résultats" } },
      },
    },
    "/media": {
      get: {
        tags: ["Razzia"],
        summary: "Médias (images des questions)",
        security: enseignant,
        responses: { 200: { description: "Liste des médias" } },
      },
    },
  },
} as const

export const pageSwagger = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>IQ — Documentation de l'API</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css">
  <style>body{margin:0}.topbar{display:none}</style>
</head>
<body>
  <div id="swagger"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: "/api/openapi.json",
      dom_id: "#swagger",
      persistAuthorization: true,
      docExpansion: "list",
    })
  </script>
</body>
</html>`
