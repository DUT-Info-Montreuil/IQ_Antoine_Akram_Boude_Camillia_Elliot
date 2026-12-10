# Contexte du projet IQ

Synthèse du dossier de conception et d'architecture V2.1 (`docs/Dossier-de-conception-et-architecture_IQ_V2.1.docx`), des maquettes V1 (`docs/maquettes/IQ-Maquettes-V1-ecrans.pdf`), du Jira et de l'état du code. En cas de doute, le dossier de conception fait foi.

## 1. Le projet

**IQ** est un outil de quiz dynamique pour les enseignants de l'IUT de Montreuil (SAÉ 5.01A, BUT Informatique). Client : M. Aurélien Bossard.

Aujourd'hui, les cours sont des PDF projetés. IQ permet de :

1. **Préparer** : importer le PDF du cours, glisser des quiz entre ses pages, mettre à jour le PDF sans perdre les quiz, partager un cours avec un collègue.
2. **Animer** : projeter le cours en plein écran, ouvrir un quiz (QR code + code à 6 chiffres), lancer les questions une par une. Les étudiants répondent depuis leur téléphone.
3. **Classer** : leaderboard d'un quiz, page de classement placée dans le cours, leaderboard cumulé sur plusieurs quiz, podium animé.
4. **Exploiter** : résultats, export CSV au format Moodle, indices de difficulté et de discrimination, comparaison d'une année à l'autre, anonymisation en fin de formation.

Tout est hébergé sur un serveur de l'IUT, sans service extérieur.

**Équipe** : Elliot Musart, Camillia Emtir, Antoine Chen, Akram Barra, Boude Hanoune.

**Jalons** :
- Sprint 1 : du 05/11 au 26/11/2026.
- V1 (lot 1) : soutenance du 16/12/2026, tag `1.0.0`, Swagger.
- V2 (lots 2 et 3) : soutenance finale du 15/01/2027, tag `2.0.0`.

## 2. Rôles

| Rôle | Identification | Peut |
|---|---|---|
| Enseignant | Compte LDAP de l'IUT, membre du groupe `LDAP_GROUPE_ENSEIGNANTS` | Gérer ses cours, quiz et leaderboards, partager, animer, corriger, exporter, analyser, anonymiser |
| Étudiant | Compte LDAP, puis un pseudo par séance | Rejoindre une séance, répondre, voir son résultat et son rang |
| Annuaire LDAP | Système externe | Vérifier les identifiants, fournir le profil et la date de fin de formation |
| Moodle | Système externe | Recevoir les notes par import manuel du CSV |

## 3. Contraintes et décisions de conception

- Jusqu'à **100 étudiants par séance**, **10 séances simultanées** (1 000 connexions temps réel), une seule instance Node.
- Question affichée et réponse accusée en **moins d'1 s**, leaderboard en moins de 2 s. Le **minuteur fait foi côté serveur**.
- Navigateurs récents, interface responsive, pas d'application à installer.

| Sujet | Décision |
|---|---|
| Architecture | **Fork de Razzia 4.1.0**, renommé IQ, étendu (PDF, LDAP, PostgreSQL, nouveaux types de questions, résultats) |
| Barème | Points par question et par proposition, paire ou expression. Mauvaise réponse = 0 par défaut |
| Points de rapidité | `classement = arrondi(points × (1 + temps restant / durée))`. Ils comptent pour le classement, **pas** pour la note exportée |
| Ex æquo | Départagés au temps de réponse cumulé |
| Leaderboard cumulé | Somme, par étudiant (login LDAP), du meilleur score de chaque quiz rattaché |
| Taille d'un PDF | **50 Mo** max (`PDF_TAILLE_MAX_MO`), contrôlée par le front, Nginx et l'API |
| Durée d'une question | **5 à 300 s**. Réponses ouvertes **3 s** après l'énoncé (délai de lecture Razzia) |
| Enchaînement | Les questions **ne s'enchaînent pas** automatiquement (avance auto de Razzia désactivée) |
| Conservation | Nominatif pendant la formation, puis anonymisation irréversible (date de fin de formation, ou 36 mois) |
| Export Moodle | 2 CSV : les notes et l'analyse des questions |
| Correction manuelle | Réservée aux réponses libres |
| Doc API | Swagger sur `/api/docs` |

## 4. Architecture

Monorepo pnpm hérité de Razzia. **Deux principes** : le code ajouté vit dans de nouveaux modules, et les fichiers d'origine sont modifiés le moins possible. Razzia reste le remote `upstream`, pour reprendre ses correctifs de sécurité.

| Composant | Technologie | Rôle |
|---|---|---|
| Front (`packages/web`) | React 19, TypeScript, Vite, TanStack Router + Query, Zustand, Tailwind 4, i18next, **pdf.js**, qrcode.react, @dnd-kit, motion | Éditeur cours+quiz, présentation projetée, écrans étudiants |
| API REST (`packages/socket`) | Node, **Hono**, zod, @hono/zod-openapi + Swagger | Services REST, droits, règles métier |
| Temps réel (`packages/socket`) | **Socket.IO** sur `/ws` | Moteur de partie : questions, réponses, compteurs, classements |
| Partagé (`packages/common`) | Validateurs zod et types | Utilisés par le front et le serveur |
| Base | **PostgreSQL 16**, Drizzle (remplace les JSON de Razzia) | Utilisateurs, cours, quiz, séances, réponses, classements |
| Fichiers | Volume `/app/data` | Versions des PDF (`/app/data/pdf/{idCours}/v{n}.pdf`), médias |
| Auth | **LDAP** (ldapts) + JWT (8 h enseignant, 4 h étudiant) | Remplace `MANAGER_PASSWORD` |
| Livraison | GitHub Actions, Docker Compose, Nginx | HTTPS, relais `/api` et `/ws` |
| Qualité | Vitest, Playwright, k6, oxlint, oxfmt | Tests unitaires, intégration, e2e, charge |

Organisation cible (les éléments marqués « + » sont ajoutés par IQ) :

```
packages/
├─ common/src/validators/   + cours.ts, quiz.ts, resultats.ts
├─ web/src/
│  ├─ pages/                routes TanStack (+ manager/cours/…)
│  ├─ features/             + cours/, quiz/, seance/ (code IQ), game/, quizz/… (Razzia)
│  └─ locales/<lang>/       libellés (français par défaut)
├─ socket/src/
│  ├─ api/routes/           + auth, cours, quiz, seances, leaderboards, resultats
│  ├─ services/             game/, scoring/ (remplacé) + ldap, pdf, cours, quiz, seance…
│  └─ db/                   + schema.ts (Drizzle), migrations/
└─ e2e/                     tests Playwright
```

### Reprise de Razzia

| Élément | Dans IQ |
|---|---|
| Moteur de partie Socket.IO | **Modifié** : une partie par quiz rattachée à une séance, 3 types de questions, réponses écrites en base |
| Statuts de partie (SHOW_START … FINISHED) | Repris, plus `SHOW_STATS` (SCRUM-33) |
| Calcul des points (`services/scoring`) | **Remplacé** (barème IQ + rapidité) |
| Code à 6 chiffres, QR code, reconnexion | Repris (le code devient celui de la séance) |
| Écrans joueur et gestionnaire, podium, sons | Repris et **habillés** (charte IQ, écrans S1 à S4, E5, E5b, E6) |
| `MANAGER_PASSWORD`, quiz et résultats en JSON | **Retirés** (remplacés par LDAP et PostgreSQL) |
| Types « estimation » et mode « survey » | Désactivés (le code reste en place) |
| Médias (`/api/media`) | Repris, réservés aux enseignants |

## 5. Modèle de données (MLD)

Noms en français sans accent. Les éléments repris de Razzia gardent leur nom anglais.

- `utilisateur` (id, login, nom, prenom, email, role ENSEIGNANT|ETUDIANT, date_premiere_connexion, date_fin_formation)
- `cours` (id, titre, code_ressource, dates, #id_proprietaire)
- `partage_cours` (#id_cours, #id_utilisateur, droit LECTURE|EDITION, date_partage)
- `version_pdf` (id, #id_cours, numero, chemin_fichier, nb_pages, taille_octets, date_import). La version courante est celle de plus grand numéro.
- `quiz` (id, #id_cours, titre, mode_affichage CLASSEMENT|STATISTIQUES|AUCUN, afficher_leaderboard, sert_notation, statut_placement PLACE|MIS_DE_COTE, apres_page, rang, ordre_mise_de_cote, options_partie jsonb)
- `question` (id, #id_quiz, ordre, type QCM|RELIER|LIBRE, enonce, duree_secondes 5–300, points_max, options jsonb)
- `proposition` (id, #id_question, ordre, libelle, est_correcte, points)
- `paire` (id, #id_question, ordre, element_gauche, element_droit)
- `expression_correction` (id, #id_question, ordre, motif, points)
- `leaderboard` (type QUIZ|CUMULE), `leaderboard_quiz`, `page_classement`
- `seance` (#id_version, #id_animateur, code_acces, statut OUVERTE|TERMINEE), `participation` (pseudo unique dans la séance, anonymise)
- `lancement` (ouverture d'une question en séance, date_cloture_prevue, statut OUVERTE|CLOSE)
- `reponse` (contenu, temps_restant_ms, points_reponse, points_classement, mode_correction AUTO|A_CORRIGER|MANUELLE), `correction`, `journal_anonymisation`

Le schéma est implémenté avec Drizzle dans `packages/socket/src/db/` et décrit dans `BD.md`. La migration `0001` ajoute `question.options` et `quiz.options_partie` (jsonb), absents du dossier, pour les réglages Razzia saisis dans E4. La migration `0002` ajoute la table `element_deroule` (ordre global des pages du PDF et des quiz, SCRUM-17), elle aussi absente du dossier : une fois enregistré, cet ordre fait référence et `quiz.apres_page` / `quiz.rang` en sont recalculés (`apres_page = 0` : quiz avant la page 1).

Règles clés (RG) :
- **RG-06** : un quiz a au moins une question ; une question a une durée et des points max.
- **RG-07** : un QCM a au moins 2 propositions, chacune avec ses points ; un « relier » a au moins 2 paires ; une réponse libre a 0 ou plusieurs expressions avec leurs points.
- **RG-13** : au plus une réponse par participation et par lancement.

## 6. Cas d'utilisation, écrans et lots

| CU | Intitulé | Écrans | Lot |
|---|---|---|---|
| 1.1 | S'authentifier (LDAP) | E1 | 1 |
| 1.2 | Importer un support de cours PDF | E2, E3 | 1 |
| 1.3 | Insérer et paramétrer un quiz | E3, E4 | 1 (QCM), 2 |
| 1.4 | Mettre à jour le PDF et réappliquer les quiz (« À replacer ») | E2, E3 | 2 |
| 1.5 | Partager un cours (LECTURE / EDITION) | E2, E10 | 3 |
| 2.1 | Présenter le cours et lancer un quiz | E5, E5b, E6 | 1 |
| 2.2 | Rejoindre un quiz (QR, LDAP, pseudo) | S1, S2 | 1 |
| 2.3 | Répondre à une question | S3, S4 | 1 (QCM), 2 |
| 2.4 | Consulter et corriger les réponses | E8 | 2 |
| 3.1 | Leaderboard d'un quiz | E6, S4 | 2 |
| 3.2 | Leaderboard cumulé | E6, E7 | 3 |
| 4.1 | Consulter, exporter (Moodle), supprimer les résultats | E9 | 3 |
| 4.2 | Analyser les questions (p, D, point-bisériale, alpha) | E9 | 3 |
| 4.3 | Anonymiser les résultats | E9 | 3 |

Écrans des maquettes : E1 connexion, E2 « Mes cours » et modale d'import, E3 éditeur cours+quiz (déroulé), E4 paramétrage d'un quiz, E5 salle d'attente puis question en cours, E5b bonne réponse et statistiques, E6 classement. Côté étudiant : S0 saisie du code, S1 connexion IUT et pseudo, S2 attente, S3 réponse, S4 bonne ou mauvaise réponse. La mascotte s'appelle **Plume**.

## 7. Contrats d'API (extraits)

Format d'erreur commun : `{ statusCode, code, message, erreurs: [{ champ, message }], horodatage, chemin }`.
Codes de retour : 400 saisie, 401, 403 droit, 404, 409 conflit d'état, 410 trop tard, 413 fichier trop gros, 422 règle métier, 429, 503 annuaire.

| Route | Accès | Notes |
|---|---|---|
| `POST /api/auth/login` | Public | `{login, motDePasse}` → `{jeton, expireLe, utilisateur}` |
| `GET /api/cours` | Enseignant | `CoursResume[]` (cours propres et partagés) |
| `POST /api/cours` | Enseignant | multipart `fichier, titre, codeRessource?` → 201 `CoursDetail` ; 400 pas un PDF, 413, 422 illisible |
| `GET /api/cours/{id}` | Lecture | `CoursDetail` (versions, deroule, misDeCote) |
| `GET /api/cours/{id}/versions/{n}/fichier` | Lecture | `application/pdf` |
| `POST /api/cours/{id}/versions` | Propriétaire | nouvelle version, éléments mis de côté |
| `PUT /api/cours/{id}/deroule` | Édition | `{ordre: ElementOrdre[]}` (toutes les pages du PDF et les quiz, dans l'ordre voulu) → `{ordre}` avec positions ; 400 page, quiz ou doublon invalide, 409 question ouverte. **Écart au dossier** : les pages du PDF sont réordonnables (SCRUM-17) |
| `POST /api/cours/{id}/quiz` | Édition | `QuizSaisie` → 201 `Quiz` ; 400 saisie ou page inexistante |
| `GET` / `PUT` / `DELETE /api/quiz/{id}` | Lecture / Édition | 409 si une question est ouverte ; `DELETE ?forcer=true` supprime aussi les réponses (409 sinon) |
| `POST /api/quiz/expressions/test` | Enseignant | `{motif, exemples[]}` |
| `POST /api/seances` | Lecture du cours | `{idCours}` → `{idSeance, codeAcces, urlAcces}` ; 409 cours sans PDF |
| `POST /api/seances/{id}/fin` | Animateur | → `{idSeance, statut, dateDebut, dateFin, nbParticipants}` ; 409 déjà terminée |
| `GET /api/acces/{code}` | Public | `{idSeance, titreCours}` ; 400 code mal formé, 404 aucune séance en cours, 429 après 60 codes faux par minute et par adresse |
| `POST /api/seances/{id}/participants` | Étudiant | `{pseudo}` → 201 `{participation, ticket}` (200 si déjà inscrit, pseudo d'origine) ; 400 pseudo invalide, 403 enseignant, 404 séance inconnue, 409 pseudo pris `{error, suggestion}`, 410 séance terminée |

Objets principaux :
- `CoursResume` : id, titre, codeRessource, proprietaire, droit, versionCourante, nbPages, nbQuiz, dateModification.
- `ElementDeroule` : type QUIZ|PAGE_CLASSEMENT, id, titre, apresPage, rang, ordreMiseDeCote, nbQuestions, dureeSecondes.
- `QuizSaisie` : titre, apresPage, rang, modeAffichage, afficherLeaderboard, sertNotation, optionsPartie, questions[]. Schéma zod partagé : `common/src/validators/quiz.ts`.
- `QuestionSaisie` : type, enonce, dureeSecondes, pointsMax, propositions[], paires[], expressions[], options.
- `Quiz` : `QuizSaisie` + id, idCours.
- `ElementOrdre` : `{type: "PAGE", numeroPdf}` ou `{type: "QUIZ", id}`. `CoursDetail.ordre` en donne la liste avec `position` (0, 1, 2…) : c'est l'ordre que l'éditeur E3 et la présentation doivent afficher. Schéma zod : `common/src/validators/deroule.ts`.

Événements temps réel ajoutés par IQ : `manager:openQuiz {idSeance, idQuiz}` (réponse `manager:quizOpened {idSeance, idQuiz, gameId, inviteCode, questionsIgnorees}`, refus en `game:errorMessage`), `manager:closeQuestion {gameId}` (clôture anticipée, SCRUM-31), `game:questionClosed {question, raison}` (diffusé à toute la partie), `manager:endQuiz`, `player:matchedPairs`, `player:freeAnswer`, statut `SHOW_STATS`. Les autres reprennent les noms Razzia (`manager:advance`, `player:login`, `player:selectedAnswer`, `game:status`…).

## 8. État d'avancement du front (sprint 1)

Les branches front du sprint 1 (SCRUM-11, 12, 24 : E2, import, E3, E4, présentation, salle d'attente E5) sont fusionnées dans `dev`. Restent à part `docs/maquettes-conception` (maquettes et dossier de conception) et `fix/importer-support-pdf`. Sprint 2 : SCRUM-31 « Clôturer une question » sur `feat-front/clore-question` (voir `front.md` § 12). SCRUM-25 « Rejoindre un quiz » (écrans S0 à S2) sur `feat-front/rejoindre-une-seance` (voir `front.md` § 13). SCRUM-27 « Lancer une question » (écrans E5 question en cours et S3 répondre, `features/seance/components/QuestionEnCours.tsx` et `RepondreQuestion.tsx`, affichés en séance à la place des écrans Razzia `SHOW_QUESTION` et `SELECT_ANSWER`) sur `feat-front/lancer-une-question`. SCRUM-33 « Afficher le résultat après question » (E5b, `ResultatQuestion.tsx`) (PR #32), branché sur le moteur sur `feat-front/afficher-resultat-statistiques` : E5b affiche `SHOW_STATS` (mode STATISTIQUES, bouton « Question suivante ») et `SHOW_RESPONSES` (mode CLASSEMENT, bonne réponse seule, bouton « Afficher le classement ») ; en mode AUCUN, l'écran de la question close propose « Question suivante ». Plus de mock. SCRUM-37 « Terminer le quiz » (E6, `ClassementQuiz.tsx`) sur `feat-front/terminer-le-quiz` : en séance, `FINISHED` affiche le podium du top 3 (ou un message si `classementMasque`) ; « Reprendre le cours » envoie `manager:endQuiz` et revient à la présentation sur `manager:quizEnded` ; l'étudiant repasse sur S2 à `game:quizEnded`. Pas de places 4 à 9 ni de flèches d'évolution (le moteur n'envoie que le top 3).

Modules front IQ :
- `features/cours/` : types, API (`api/http.ts`, et `api/mock.ts` sur IndexedDB), pdf.js, composants E2 et E3, styles `ui.ts`.
- `features/quiz/` : types, validation RG-06 / RG-07 (+ tests), API et mock, composants E4.
- `features/seance/` : salle d'attente E5, contexte de séance, `moteur.ts` (adaptateur vers le moteur Razzia).
- `pages/manager/cours/` : `index` (E2), `$coursId` (E3), `quiz.$coursId` (E4), `presenter.$coursId` (présentation).

**État du back** (`packages/socket`, branches `feat-back/*`) :
- Base PostgreSQL et Drizzle (SCRUM-67), décrite dans `BD.md`.
- SCRUM-49 « Importer un support PDF » : `GET/POST /api/cours`, `GET /api/cours/{id}`, `GET …/versions/{n}/fichier` (CoursService, PdfService).
- SCRUM-56 « Insérer un quiz dans le cours » : `POST /api/cours/{id}/quiz`, `GET/PUT/DELETE /api/quiz/{id}` (QuizService). Le quiz est rangé à son rang après sa page, les autres quiz de la page sont décalés.
- SCRUM-80 (back de SCRUM-17) « Déplacer » : `PUT /api/cours/{id}/deroule` et `CoursDetail.ordre` (DerouleService). Pages du PDF et quiz réordonnables, quiz possible avant la page 1, quiz mis de côté replacés. Enregistrement atomique ; QuizService range aussi ses créations et modifications dans l'ordre enregistré. Côté front : E3 doit envoyer l'ordre complet après un glisser-déposer, et **la présentation doit lire `ordre`** au lieu de recalculer depuis `apresPage`.
- SCRUM-64 « Ouvrir un quiz » (CU 2.1, figure 12) : `POST /api/seances`, `POST /api/seances/{id}/fin` et l'événement `manager:openQuiz`. Le serveur lit le quiz en base, le convertit en QCM Razzia et crée la partie **avec le code de la séance**, commun à tous ses quiz. Contrôles : animateur, séance ouverte, aucune question ouverte, quiz du cours. Les joueurs des quiz précédents de la séance sont inscrits d'office (`game:successJoin`). Remplace `features/seance/moteur.ts` côté front. Hors périmètre : réponses et lancements en base (SCRUM-28), `GET /api/acces/{code}` et participants LDAP (CU 2.2), reconstruction après redémarrage, RELIER/LIBRE en séance.
- SCRUM-28 « Répondre à un QCM » (CU 2.3) : dans une partie de séance, chaque question ouverte crée un `lancement` (`date_cloture_prevue`, puis `CLOSE` à l'échéance, à la clôture anticipée ou à la fin de séance). Chaque réponse est horodatée par le serveur, refusée après la clôture prévue (`errors:reponse.tempsEcoule`), en double (`dejaEnregistree`), hors séance (`nonInscrit`) ou mal formée (`contenuInvalide`), notée par `ScoreService` selon le **mode de score** choisi dans E4 (STRICT : les points des bonnes réponses seulement si elles sont toutes cochées et aucune mauvaise ; EQUILIBRE : bonnes réponses cochées moins une bonne réponse moyenne par mauvaise cochée ; INDULGENT : bonnes réponses cochées), ramenée entre 0 et `pointsMax`, puis points de classement avec la rapidité. Le nombre de bonnes réponses n'est plus envoyé aux joueurs (`SELECT_ANSWER` sans `correctAnswersCount`) et **écrite en base avant l'accusé** `WAIT`. Le moteur classe et affiche ces points IQ (`SHOW_RESULT`, classement) ; les parties Razzia classiques gardent leur calcul. Étudiant provisoire `razzia:<clientId>` par session en attendant le LDAP et le CU 2.2. Hors périmètre : RELIER / LIBRE (lot 2), correction manuelle (CU 2.4), statistiques et leaderboard en base (CU 3.1), reconstruction après redémarrage.
- SCRUM-31 « Clôturer une question » (CU 2.1) : une seule clôture côté moteur pour les trois cas (fin du temps `TEMPS_ECOULE`, enseignant `ENSEIGNANT`, tous les joueurs connectés ont répondu `TOUS_ONT_REPONDU`). L'enseignant envoie `manager:closeQuestion {gameId}` (réservé au gestionnaire de la partie ; sans question ouverte, la demande ne fait rien, donc un double clic ne saute pas l'écran de résultat). `manager:advance` pendant une question clôt aussi, comme dans Razzia. La clôture est **immédiate** (le minuteur n'attend plus le tick suivant) : les nouvelles réponses sont refusées (`errors:reponse.tempsEcoule`), tous les clients reçoivent `game:questionClosed {question, raison}`, les réponses reçues à temps mais encore en cours d'écriture en base sont attendues au plus 5 s (au-delà, la question se ferme quand même et une écriture terminée trop tard est retirée de la base et refusée en `tempsEcoule`, pour ne jamais compter dans la question suivante), le `lancement` passe en `CLOSE` avec sa `date_cloture` (antérieure à `date_cloture_prevue` pour une clôture anticipée, conservée si la séance se termine ensuite), puis le résultat part (`SHOW_RESULT` / `SHOW_RESPONSES`). Une partie retirée (fin de séance, nouveau quiz) s'arrête sans envoyer de résultat.
- SCRUM-27 « Lancer une question » (CU 2.1, back SCRUM-99) : en séance, **pas d’avance automatique** (`Game.imposerAvanceManuelle`, le réglage `autoAdvance.enable` reste à `false` même via `PATCH /api/games/{id}/settings`) : chaque question part au clic de l’enseignant (`manager:advance`). Délai de lecture borné à 3–15 s et durée à 5–300 s à la conversion (`versMoteur`), même si le jsonb en base est faux. **Minuteur serveur calé sur une échéance** : le moteur fixe la fin de la fenêtre de réponse, le `lancement` l’enregistre telle quelle en `date_cloture_prevue`, et `game:cooldown` envoie chaque seconde le temps restant recalculé depuis cette échéance (pas de dérive, fin au même instant que la clôture prévue). Qui arrive en cours de question (reconnexion, onglet rechargé, étudiant en retard avec le code) reçoit le **temps restant**, pas la durée complète (`SELECT_ANSWER.time`, `SHOW_QUESTION.cooldown`) ; le retardataire reçoit aussi `game:updateQuestion` et peut répondre ; arrivé pendant la clôture ou les résultats, il attend (`WAIT game:attenteSuite`). L’enseignant qui se reconnecte retrouve le compteur de réponses (`game:playerAnswer`). Si l’écriture du lancement échoue, la question **ne s’ouvre pas** : l’énoncé reste affiché, l’enseignant reçoit `errors:seance.lancementImpossible` (aussi à sa reconnexion) et « Suivant » relance l’ouverture ; cette question sans lancement ne bloque pas l’ouverture d’un autre quiz. Un lancement écrit après la fin de la séance est clos aussitôt, et la clôture d’un ancien quiz ne touche plus à l’état du quiz suivant.
- SCRUM-37 « Terminer le quiz » (CU 2.1, back SCRUM-119) : `manager:endQuiz {gameId}` (animateur de la séance seulement) ferme proprement la partie du quiz : question en cours close en base (réponses en écriture attendues), joueurs gardés comme participants de la séance (sauf ceux partis ou exclus), puis `game:quizEnded {idSeance}` à la partie et `manager:quizEnded {idSeance, gameId}` à l’enseignant ; personne n’est renvoyé à l’accueil et la séance reste OUVERTE (« Terminer la séance » la passe ensuite en TERMINEE). Refus en `game:errorMessage` : `errors:seance.nonAutorise` (étudiant ou autre enseignant), `errors:seance.introuvable` (partie inconnue, déjà terminée ou hors séance), `errors:seance.finQuizImpossible` (erreur inattendue). `manager:leave` d’une partie de séance fait la même fin propre au lieu de renvoyer les étudiants (le front peut abandonner son contournement). Si « afficher le classement » (`afficherLeaderboard`, E4) est décoché, `FINISHED` n’envoie aucun nom (`top: []`, `classementMasque: true`) ; chaque étudiant garde son rang.
- SCRUM-36 « Consulter son résultat et son rang » (CU 2.3, back SCRUM-115) : à chaque clôture d’une question de séance, le moteur relit en base (`reponse` des lancements du quiz en cours) les points de classement de la question, le total et le temps cumulé de chaque participant, puis retrie le classement avec les mêmes règles qu’en SCRUM-32 (total jamais sous 0 au fil des questions, question sans réponse = toute sa durée, ex æquo au temps cumulé). `SHOW_RESULT` (points, myPoints, rank, aheadOfMe), `SHOW_LEADERBOARD` et le rang final viennent donc de la même source : points affichés = `points_classement`, rang de l’étudiant = rang au projecteur. Si la lecture échoue, les valeurs du moteur sont gardées ; un joueur sans participation garde les siennes (il n’a rien répondu). Les lancements d’un quiz précédent de la séance ne comptent pas. Corrigé au passage : un joueur sans réponse recevait `points: -0`.
- SCRUM-33 « Afficher le résultat après question » (CU 2.1, back SCRUM-111) : à l’ouverture d’un quiz de séance, le moteur reçoit son `modeAffichage` (E4). Après la clôture, chaque étudiant reçoit toujours `SHOW_RESULT`. Côté enseignant : **STATISTIQUES** → statut `SHOW_STATS {question, answers, solutions, media, type, note, repartition[], pourcentages[], totalReponses, totalJoueurs}`, répartition anonyme lue en base (table `reponse` du lancement clos, une fois les réponses en cours d’écriture attendues) ; si la lecture échoue, le moteur prend les réponses qu’il a reçues ; pas d’étape classement. **CLASSEMENT** → comportement Razzia (`SHOW_RESPONSES` puis `SHOW_LEADERBOARD`). **AUCUN** → aucun écran de résultat pour l’enseignant, « Suivant » ouvre directement la question suivante (le moteur n’enchaîne jamais seul, SCRUM-27). Une partie Razzia classique n’a pas de mode et garde son comportement. L’écran E5b rend `SHOW_STATS` (SCRUM-112).
- SCRUM-32 « Calculer le score » (CU 2.3, back SCRUM-107) : `ScoreService` sépare la **note** (`points_reponse`, barème seul entre 0 et `pointsMax`, sans rapidité ni pénalité, celle qu’on exporte) et les **points de classement** (`points_classement`, note × (1 + temps restant / durée), ou −pénalité pour une mauvaise réponse). Une mauvaise réponse est une réponse qui coche au moins une proposition et ne rapporte rien ; la **pénalité** saisie dans E4 est bornée entre 0 et `pointsMax`, une réponse vide n’est pas pénalisée. Les points affichés à l’étudiant (`SHOW_RESULT.points`) sont exactement ceux de la base : le moteur ne réapplique plus la pénalité Razzia aux réponses de séance ; le total ne passe pas sous 0. **Ex æquo** départagés au temps de réponse cumulé sur le quiz (mesuré par le serveur ; une question sans réponse compte toute sa durée) ; une égalité parfaite donne le même rang (1, 2, 2, 4) dans `SHOW_RESULT`, `FINISHED` et le résultat sauvegardé ; les parties Razzia classiques sont départagées de la même façon. Garde-fous : jamais de NaN (durée nulle, temps inconnu), mode de score inconnu en base noté en STRICT, points EQUILIBRE arrondis à l’entier.
- SCRUM-25 « Rejoindre un quiz » (CU 2.2) : `GET /api/acces/{code}` puis `POST /api/seances/{id}/participants {pseudo}` puis `player:login {ticket}`. **Pseudo** : 1 à 16 caractères visibles (emojis composés comptés pour un), espaces normalisés, sans caractère de contrôle ou invisible, filtre de mots (`common/validators/pseudo.ts`), **unique dans la séance sans tenir compte de la casse ni des accents** (« Élise » = « elise »), inscriptions traitées une par une par séance. 409 avec une `suggestion` (« Alice2 »). **Ticket de séance** : signé, 5 min, **à usage unique**, lié à la session ; il désigne la séance, pas une partie. À `player:login` : sans quiz ouvert (ou quiz verrouillé), l'étudiant reçoit `player:seanceJoined {idSeance, pseudo, titreCours}` et attend ; avec un quiz ouvert, il le rejoint (`game:successJoin`, `manager:newPlayer`) ; déjà dans le quiz (autre onglet), il reprend son état (`player:successReconnect`). Refus en `game:reset` : `seance.ticketDejaUtilise`, `auth.unauthorized` (ticket d'une autre session), `game.managerCannotJoin`, `seance.terminee`. Les quiz suivants l'inscrivent d'office sous son pseudo de séance, même si le quiz génère des pseudos ; un étudiant qui quitte un quiz ou en est exclu ne l'est plus, jusqu'à son retour avec le code. La fin de séance prévient aussi les étudiants en attente (salle `seance:<id>`). L'écran Razzia actuel (`POST /api/games/join`) passe par cette inscription pour une partie de séance. **Identité** : en attendant le LDAP (SCRUM-8), l'étudiant est le compte provisoire `razzia:<clientId>` (`identiteEtudiant`, seul point à remplacer). Hors périmètre : LDAP, changement d'appareil, reconstruction après redémarrage, bannissement d'un étudiant exclu.
- SCRUM-39 « Afficher le leaderboard d'un quiz » (CU 3.1, `ClassementService.classementQuiz`, Tableaux 38 et 48) : `GET /api/quiz/{idQuiz}/classement?seance=&limite=` (enseignant avec droit de lecture sur le cours) → `Classement {idQuiz, idSeance, lignes: [{rang, rangPrecedent, pseudo, points}], nbParticipants}` (schéma et types dans `common/validators/classement.ts` ; `idQuiz` et `idSeance` ajoutés au contrat). Classement d'**un seul quiz dans une séance**, recalculé depuis la table `reponse` (les `points_classement` que le moteur affiche), avec les règles de SCRUM-32 / SCRUM-36 : total jamais sous 0, ex æquo au temps cumulé (question sans réponse = toute sa durée), égalité parfaite au même rang (1, 2, 2, 4). Sans `seance`, la dernière séance où le quiz a été joué (`idSeance: null` et liste vide s'il ne l'a jamais été) ; un quiz rouvert dans la séance ne compte que sa dernière partie. `rangPrecedent` = rang avant la dernière question jouée (null après une seule). `limite` de 1 à 100 (toutes les lignes par défaut), `nbParticipants` compte toujours tout le classement. Erreurs : 400 `errors:invalidRequest`, 401, 403 `errors:cours.accesRefuse`, 404 `errors:quiz.introuvable` / `errors:seance.introuvable` (séance inconnue ou d'un autre cours). Sont classés les participants ayant répondu au moins une fois (un étudiant qui n'a jamais répondu n'a aucune trace en base). Les scores restant en base par réponse, le leaderboard cumulé (SCRUM-40 à 42) pourra s'en servir sans nouveau stockage. Hors périmètre : branchement du moteur (`SHOW_LEADERBOARD`, `FINISHED`) sur ce service, leaderboard cumulé, accès de l'étudiant à son rang (`rangEtudiant`).
- SCRUM-13 « Créer une question QCM » : validation serveur des quiz **Razzia** (`quizzValidator`, routes `POST` et `PATCH /api/quizz`), selon la spécification d'Antoine : énoncé et propositions non vides ni faits d'espaces, au moins 2 propositions et 1 bonne réponse, indices de `solutions` dans les propositions (`errors:quizz.invalidSolution`), `maxPoints` et points entiers ≥ 0, autant de points que de propositions (`answerPointsLength`). Avec un barème `answerPoints` (hors estimation) : mauvaise réponse à 0 point (`wrongAnswerWithPoints`), bonne réponse à 1 point au moins (`correctAnswerNoPoints`), **somme des bonnes réponses ≤ `maxPoints`** (1 000 par défaut, `pointsAboveMax`). Sans barème, la question garde le score Razzia (anciens quiz, `example.json`). `repartirPoints` (`common/src/questions/points.ts`) partage `maxPoints` à parts égales entre les bonnes réponses, le reste aux premières, pour une somme égale au maximum : l'éditeur QCM l'applique quand on coche une bonne réponse, retire une proposition ou change le maximum, et affiche l'erreur de somme sous les propositions. Même règle pour les quiz **IQ** (éditeur E4, `common/validators/quiz.ts` et `features/quiz/validation.ts`) : la somme des points des bonnes réponses d'un QCM ne dépasse pas `pointsMax` (`errors:quiz.sommePointsSuperieureMax`, sauf si un point dépasse déjà seul le maximum) ; E4 répartissait déjà le maximum quand on coche une réponse, en retire une ou change le maximum.
- Limites communes : un seul enseignant provisoire (`enseignant`) en attendant le LDAP, routes réservées au gestionnaire Razzia, PDF rangés dans `config/pdf/`.

Le front fonctionne encore par défaut sur des **mocks** qui respectent les contrats ci-dessus, et `VITE_API_MOCK=false` bascule sur les vraies routes. Le temps réel passe par le moteur Razzia existant : `moteur.ts` copie le quiz IQ au format QCM Razzia et crée la partie, en attendant `manager:openQuiz`. Le moteur ne joue que les QCM : en séance, les questions « relier » et « libre » sont ignorées avec un message.

Ajouts au contrat proposés par le front, **retenus par le back** :
- `nbPages` dans `CoursResume` ;
- `nbQuestions` et `dureeSecondes` dans `ElementDeroule` ;
- `options` par question (délai de lecture, pénalité, mode de score, catégorie, média, note), colonne `question.options` ;
- `optionsPartie` par quiz (pseudos générés, réponses seules), colonne `quiz.options_partie`.

Erreurs 409 du QuizService : `errors:seance.questionOuverte`, `errors:seance.quizDejaJoue` (un quiz déjà joué ne peut plus changer de questions) et `errors:seance.reponsesExistantes` (suppression sans `forcer`).

## 9. Jira

Site `iqprojet.atlassian.net`, projet **SCRUM**, « SCRUM Sprint 1 ». Chaque story a 4 sous-tâches : Conception, DevFront, DevBack, Cahier de recettes. Statuts : À faire → En cours → En cours de revue → Terminé.

| Story | DevFront | DevBack |
|---|---|---|
| SCRUM-11 Importer un support PDF | SCRUM-48 (Camillia) | SCRUM-49 |
| SCRUM-12 Insérer un quiz dans le cours | SCRUM-57 (Camillia) | SCRUM-56 |
| SCRUM-13 Créer une question QCM | SCRUM-52 (Antoine) | validation serveur et répartition du barème |
| SCRUM-24 Ouvrir un quiz | SCRUM-65 (Camillia) | SCRUM-64 |
| SCRUM-28 Répondre à un QCM | SCRUM-59 (Antoine) | — (Conception : SCRUM-58, Camillia) |
| SCRUM-67 Création BD | SCRUM-70 | — |

## 10. Points ouverts

- L'éditeur E4 d'IQ recoupe l'éditeur QCM Razzia de SCRUM-13 : choisir lequel garder.
- L'authentification est encore celle de Razzia (`MANAGER_PASSWORD`) : le LDAP (CU 1.1) reste à faire.
