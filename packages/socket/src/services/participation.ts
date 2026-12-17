import { and, eq } from "drizzle-orm"
import type { SeanceTicketClaims } from "@razzia/common/types/auth"
import type { Socket } from "@razzia/common/types/game/socket"
import { EVENTS, SESSION_ROLES } from "@razzia/common/constants"
import {
  caracteres,
  clePseudo,
  contientMotInterdit,
  PSEUDO_SEANCE,
} from "@razzia/common/validators/pseudo"
import { getDb } from "@razzia/socket/db"
import {
  cours,
  participation,
  seance,
  utilisateur,
  versionPdf,
} from "@razzia/socket/db/schema"
import { mintSeanceTicket } from "@razzia/socket/services/auth"
import {
  conflict,
  forbidden,
  gone,
  notFound,
} from "@razzia/socket/services/errors"
import Registry from "@razzia/socket/services/registry"
import {
  salleSeance,
  seanceDeLaPartie,
  type SeanceEnCours,
  seanceOuverte,
  sousVerrou,
} from "@razzia/socket/services/seance"
import { createNickname } from "@razzia/socket/utils/nickname"

/**
 * SeanceService pour le CU 2.2 « Rejoindre un quiz » (dossier de conception,
 * fiche 5.7 et Tableau 30) : accès par le code, inscription sous un pseudo
 * unique dans la séance, ticket de connexion, puis rattachement du socket.
 */

const VIOLATION_UNICITE = "23505"

const contrainteViolee = (error: unknown) => {
  const { cause } = error as {
    cause?: { code?: string; constraint?: string }
  }

  return cause?.code === VIOLATION_UNICITE ? cause.constraint : undefined
}

/**
 * Identité de l'étudiant, un compte par session Razzia.
 * shortcut: sans LDAP (CU 1.1, SCRUM-8), l'étudiant est le compte provisoire
 * « razzia:<clientId> ». Le LDAP remplacera cette seule fonction : la
 * participation sera alors retrouvée depuis n'importe quel appareil.
 */
export const identiteEtudiant = async (clientId: string, pseudo: string) => {
  const login = `razzia:${clientId}`
  const [ligne] = await getDb()
    .insert(utilisateur)
    .values({ login, nom: pseudo, prenom: "Étudiant", role: "ETUDIANT" })
    // Compte existant : rien à changer, on veut seulement son identifiant.
    .onConflictDoUpdate({ target: utilisateur.login, set: { login } })
    .returning({ idUtilisateur: utilisateur.idUtilisateur })

  return ligne.idUtilisateur
}

/**
 * SCRUM-26 :
 * retrouve la participation de l'étudiant connecté dans une séance.
 * Le clientId du token permet de retrouver son compte provisoire
 * razzia:<clientId>, puis son pseudo d'origine.
 */
export const obtenirMaParticipation = async (
    idSeance: number,
    session: { clientId: string; role: string },
) => {
  // Un enseignant ne peut pas rejoindre sa propre séance comme étudiant.
  if (session.role !== SESSION_ROLES.PLAYER) {
    throw forbidden("errors:game.managerCannotJoin")
  }

  const [etudiant] = await getDb()
      .select({
        idUtilisateur: utilisateur.idUtilisateur,
      })
      .from(utilisateur)
      .where(eq(utilisateur.login, `razzia:${session.clientId}`))

  if (!etudiant) {
    throw notFound("errors:seance.introuvable")
  }

  const [inscription] = await getDb()
      .select({
        pseudo: participation.pseudo,
      })
      .from(participation)
      .where(
          and(
              eq(participation.idSeance, idSeance),
              eq(participation.idEtudiant, etudiant.idUtilisateur),
          ),
      )

  if (!inscription) {
    throw notFound("errors:seance.introuvable")
  }

  return {
    pseudo: inscription.pseudo,
  }
}

/** Titre du cours présenté dans la séance. */
const titreDuCours = async (idSeance: number) => {
  const [ligne] = await getDb()
    .select({ titre: cours.titre })
    .from(seance)
    .innerJoin(versionPdf, eq(versionPdf.idVersion, seance.idVersion))
    .innerJoin(cours, eq(cours.idCours, versionPdf.idCours))
    .where(eq(seance.idSeance, idSeance))

  return ligne.titre
}

/**
 * GET /api/acces/{code} (étape 2) : la séance ouverte qui porte ce code.
 * 404 (2a) si le code est inconnu, si la séance est terminée, ou si elle a été
 * perdue au redémarrage du serveur (on ne peut plus la rejoindre). La réponse
 * ne dit pas lequel : un code deviné ne donne aucune information.
 */
export const consulterAcces = async (code: string) => {
  const lignes = await getDb()
    .select({ idSeance: seance.idSeance, titreCours: cours.titre })
    .from(seance)
    .innerJoin(versionPdf, eq(versionPdf.idVersion, seance.idVersion))
    .innerJoin(cours, eq(cours.idCours, versionPdf.idCours))
    .where(and(eq(seance.codeAcces, code), eq(seance.statut, "OUVERTE")))
  const ligne = lignes.at(0)

  if (!ligne || !seanceOuverte(ligne.idSeance)) {
    throw notFound("errors:seance.codeInconnu")
  }

  return ligne
}

/** Séance qu'on peut rejoindre : 410 si terminée (5c), 404 sinon. */
const seanceJoignable = async (idSeance: number) => {
  const enCours = seanceOuverte(idSeance)

  if (enCours) {
    return enCours
  }

  const lignes = await getDb()
    .select({ statut: seance.statut })
    .from(seance)
    .where(eq(seance.idSeance, idSeance))

  if (lignes.at(0)?.statut === "TERMINEE") {
    throw gone("errors:seance.terminee")
  }

  throw notFound("errors:seance.introuvable")
}

const SUFFIXE_MAX = 999

/** Pseudo libre proche de celui demandé : « Alice » → « Alice2 », tronqué à 16 caractères. */
export const suggererPseudo = (pseudo: string, pris: Set<string>) => {
  for (let numero = 2; numero <= SUFFIXE_MAX; numero += 1) {
    const suffixe = String(numero)
    const base = caracteres(pseudo)
      .slice(0, PSEUDO_SEANCE.MAX - suffixe.length)
      .join("")
      .trimEnd()
    const candidat = `${base}${suffixe}`

    if (!pris.has(clePseudo(candidat)) && !contientMotInterdit(candidat)) {
      return candidat
    }
  }

  return null
}

const ESSAIS_PSEUDO_GENERE = 50

/** Pseudo généré (option « pseudos générés » du quiz), dans les limites IQ. */
const pseudoGenere = (pris: Set<string>) => {
  for (let essai = 0; essai < ESSAIS_PSEUDO_GENERE; essai += 1) {
    const candidat = createNickname([])

    if (
      caracteres(candidat).length <= PSEUDO_SEANCE.MAX &&
      !pris.has(clePseudo(candidat))
    ) {
      return candidat
    }
  }

  return suggererPseudo("Etudiant", pris) ?? "Etudiant"
}

const pseudoPris = (pseudo: string, pris: Set<string>) =>
  conflict("errors:participation.pseudoPris", {
    suggestion: suggererPseudo(pseudo, pris),
  })

interface Participation {
  idParticipation: number
  idSeance: number
  pseudo: string
  dateArrivee: Date
}

const COLONNES = {
  idParticipation: participation.idParticipation,
  idSeance: participation.idSeance,
  pseudo: participation.pseudo,
  dateArrivee: participation.dateArrivee,
}

const participationDe = async (idSeance: number, idEtudiant: number) => {
  const lignes = await getDb()
    .select(COLONNES)
    .from(participation)
    .where(
      and(
        eq(participation.idSeance, idSeance),
        eq(participation.idEtudiant, idEtudiant),
      ),
    )

  return lignes.at(0)
}

const pseudosPris = async (idSeance: number) =>
  new Set(
    (
      await getDb()
        .select({ pseudo: participation.pseudo })
        .from(participation)
        .where(eq(participation.idSeance, idSeance))
    ).map((ligne) => clePseudo(ligne.pseudo)),
  )

/**
 * Étape 5, sous le verrou de la séance : retrouve la participation de
 * l'étudiant (200, son pseudo d'origine est gardé), ou l'enregistre si le
 * pseudo est libre (201).
 */
const enregistrerParticipation = async (
  enCours: SeanceEnCours,
  clientId: string,
  pseudoDemande: string | undefined,
): Promise<{ ligne: Participation; dejaInscrit: boolean }> => {
  const { idSeance } = enCours
  const pris = await pseudosPris(idSeance)
  const pseudo = pseudoDemande ?? pseudoGenere(pris)
  const idEtudiant = await identiteEtudiant(clientId, pseudo)
  const existante = await participationDe(idSeance, idEtudiant)

  if (existante) {
    return { ligne: existante, dejaInscrit: true }
  }

  // 5a : comparaison sans casse ni accents (« Élise » = « elise »).
  if (pris.has(clePseudo(pseudo))) {
    throw pseudoPris(pseudo, pris)
  }

  try {
    const [ligne] = await getDb()
      .insert(participation)
      .values({ idSeance, idEtudiant, pseudo })
      .returning(COLONNES)

    return { ligne, dejaInscrit: false }
  } catch (error) {
    // Course avec l'enregistrement d'une première réponse (hors verrou).
    const contrainte = contrainteViolee(error)

    if (contrainte === "participation_seance_etudiant_uq") {
      const ligne = await participationDe(idSeance, idEtudiant)

      if (ligne) {
        return { ligne, dejaInscrit: true }
      }
    }

    if (contrainte === "participation_seance_pseudo_uq") {
      throw pseudoPris(pseudo, await pseudosPris(idSeance))
    }

    throw error
  }
}

/** Tickets déjà présentés à player:login (jti → expiration en ms). */
const ticketsUtilises = new Map<string, number>()

const marquerUtilise = (jti: string, expirationS: number) => {
  const maintenant = Date.now()

  for (const [autre, expiration] of ticketsUtilises) {
    if (expiration < maintenant) {
      ticketsUtilises.delete(autre)
    }
  }

  if (ticketsUtilises.has(jti)) {
    return false
  }

  ticketsUtilises.set(jti, expirationS * 1000)

  return true
}

/**
 * POST /api/seances/{id}/participants (étapes 4 et 5) : inscrit l'étudiant de
 * la session à la séance et renvoie un ticket de connexion de 5 minutes.
 * Erreurs : 403 enseignant, 404 séance inconnue, 409 pseudo pris (avec une
 * suggestion), 410 séance terminée. `pseudo` absent : pseudo généré.
 */
export const inscrire = async (
  idSeance: number,
  session: { clientId: string; role: string },
  pseudo?: string,
) => {
  // Un enseignant ne rejoint pas une séance comme étudiant (ni la sienne).
  if (session.role !== SESSION_ROLES.PLAYER) {
    throw forbidden("errors:game.managerCannotJoin")
  }

  const enCours = await seanceJoignable(idSeance)

  if (enCours.clientAnimateur === session.clientId) {
    throw forbidden("errors:game.managerCannotJoin")
  }

  const { ligne, dejaInscrit } = await sousVerrou(enCours, () =>
    enregistrerParticipation(enCours, session.clientId, pseudo),
  )

  // 5c : séance terminée pendant l'inscription.
  if (seanceOuverte(idSeance) !== enCours) {
    throw gone("errors:seance.terminee")
  }

  const { ticket } = await mintSeanceTicket({
    sub: session.clientId,
    idSeance,
    idParticipation: ligne.idParticipation,
    pseudo: ligne.pseudo,
  })

  return {
    participation: {
      idParticipation: ligne.idParticipation,
      idSeance,
      pseudo: ligne.pseudo,
      dateArrivee: ligne.dateArrivee.toISOString(),
    },
    ticket,
    dejaInscrit,
  }
}

/**
 * GET /api/seances/{id}/participants/moi (SCRUM-26, reconnexion) : pseudo
 * sous lequel la session est déjà inscrite à la séance, pour la rejoindre sans
 * repasser par le choix du pseudo (S1). 404 si elle n'y est pas inscrite (ou
 * si c'est l'enseignant), 404 ou 410 si la séance n'est plus ouverte.
 */
export const participationCourante = async (
  idSeance: number,
  session: { clientId: string; role: string },
) => {
  await seanceJoignable(idSeance)

  const lignes =
    session.role === SESSION_ROLES.PLAYER
      ? await getDb()
          .select({ pseudo: participation.pseudo })
          .from(participation)
          .innerJoin(
            utilisateur,
            eq(utilisateur.idUtilisateur, participation.idEtudiant),
          )
          .where(
            and(
              eq(participation.idSeance, idSeance),
              eq(utilisateur.login, `razzia:${session.clientId}`),
            ),
          )
      : []
  const ligne = lignes.at(0)

  if (!ligne) {
    throw notFound("errors:reponse.nonInscrit")
  }

  return { pseudo: ligne.pseudo }
}

const refuser = (socket: Socket, cle: string) => {
  socket.emit(EVENTS.GAME.RESET, cle)
}

/**
 * Connexion par player:login avec un ticket de séance (étape 6) : rattache le socket à la
 * participation, puis au quiz ouvert s'il y en a un (game:successJoin, et
 * manager:newPlayer pour l'enseignant). Sans quiz ouvert, ou si le quiz est
 * verrouillé, l'étudiant attend le prochain (player:seanceJoined).
 * Chaque refus renvoie l'étudiant à l'accueil (game:reset), comme Razzia.
 */
export const connecterParticipant = async (
  socket: Socket,
  claims: SeanceTicketClaims,
) => {
  const { clientId, role } = socket.data

  if (claims.sub !== clientId) {
    refuser(socket, "errors:auth.unauthorized")

    return
  }

  if (role !== SESSION_ROLES.PLAYER) {
    refuser(socket, "errors:game.managerCannotJoin")

    return
  }

  // Usage unique : un ticket rejoué (autre onglet, copie) est refusé.
  if (!marquerUtilise(claims.jti, claims.exp)) {
    refuser(socket, "errors:seance.ticketDejaUtilise")

    return
  }

  const enCours = seanceOuverte(claims.idSeance)

  if (!enCours) {
    refuser(socket, "errors:seance.terminee")

    return
  }

  const titreCours = await titreDuCours(claims.idSeance)

  // La séance a pu se terminer pendant la lecture du titre.
  if (seanceOuverte(claims.idSeance) !== enCours) {
    refuser(socket, "errors:seance.terminee")

    return
  }

  void socket.join(salleSeance(enCours.idSeance))
  enCours.partis.delete(clientId)
  enCours.participants.set(clientId, claims.pseudo)
  enCours.participations.set(clientId, claims.idParticipation)

  const partie = enCours.gameId
    ? Registry.getInstance().getGameById(enCours.gameId)
    : undefined

  // Déjà dans le quiz (autre onglet, rechargement) : reprise de son état.
  if (partie?.players.some((joueur) => joueur.clientId === clientId)) {
    partie.reconnect(socket)

    return
  }

  if (partie && !partie.inscrireParticipant(socket, claims.pseudo)) {
    return
  }

  socket.emit(EVENTS.PLAYER.SEANCE_JOINED, {
    idSeance: enCours.idSeance,
    pseudo: claims.pseudo,
    titreCours,
  })
}

/**
 * L'étudiant quitte le quiz ou en est exclu par l'enseignant : il n'est plus
 * inscrit d'office aux quiz suivants. Sa participation reste en base et il
 * peut revenir avec le code (il retrouve alors son pseudo).
 */
export const retirerDeLaSeance = (gameId: string, clientId: string) => {
  const enCours = seanceDeLaPartie(gameId)

  enCours?.participants.delete(clientId)
  enCours?.partis.add(clientId)
}

/** Pour les tests : oublie les tickets déjà utilisés. */
export const viderTicketsUtilises = () => {
  ticketsUtilises.clear()
}
