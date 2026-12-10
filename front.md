# Front IQ — documentation technique

Ce que contient le front d'IQ (`packages/web`), comment il est organisé, et ce qui reste branché sur des simulations en attendant le back. Pour le contexte du projet, voir `context.md`. Pour les règles de travail, voir `CLAUDE.md`.

> État au 05/12/2026 (sprint 2). Tout le code du sprint 1 est fusionné dans `dev`. Le front appelle le vrai back par défaut (`VITE_API_MOCK=true` repasse sur le mock). Voir les sections 9 et 12.

## 1. Vue d'ensemble

- **Stack** (reprise de Razzia) : React 19, TypeScript, Vite, TanStack Router (routes en fichiers) et TanStack Query, Zustand, Tailwind CSS 4, i18next, zod, Radix UI, lucide-react.
- **Ajoutés par IQ** : `pdfjs-dist` pour lire et afficher les PDF, `@fontsource-variable/montserrat` pour la police de la charte.
- **Principe** : le code IQ vit dans des modules à part (`features/cours`, `features/quiz`, `features/seance`, `pages/manager/cours`). Les fichiers Razzia sont touchés le moins possible. Il y en a 4, listés en section 8.
- **Back** : le back IQ n'existe pas encore. Le front fonctionne avec une **API simulée dans le navigateur (mock IndexedDB)** qui respecte les contrats du dossier de conception. Le temps réel passe par le **moteur de partie Razzia** existant.

## 2. Écrans et routes

Toutes les pages enseignant IQ sont sous `/manager/cours`. Le layout `pages/manager/cours/layout.tsx` vérifie le rôle (gestionnaire Razzia, en attendant le rôle ENSEIGNANT issu du LDAP), et applique la police Montserrat et le fond de la charte.

| Écran (maquette) | Route | Fichier | Story |
|---|---|---|---|
| E2 « Mes cours » + modale d'import | `/manager/cours` | `pages/manager/cours/index.tsx` | SCRUM-11 |
| E3 éditeur du cours (déroulé) | `/manager/cours/$coursId` | `pages/manager/cours/$coursId.tsx` | SCRUM-11, SCRUM-12 |
| E4 paramétrer un quiz | `/manager/cours/quiz/$coursId?apresPage=&quiz=` | `pages/manager/cours/quiz.$coursId.tsx` | SCRUM-12, 14, 15, 16, 17 |
| Présentation du cours (E5) | `/manager/cours/presenter/$coursId?etape=` | `pages/manager/cours/presenter.$coursId.tsx` | SCRUM-22 |
| E5 salle d'attente du quiz | `/party/manager/$gameId?cours=&page=&etape=&quiz=` | `pages/party/manager/$gameId.tsx` (Razzia) + `features/seance/components/SalleAttente.tsx` | SCRUM-24 |
| S0 code et S1 pseudo (étudiant) | `/?pin=` | `pages/(auth)/index.tsx` (Razzia) + `features/seance/components/RejoindreSeance.tsx` | SCRUM-25 |
| S2 attente (étudiant) | `/seance/$idSeance`, puis `/party/$gameId` | `pages/seance/$idSeance.tsx` + `features/seance/components/AttenteSeance.tsx` | SCRUM-25 |

Parcours :

1. Connexion gestionnaire (`/manager`, mot de passe Razzia). Après connexion, on arrive sur **E2**.
2. **E2** : importer un PDF (modale), puis ouvrir un cours (E3) ou le présenter.
3. **E3** : déroulé du PDF en vignettes. Un « + » entre deux pages ou le bouton « Ajouter un quiz » ouvre **E4**. Un clic sur une carte de quiz le rouvre dans E4.
4. **E4** : saisie du quiz. « Enregistrer » ramène à E3.
5. **Présenter** : plein écran, une étape par page. Les quiz sont des étapes, et « Ouvrir le quiz » mène à la **salle d'attente E5**.
6. **E5** : « Lancer la question 1 » enchaîne sur les écrans de partie Razzia. « Terminer la séance » revient à la même étape de la présentation.

Les maquettes sont dans `docs/maquettes/IQ-Maquettes-V1-ecrans.pdf`.

## 3. Modules

```
packages/web/src/
├─ features/cours/            cours, PDF, écrans E2 et E3
│  ├─ types.ts                CoursResume, CoursDetail, ElementDeroule, VersionPdf, CoursSource
│  ├─ validation.ts           contrôles d'import (extension, 50 Mo, titre, code ressource)
│  ├─ pdf.ts                  pdf.js : ouvrirPdf, aSignaturePdf, analyserPdf (signature + nb de pages)
│  ├─ hooks/usePdfDocument.ts ouvre un PDF et le libère au démontage
│  ├─ queries.ts              TanStack Query + choix mock / HTTP (API_COURS_MOCK)
│  ├─ api/http.ts             vraies routes /api/cours + helper `requete` (jeton, erreurs)
│  ├─ api/mock.ts             mock IndexedDB (cours, fichiers PDF, quiz), UTILISATEUR_MOCK
│  ├─ api/erreurs.ts          codes HTTP → clés i18n
│  ├─ ui.ts                   styles de la charte : bouton.*, champ, couleurBadge, initiales
│  └─ components/             IqHeader, CoursCard, ImportCoursDialog, DerouleCours, PdfPageCanvas
├─ features/quiz/             quiz d'un cours, écran E4
│  ├─ types.ts                QuizSaisie, QuestionSaisie (QCM | RELIER | LIBRE), options moteur
│  ├─ validation.ts           règles RG-06 / RG-07, barème, réponse libre (normaliser, évaluer, RE2, accents)
│  ├─ expressions.ts          combinerResultats : test des expressions sur des exemples
│  ├─ api/index.ts            QuizSource (quizHttp / quizMock) et ExpressionsSource (expressionsHttp / expressionsMock)
│  ├─ queries.ts              quizQuery, creerQuiz, modifierQuiz, supprimerQuiz, testerExpression(s)
│  └─ components/             ListeQuestions, EditeurQuestion, EditeurPropositions, EditeurPaires,
│                             EditeurExpressions, OptionsAvancees, ParametresQuiz, champs
├─ features/seance/           séance en salle
│  ├─ contexte.ts             contexte de séance passé dans l'URL (cours, page, étape, quiz)
│  ├─ moteur.ts               adaptateur quiz IQ → moteur Razzia (voir section 5)
│  └─ components/SalleAttente.tsx   écran E5 (QR code, code, étudiants en direct)
├─ pages/manager/cours/       routes IQ (section 2)
└─ assets/iq/                 logo-iq.png, plume.png (découpés dans les maquettes)
```

## 4. API simulée (mock) et passage au vrai back

`features/cours/queries.ts` choisit la source :

```ts
export const API_COURS_MOCK = import.meta.env.VITE_API_MOCK === "true"
```

- **Par défaut (vraies routes)** : le front appelle le back. Les clients `coursHttp`, `quizHttp` et `expressionsHttp` appellent les routes du tableau ci-dessous.
- **Mock : lancer le front avec `VITE_API_MOCK=true`** (démo sans back). Tout est stocké dans l'**IndexedDB** du navigateur (base `iq-mock-cours`, stores `cours`, `fichiers`, `quiz`). Les données survivent au rechargement, mais restent propres à chaque navigateur. Un badge « Mode démo » l'indique dans E2 et E3. Le mock reproduit les contrôles du serveur (signature `%PDF`, PDF lisible, règles du quiz, codes 400, 404, 413 et 422) et une petite latence.

Routes appelées par défaut :

| Besoin | Route (dossier de conception) | Client |
|---|---|---|
| Lister les cours | `GET /api/cours` | `coursHttp.lister` |
| Importer un PDF | `POST /api/cours` (multipart `fichier, titre, codeRessource?`) | `coursHttp.creer` |
| Détail d'un cours | `GET /api/cours/{id}` | `coursHttp.obtenir` |
| Fichier PDF | `GET /api/cours/{id}/versions/{n}/fichier` | `coursHttp.lireFichier` |
| Créer un quiz | `POST /api/cours/{id}/quiz` (QuizSaisie) | `quizHttp.creer` |
| Lire, modifier, supprimer un quiz | `GET` / `PUT` / `DELETE /api/quiz/{id}` | `quizHttp.*` |
| Tester une expression sur des exemples | `POST /api/quiz/expressions/test` (`{motif, exemples}` → `{resultats: [{texte, reconnu}]}`) | `expressionsHttp.tester` |

Les erreurs HTTP deviennent des `ApiError(status, cléI18n)` (`api/erreurs.ts`). Un 401 efface le jeton.

Test des expressions (SCRUM-15, CU 1.3 étape 3) : `expressionsMock` compile le motif comme le serveur (insensible à la casse, syntaxe RE2) et le teste sur chaque exemple nettoyé ; un motif invalide ou non supporté donne un 400 `errors:quiz.expressionInvalide`. Côté HTTP, les exemples partent **bruts** (le serveur les nettoie). Un 400 garde sa clé si elle commence par `errors:quiz.`, sinon il devient `errors:quiz.expressionInvalide` ; un 401 passe tel quel ; toute autre erreur HTTP (403, 404, 5xx…) devient `errors:quiz.testExpressionEchoue` (la traduction générique de `requete` vise les cours). `testerExpressions` n'envoie pas une expression vide, ni une expression que le front sait déjà invalide ou non supportée par RE2 : l'erreur locale (`expressionInvalide`, `expressionNonSupportee`) est affichée sous l'expression, sans appel. Le bouton « Tester » reste grisé, avec une ligne d'aide, tant qu'il manque un exemple ou une expression testable.

**Ajouts au contrat faits par le front, à valider avec le back :**
- `CoursResume.nbPages` (affiché sur les cartes de E2) ;
- `ElementDeroule.nbQuestions` et `ElementDeroule.dureeSecondes` (cartes de quiz de E3) ;
- `QuestionSaisie.options` : délai de lecture, pénalité, mode de score, catégorie, média, note ;
- `QuizSaisie.optionsPartie` : pseudos générés, réponses seules.

**Encore simulés côté front, sans route appelée :**
- l'utilisateur connecté (`UTILISATEUR_MOCK`, en attendant `GET /api/auth/moi` et le LDAP) ;
- les séances (`POST /api/seances` et la suite).

## 5. Temps réel : adaptateur vers le moteur Razzia

En attendant `POST /api/seances` et `manager:openQuiz`, `features/seance/moteur.ts` fait le lien avec le moteur de partie Razzia, qui existe déjà et fonctionne.

1. `versMoteur(quiz)` convertit le quiz IQ au **format QCM de Razzia**, celui de SCRUM-13 (`type: "multi"`, `answers`, `solutions`, `answerPoints`, `maxPoints`, `penalty`, `options.scoringMode`, `cooldown`, `time`, `category`, `note`, `media`).
2. `ouvrirDansMoteur(quiz)` crée ou met à jour ce quiz côté Razzia. La correspondance entre l'id IQ et l'id Razzia est gardée dans le `localStorage` (`iq-moteur-quiz`). La fonction crée ensuite la partie (`createGame`) et applique les options de partie (`updateGameSettings`).
3. La présentation redirige vers `/party/manager/$gameId` avec le contexte de séance dans l'URL. La page de partie Razzia affiche alors **la salle d'attente IQ** (statut `SHOW_ROOM`), puis ses propres écrans pour la suite.

Limites actuelles :
- **Seuls les QCM sont joués.** Les questions « relier » et « libre » sont ignorées à l'ouverture, avec un message. Un quiz sans QCM ne s'ouvre pas.
- Chaque quiz ouvert a **son propre code** (celui de la partie Razzia). Avec le back, ce sera le code de la séance.
- Les quiz IQ ouverts apparaissent aussi dans l'onglet « Quiz Razzia ».
- Pour tester en étudiant, il faut **une autre session de navigateur** (fenêtre privée, autre navigateur ou téléphone) : le serveur refuse que le gestionnaire rejoigne sa propre partie.

## 6. Écran E4 : règles du quiz

`features/quiz/validation.ts` regroupe les règles du CU 1.3. Les tests sont dans `features/quiz/test/validation.test.ts` et `features/quiz/test/expressions.test.ts`.

| Élément | Règle |
|---|---|
| Quiz | Un titre (80 caractères au plus), au moins une question, placé après une page existante |
| Question | Un énoncé, une durée de **5 à 300 s**, des points maximum ≥ 1 |
| QCM | **2 à 4** propositions (limite du moteur), au moins une bonne réponse qui rapporte au moins 1 point, des points de 0 à `pointsMax`. Cocher ou décocher une bonne réponse répartit les points automatiquement (`repartirPoints`) |
| Points à relier | **2 à 8** paires complètes, sans élément en double. Chaque association juste vaut `pointsMax ÷ nombre de paires` |
| Réponse libre | **0 à 10** expressions régulières valides, chacune avec ses points. Sans expression reconnue, la réponse est corrigée à la main. La réponse est nettoyée avant comparaison (minuscules, sans accents ni espaces superflus). Le serveur compile avec **RE2** : `compatibleRe2` refuse `(?=…)`, `(?!…)`, `(?<=…)`, `(?<!…)`, `\1` à `\9` et `\k<nom>` (erreur bloquante `errors:quiz.expressionNonSupportee`, affichée dès la saisie). Un motif avec des lettres accentuées (`café`) ne reconnaîtra jamais rien : avertissement non bloquant `manager:quiz.motifAvecAccents` |
| Options avancées | Délai de lecture **3 à 15 s** (3 s par défaut), pénalité de 0 à `pointsMax`, mode de score (QCM), catégorie (40 caractères), note (300 caractères), média (`/media/...` ou `https://...`) |

- Les erreurs s'affichent en direct dans l'en-tête (« Toutes les règles sont respectées » ou « N règle(s) à corriger »). Les champs concernés sont surlignés après une première tentative d'enregistrement.
- Changer de type conserve la saisie des autres types. À l'enregistrement, `nettoyerQuestion` n'envoie que la liste du type choisi.
- `completerQuiz` complète un quiz enregistré avec un ancien format (options manquantes).
- Réponse libre, « Tester sur des exemples » : une réponse d'étudiant par ligne, puis le bouton **Tester** envoie un appel par expression non vide, en parallèle. Pour chaque exemple : la forme nettoyée, les numéros des expressions qui le reconnaissent, les points de la meilleure (`combinerResultats`) ou « À corriger ». Une expression refusée (400) est signalée sous sa ligne sans masquer les autres résultats ; une autre erreur s'affiche en message global. Les résultats disparaissent dès qu'un exemple ou une expression change (« relancez le test »).

## 7. Charte (DA) IQ

- **Couleurs** : tokens Tailwind définis dans `src/index.css` : `iq-foret` (vert foncé des en-têtes), `iq-foret-clair`, `iq-olive` (boutons principaux), `iq-mousse`, `iq-sauge`, `iq-citron` (boutons « Présenter »), `iq-creme`, `iq-fond` (fond des pages), `iq-champ`, `iq-bordure`, `iq-texte`, `iq-gris`, `iq-or`, `iq-saumon`, `iq-ciel`.
- **Police** : `font-iq` (Montserrat), chargée par le layout `/manager/cours` et par la salle d'attente.
- **Composants de style** : `features/cours/ui.ts`, avec `bouton.principal`, `bouton.sombre`, `bouton.contour`, `bouton.citron` et `champ`. Ce sont des classes, pas des composants : on les applique à des `<button>` et des `<input>` natifs.
- **Images** : logo IQ et mascotte Plume dans `src/assets/iq/`, découpés dans les maquettes.
- Les écrans Razzia d'origine (configuration, écrans de partie après le lancement) n'ont pas encore la charte IQ.

## 8. Fichiers Razzia modifiés

| Fichier | Modification |
|---|---|
| `pages/(auth)/manager/index.tsx` | Après connexion, redirection vers `/manager/cours` au lieu de `/manager/config` |
| `features/manager/components/configurations/index.tsx` | Bouton « Mes cours » dans l'écran de configuration Razzia |
| `pages/party/manager/$gameId.tsx` | Statut `SHOW_ROOM` → salle d'attente IQ ; contexte de séance lu dans l'URL (`validateSearch`) ; en séance, `game:reset` ramène à la présentation et bandeau de connexion au projecteur (SCRUM-26) |
| `index.css`, `vite-env.d.ts` | Tokens de couleur `iq-*` ; variables `VITE_API_MOCK`, `VITE_PDF_TAILLE_MAX_MO` |
| `features/game/components/GameWrapper.tsx` | Prop `nextLabel` : libellé du bouton « suivant » (SCRUM-31) |
| `pages/party/$gameId.tsx` | Écran de clôture (`game:questionClosed`) avant le résultat (SCRUM-31) ; en séance, l'attente du lancement est l'écran S2 (SCRUM-25) ; reprise après un rechargement, retour sur S2 quand la partie est fermée, « Réponse envoyée » et bandeau de connexion (SCRUM-26) |
| `pages/(auth)/index.tsx` | Accueil étudiant : S0 et S1 IQ au lieu de `Room` (SCRUM-25) |

Les fichiers de la story QCM d'Antoine (`features/quizz/**`, `features/questions/**`, `common/src/validators/quizz.ts`) ne sont pas modifiés.

## 9. Branches et état par story

Les branches front du sprint 1 sont fusionnées dans `dev`. Restent à part : `docs/maquettes-conception` (maquettes et dossier de conception) et `fix/importer-support-pdf` (fiabilisation de l'import).

| Story | Front | Back attendu |
|---|---|---|
| SCRUM-11 Importer un support PDF | ✅ SCRUM-48 | SCRUM-49 |
| SCRUM-12 Insérer un quiz dans le cours | ✅ SCRUM-57 | SCRUM-56 |
| SCRUM-14 Question « points à relier » | ✅ SCRUM-72 | SCRUM-77 |
| SCRUM-15 Question à réponse libre | 🔄 SCRUM-73 (`feat-front/creer-question-reponse-libre`) | SCRUM-78 |
| SCRUM-16 Paramétrer le quiz | ✅ SCRUM-74 | SCRUM-79 |
| SCRUM-17 Modifier, déplacer, supprimer un quiz | ✅ SCRUM-75 | SCRUM-80 |
| SCRUM-22 Présenter le cours | ✅ SCRUM-76 | SCRUM-81 |
| SCRUM-24 Ouvrir un quiz | ✅ SCRUM-65 | SCRUM-64 |
| SCRUM-31 Clôturer une question | ✅ SCRUM-104 (section 12) | ✅ SCRUM-103 |
| SCRUM-25 Rejoindre un quiz | ✅ SCRUM-88 (section 13) | ✅ SCRUM-87 |
| SCRUM-26 Se reconnecter à un quiz | 🔄 SCRUM-96 (section 14) | SCRUM-95 |

Sur Jira, les étiquettes `front-fait`, `front-en-cours` et `attente-back` permettent de filtrer ces stories.

## 10. Lancer et tester

```bash
corepack pnpm install
corepack pnpm dev                      # web sur :3000, API et socket sur :3001 (.env avec MANAGER_PASSWORD)
corepack pnpm exec vitest run packages/web
cd packages/web && npx tsc -p tsconfig.app.json --noEmit
node_modules/.bin/oxlint <fichiers modifiés>
node_modules/.bin/oxfmt  <fichiers modifiés>
```

- **Tests unitaires** : `features/cours/test/validation.test.ts` (import) et `features/quiz/test/validation.test.ts` (règles des 3 types, options, barème, réponse libre).
- **Parcours dans le navigateur** : importer un PDF, insérer un quiz, présenter, ouvrir le quiz, puis rejoindre depuis une autre session avec `http://localhost:3000/?pin=<code>`.
- **Test des traductions** : il exige chaque clé dans les 9 langues.

## 11. Prochaines étapes côté front

- Brancher chaque écran sur le vrai back dès qu'il est livré (`VITE_API_MOCK=false`), puis retirer les ajouts de contrat non retenus.
- Écran E1 de connexion (CU 1.1) : possible en mock dès maintenant, à brancher sur le LDAP plus tard.
- Écrans étudiant S3 et S4 (répondre, résultat) et habillage IQ des écrans de partie (question en cours, résultats, classement E6). S0 à S2 : section 13.
- Écran S1 « Connexion IUT » une fois le LDAP livré (SCRUM-8).
- Mise à jour du PDF (CU 1.4), page de classement (SCRUM-18).
- Harmoniser avec Antoine la saisie QCM de E4 et son éditeur Razzia (SCRUM-13).

## 12. Clôturer une question (SCRUM-31, CU 2.1)

Branche `feat-front/clore-question`, sur le back SCRUM-103 (Camillia) : `manager:closeQuestion {gameId}` clôt la question tout de suite (sans effet si elle est déjà close), tous les clients reçoivent `game:questionClosed {question, raison}` (`TEMPS_ECOULE`, `ENSEIGNANT`, `TOUS_ONT_REPONDU`), les réponses tardives sont refusées (`errors:reponse.tempsEcoule`), le `lancement` passe en `CLOSE`, puis le résultat part.

- **Enseignant (E5)** : dans une séance (`?seance=` dans l'URL de la partie), le bouton « Passer » de la question en cours s'appelle **« Clore la question maintenant »** (`manager:seance.cloreQuestion`, prop `nextLabel` de `GameWrapper`) et envoie `manager:closeQuestion` : un double clic ne saute pas l'écran de résultat. Hors séance, il garde `manager:advance`. Il reste en haut à droite : l'habillage complet de E5 selon la maquette relève de SCRUM-27.
- **Étudiant (S3)** : dans `pages/party/$gameId.tsx`, à `game:questionClosed`, un étudiant encore sur la question (il n'a pas répondu) voit l'écran d'attente Razzia avec « Temps écoulé : la question est close » (`game:questionClose`) ou « L'enseignant a clos la question » (`game:questionCloseEnseignant`). Les propositions disparaissent donc dès la clôture. Cet écran reste au moins 2 s (`DELAI_CLOTURE_MS`) : un statut reçu avant est différé (le dernier gagne) ; une reconnexion annule le délai (l'état du serveur fait foi). Un étudiant qui a déjà répondu passe directement de « Merci, c'est noté » au résultat. Une réponse refusée pour retard reste signalée par un toast.
- **Vérifié** dans Edge (Playwright, enseignant et étudiant dans deux contextes) : le bon écran s'affiche après une clôture par l'enseignant et à la fin du temps, puis le résultat.

## 13. Rejoindre un quiz (SCRUM-25, CU 2.2)

Branche `feat-front/rejoindre-une-seance`, sur le back SCRUM-87 (Camillia) : `GET /api/acces/{code}`, `POST /api/seances/{id}/participants {pseudo}`, puis `player:login {ticket}`. Aucun mock : tout passe par le vrai back. Le code est dans `features/seance/` (`etudiant.ts` pour l'API, la mémoire du navigateur et les règles ; composants `SaisieCode`, `ChoixPseudo`, `RejoindreSeance`, `AttenteSeance`).

- **S0** (`/`) : code à 6 chiffres. Avec `/?pin=` (QR code de E5), le code est vérifié tout de suite et l'étudiant arrive sur S1. Code inconnu : `errors:seance.codeInconnu` ; trop d'essais : `seance.tropDeTentatives`. Un code sans séance est essayé comme **partie Razzia classique** (`POST /api/games/check`), qui garde l'écran de pseudo de Razzia.
- **S1** : pseudo de 1 à 16 caractères, avec compteur. Le front applique la même règle que le serveur (`pseudoSeanceValidator` de `common`) pendant la saisie. Pseudo pris (409) : message et bouton « Prendre « Alice2 » » avec la suggestion du serveur. Séance inconnue ou terminée (404, 410) : retour à S0. Session déjà inscrite (200) : le serveur garde le pseudo d’origine, et un message le dit si l’étudiant en a tapé un autre (game:seance.dejaInscrit).
- **S2** (`/seance/$idSeance`) : la page envoie le ticket (`player:login`) puis affiche « C'est parti, {pseudo} ! » et l'état « Connecté ». Selon la réponse : `player:seanceJoined` (attente), `game:successJoin` (quiz ouvert, passage à `/party/$gameId`) ou `player:successReconnect` (déjà dans le quiz). Le ticket ne sert qu'une fois : après un rechargement, la page en redemande un avec le pseudo gardé (`localStorage` `seance_etudiant`) ; le serveur reconnaît l'inscription (200). Un refus (`game:reset`) renvoie à l'accueil.
- **Dans le quiz** : tant que le quiz n'est pas lancé (`WAIT` « En attente des joueurs »), `pages/party/$gameId.tsx` affiche le même écran S2. `game:reset` efface la séance gardée.
- **Hors périmètre** : connexion IUT (S1, LDAP SCRUM-8 ; l'étudiant reste un compte provisoire), scanner de QR code dans l'app (l'appareil photo ouvre déjà `/?pin=`), « Disponible dans cette séance » en direct et « Proposez-moi un pseudo » (pas de route), compteur de participants et score sur S2 (pas envoyés à l'étudiant).
- **Vérifié** dans Edge (Playwright, enseignant et deux étudiants dans trois contextes) : code inconnu, pseudo interdit, S2 avant l'ouverture du quiz et après un rechargement, QR code, pseudo pris avec suggestion, inscription d'office des deux étudiants à l'ouverture du quiz (E5), S2 dans le quiz, puis réception de la question.

## 14. Se reconnecter à un quiz (SCRUM-26, variante du CU 2.2)

Branche `feat-front/se-reconnecter-quiz` (DevFront SCRUM-96), partie de `dev`. Aucune nouvelle route : le front s'appuie sur `player:reconnect`, `manager:reconnect`, `player:seanceJoined`, `game:reset` et `game:cooldown` tels quels, et se prépare aux évolutions du back SCRUM-95 sans en dépendre. Le code est dans `features/seance/` : `reprise.ts` (logique pure, testée dans `test/reprise.test.ts`), `hooks/useEtatConnexion.ts`, `components/BandeauConnexion.tsx` et `components/ReponseEnvoyee.tsx`.

- **État de connexion** (`useEtatConnexion`) : `connecte`, `reconnexion` ou `horsLigne`. Il combine la socket, les événements `online` / `offline` du navigateur (vus tout de suite, alors que socket.io peut mettre jusqu'à ~45 s à voir une coupure) et la durée de la coupure. Une coupure de moins de 1,5 s (`DELAI_ALERTE_MS`) n'est pas signalée.
- **Indicateur** : `BandeauConnexion`, fixé en haut (`role="status"`, `iq-or` pour « Reconnexion en cours… », `iq-saumon` pour « Hors ligne »), ne décale pas la mise en page. Côté étudiant, il est affiché sur l'annonce, S3, « Réponse envoyée », S4 (écran Razzia) et l'écran de reprise ; au projecteur (prop `projecteur`), sur E5, l'annonce, la question, le résultat et la présentation. La pastille de S2 a trois états (`AttenteSeance`, prop `etat`). Il n'y a pas de maquette d'indicateur : on reprend la pastille de S2.
- **Rechargement de l'étudiant** : `pages/party/$gameId.tsx` envoie `player:reconnect`. En attendant la réponse, l'écran « Reprise de la séance… » remplace l'écran vide. Chaque `player:successReconnect` remonte les écrans de question (compteur `reprise` dans leur `key`) : le minuteur repart du temps restant envoyé par le serveur. Si le serveur reprend l'étudiant sur une autre partie, l'URL suit.
- **Entre deux quiz** : un `game:reset` « partie fermée » (`errors:game.notFound`, `expired`, `managerDisconnected`) avec une séance gardée ne l'efface plus. L'étudiant revient sur S2 (`/seance/$idSeance`, toast « Retour dans la séance »), qui redemande un ticket et rejoint le quiz ouvert. Même chose à `player:seanceJoined` reçu sur `/party/$gameId`, mais seulement si l'étudiant n'a pas d'état dans la partie, si le message répond à sa reprise (`player:reconnect` ou `player:login` en attente, cas d'une socket coupée sans rechargement) ou si la partie a été annoncée fermée (`retourSurSeance`). Le retour sur S2 ne part qu'une fois (un seul toast, une seule navigation). Les autres refus (`seance.terminee`, `ticketDejaUtilise`, `auth.unauthorized`…) renvoient toujours à l'accueil. **Garde-fou** : on ne quitte jamais `/party/X` vers S2 tant que la partie X existe, car quitter la route envoie `player:leave`, qui retire l'étudiant de la séance.
- **S2** : toute `ApiError` 4xx (séance refusée, inconnue ou terminée, session invalide, pseudo pris, requête invalide) fait quitter la séance avec son message, sauf 408 et 429. Une erreur 408, 429, 5xx ou réseau se réessaie à la reconnexion suivante, ou après un délai croissant (3 s, 6 s, puis 12 s au plus, `delaiEssai`), remis à 3 s dès qu'un ticket est obtenu.
- **Déjà répondu** : le serveur fait foi. En séance, `WAIT game:waitingForAnswers` (après « Valider » comme à la reprise) affiche l'écran IQ « Réponse envoyée ! ». Sur S3, un refus définitif (`dejaEnregistree`, `tempsEcoule`) laisse un message sous les boutons bloqués. `RepondreQuestion` accepte `reponseEnvoyee?: number[]`, rempli si le back ajoute `reponseEnvoyee: { answerKeys }` à `player:successReconnect`.
- **S3 pendant une coupure** : propositions et « Valider » désactivés dès que la socket est coupée (sinon socket.io enverrait la réponse sur la nouvelle connexion avant la reprise, et elle serait refusée en `nonInscrit`) ; le bouton affiche « Reconnexion en cours… ». Le minuteur décompte localement entre deux `game:cooldown` (`secondesAffichees`) ; la valeur du serveur l'emporte dès qu'elle arrive.
- **Enseignant** : le rechargement marchait déjà (`manager:reconnect`, contexte de séance dans l'URL). En séance, un `game:reset` ramène à la présentation (même séance, même étape) avec un toast, au lieu de `/manager/config`  ; pour `errors:seance.terminee` (séance terminée depuis un autre onglet), retour à la fiche du cours (`/manager/cours/$coursId`, ou `/manager/cours` sans cours), comme le bouton « Terminer la séance » : la présentation sans `seance` en recréerait une à l'insu de l'enseignant. Sur la présentation, le bandeau n'est affiché qu'en séance (`?seance=`).
- **Séance gardée périmée (cas rare)** : si `seance_etudiant` reste dans le navigateur alors que l'étudiant joue une partie Razzia classique (S0 l'efface déjà quand un code n'est pas une séance), un `errors:game.notFound` de cette partie renvoie sur S2 au lieu de l'accueil, et l'écran « Reprise de la séance… » remplace l'écran vide pendant la reprise. S2 redemande alors un ticket : la séance inconnue ou terminée répond 404 ou 410, la séance gardée est effacée et l'étudiant revient à l'accueil avec le message.
- **Accessibilité** : la zone `role="status"` du bandeau reste montée (`aria-live="polite"`), vide quand tout est connecté ; « Réponse envoyée ! » est annoncé (`role="status"`).
- **Limite assumée (D4-A)** : chaque `player:successReconnect` remonte S3 (clé `reprise`) ; une sélection non validée est perdue et la barre de progression repart pleine (le serveur n'envoie que le temps restant).
- **Besoins du back (SCRUM-95)** : reprise par l'identité LDAP plutôt que par le `clientId` ; `player:reconnect` sur une partie fermée d'une séance ouverte → `player:successReconnect` sur la partie en cours ou `player:seanceJoined` ; `reponseEnvoyee` dans `player:successReconnect` ; en séance, ne pas fermer la salle au bout de `MANAGER_GRACE_SECONDS` ; `manager:reconnect` par l'identité.
- **Hors périmètre** : `game:quizEnded` (SCRUM-37), carte « Revenir dans la séance » sur S0, redémarrage du serveur, changement d'appareil ou `localStorage` vidé (nouvel étudiant tant que le LDAP n'est pas là). S4 reste l'écran Razzia.
