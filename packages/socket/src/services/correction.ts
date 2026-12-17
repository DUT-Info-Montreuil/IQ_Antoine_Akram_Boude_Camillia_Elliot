import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { getDb } from "@razzia/socket/db"
import {
    correction,
    cours,
    lancement,
    participation,
    question,
    quiz,
    reponse,
    seance,
    versionPdf,
} from "@razzia/socket/db/schema"
import {
    forbidden,
    invalidInput,
    notFound,
} from "@razzia/socket/services/errors"
import { pointsClassement } from "@razzia/socket/services/score"

const lireLancement = async (idLancement: number) => {
    const [ligne] = await getDb()
        .select({
            idLancement: lancement.idLancement,
            idSeance: lancement.idSeance,
            idQuiz: question.idQuiz,
            typeQuestion: question.type,
            pointsMax: question.pointsMax,
            dureeMs: sql<number>`${question.dureeSecondes} * 1000`,
            pseudosGeneres: quiz.optionsPartie,
            idAnimateur: seance.idAnimateur,
            idProprietaire: cours.idProprietaire,
        })
        .from(lancement)
        .innerJoin(seance, eq(seance.idSeance, lancement.idSeance))
        .innerJoin(question, eq(question.idQuestion, lancement.idQuestion))
        .innerJoin(quiz, eq(quiz.idQuiz, question.idQuiz))
        .innerJoin(versionPdf, eq(versionPdf.idVersion, seance.idVersion))
        .innerJoin(cours, eq(cours.idCours, versionPdf.idCours))
        .where(eq(lancement.idLancement, idLancement))

    if (!ligne) {
        throw notFound("errors:seance.lancementIntrouvable")
    }

    return ligne
}

const verifierCorrecteur = (
    contexte: Awaited<ReturnType<typeof lireLancement>>,
    idUtilisateur: number,
) => {
    if (
        contexte.idAnimateur !== idUtilisateur &&
        contexte.idProprietaire !== idUtilisateur
    ) {
        throw forbidden("errors:seance.nonAutorise")
    }
}

const texteReponse = (contenu: unknown): string => {
    if (typeof contenu === "string") {
        return contenu.trim()
    }

    if (
        contenu &&
        typeof contenu === "object" &&
        "texte" in contenu &&
        typeof contenu.texte === "string"
    ) {
        return contenu.texte.trim()
    }

    return typeof contenu === "object"
        ? JSON.stringify(contenu)
        : String(contenu)
}

/**
 * CU 2.4 : liste les réponses libres en attente de correction.
 * Les réponses identiques sont regroupées.
 */
export const listerReponsesACorriger = async (
    idLancement: number,
    idUtilisateur: number,
) => {
    const contexte = await lireLancement(idLancement)

    verifierCorrecteur(contexte, idUtilisateur)

    if (contexte.typeQuestion !== "LIBRE") {
        throw invalidInput("errors:correction.reponseNonLibre")
    }

    const lignes = await getDb()
        .select({
            idReponse: reponse.idReponse,
            contenu: reponse.contenu,
            pseudo: participation.pseudo,
            anonymise: participation.anonymise,
        })
        .from(reponse)
        .innerJoin(
            participation,
            eq(participation.idParticipation, reponse.idParticipation),
        )
        .where(
            and(
                eq(reponse.idLancement, idLancement),
                eq(reponse.modeCorrection, "A_CORRIGER"),
            ),
        )
        .orderBy(asc(reponse.dateReponse))

    const masquerPseudos = contexte.pseudosGeneres.pseudosGeneres

    const groupes = new Map<
        string,
        {
            texte: string
            idsReponses: number[]
            participants: Array<{
                idReponse: number
                pseudo: string | null
            }>
            pointsMax: number
        }
    >()

    for (const ligne of lignes) {
        const texte = texteReponse(ligne.contenu)

        const cle = texte
            .normalize("NFKC")
            .trim()
            .toLocaleLowerCase("fr")

        const groupe = groupes.get(cle) ?? {
            texte,
            idsReponses: [],
            participants: [],
            pointsMax: contexte.pointsMax,
        }

        groupe.idsReponses.push(ligne.idReponse)

        groupe.participants.push({
            idReponse: ligne.idReponse,
            pseudo:
                masquerPseudos || ligne.anonymise
                    ? null
                    : ligne.pseudo,
        })

        groupes.set(cle, groupe)
    }

    return {
        idLancement,
        pointsMax: contexte.pointsMax,
        reponses: [...groupes.values()],
        totalReponses: lignes.length,
    }
}

/**
 * CU 2.4 : attribue les points à une réponse ou à un groupe
 * de réponses identiques.
 */
export const corrigerReponsesLibres = async (
    idLancement: number,
    idsReponses: number[],
    points: number,
    idUtilisateur: number,
) => {
    const contexte = await lireLancement(idLancement)

    verifierCorrecteur(contexte, idUtilisateur)

    // Seules les questions LIBRE sont corrigeables manuellement.
    if (contexte.typeQuestion !== "LIBRE") {
        throw invalidInput("errors:correction.reponseNonLibre")
    }

    // Refus strict des valeurs hors limites.
    if (
        !Number.isInteger(points) ||
        points < 0 ||
        points > contexte.pointsMax
    ) {
        throw invalidInput("errors:correction.pointsHorsBornes")
    }

    if (
        idsReponses.length === 0 ||
        idsReponses.some(
            (id) => !Number.isSafeInteger(id) || id <= 0,
        ) ||
        new Set(idsReponses).size !== idsReponses.length
    ) {
        throw invalidInput("errors:correction.reponsesInvalides")
    }

    const db = getDb()

    const lignes = await db
        .select({
            idReponse: reponse.idReponse,
            pointsReponse: reponse.pointsReponse,
            tempsRestantMs: reponse.tempsRestantMs,
            modeCorrection: reponse.modeCorrection,
        })
        .from(reponse)
        .where(
            and(
                eq(reponse.idLancement, idLancement),
                inArray(reponse.idReponse, idsReponses),
            ),
        )

    // Toutes les réponses doivent appartenir au lancement
    // et être encore en attente.
    if (
        lignes.length !== idsReponses.length ||
        lignes.some(
            (ligne) => ligne.modeCorrection !== "A_CORRIGER",
        )
    ) {
        throw invalidInput("errors:correction.reponseDejaCorrigee")
    }

    const maintenant = new Date()

    const tauxReussite =
        contexte.pointsMax > 0
            ? points / contexte.pointsMax
            : 0

    const corrections = lignes.map((ligne) => ({
        idReponse: ligne.idReponse,
        pointsClassement: pointsClassement(
            points,
            ligne.tempsRestantMs,
            Number(contexte.dureeMs),
        ),
    }))

    // Historique et mise à jour des réponses dans une transaction.
    await db.transaction(async (tx) => {
        for (const ligne of lignes) {
            await tx.insert(correction).values({
                idReponse: ligne.idReponse,
                idCorrecteur: idUtilisateur,
                anciensPoints: ligne.pointsReponse,
                nouveauxPoints: points,
                dateCorrection: maintenant,
            })
        }

        for (const ligne of corrections) {
            await tx
                .update(reponse)
                .set({
                    pointsReponse: points,
                    tauxReussite,
                    pointsClassement: ligne.pointsClassement,
                    modeCorrection: "MANUELLE",
                    dateCorrection: maintenant,
                })
                .where(
                    and(
                        eq(reponse.idReponse, ligne.idReponse),
                        eq(reponse.modeCorrection, "A_CORRIGER"),
                    ),
                )
        }
    })

    // Recalcul des scores de tous les participants au quiz concerné.
    const scores = await db
        .select({
            idParticipation: reponse.idParticipation,
            pseudo: participation.pseudo,
            anonymise: participation.anonymise,
            points: reponse.pointsClassement,
            tempsRestantMs: reponse.tempsRestantMs,
        })
        .from(reponse)
        .innerJoin(
            participation,
            eq(participation.idParticipation, reponse.idParticipation),
        )
        .innerJoin(
            lancement,
            eq(lancement.idLancement, reponse.idLancement),
        )
        .innerJoin(
            question,
            eq(question.idQuestion, lancement.idQuestion),
        )
        .where(
            and(
                eq(lancement.idSeance, contexte.idSeance),
                eq(question.idQuiz, contexte.idQuiz),
            ),
        )

    const classement = new Map<
        number,
        {
            idParticipation: number
            pseudo: string
            anonymise: boolean
            points: number
            temps: number
        }
    >()

    for (const score of scores) {
        const courant = classement.get(score.idParticipation) ?? {
            idParticipation: score.idParticipation,
            pseudo: score.pseudo,
            anonymise: score.anonymise,
            points: 0,
            temps: 0,
        }

        courant.points += score.points ?? 0
        courant.temps += score.tempsRestantMs

        classement.set(score.idParticipation, courant)
    }

    const rangs = [...classement.values()]
        .sort(
            (a, b) =>
                b.points - a.points ||
                b.temps - a.temps,
        )
        .map((ligne, index) => ({
            rang: index + 1,
            idParticipation: ligne.idParticipation,
            pseudo:
                ligne.anonymise ||
                contexte.pseudosGeneres.pseudosGeneres
                    ? null
                    : ligne.pseudo,
            points: ligne.points,
        }))

    return {
        idLancement,
        idsReponses,
        pointsAttribues: points,
        nbReponsesCorrigees: lignes.length,
        classement: rangs,
    }
}