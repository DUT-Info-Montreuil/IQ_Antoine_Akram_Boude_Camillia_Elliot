import { z } from "zod"

/**
 * Interrupteur temporaire demandé par le client.
 * Mettre à true pour réactiver le filtre.
 */
export const FILTRE_MOTS_INTERDITS_ACTIF = false

export const PSEUDO_SEANCE = { MIN: 1, MAX: 16 } as const

const PSEUDO_TAILLE_BASE = 32

const segmenteur = new Intl.Segmenter("fr", {
  granularity: "grapheme",
})

export const caracteres = (texte: string) =>
    Array.from(segmenteur.segment(texte), ({ segment }) => segment)

const MOTS_INTERDITS = new Set([
  "batard",
  "bite",
  "chiasse",
  "con",
  "conasse",
  "connard",
  "connasse",
  "couille",
  "couilles",
  "cul",
  "encule",
  "enculer",
  "fdp",
  "fuck",
  "merde",
  "nazi",
  "negre",
  "nique",
  "ntm",
  "pd",
  "putain",
  "pute",
  "salope",
  "shit",
  "tapette",
])

const CARACTERES_DE_CONTROLE =
    // oxlint-disable-next-line no-control-regex
    /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/u

const sansAccents = (texte: string) =>
    texte.normalize("NFD").replace(/\p{Diacritic}/gu, "")

export const normaliserPseudo = (pseudo: string) =>
    pseudo.normalize("NFC").trim().replace(/\s+/gu, " ")

export const clePseudo = (pseudo: string) =>
    sansAccents(normaliserPseudo(pseudo)).toLocaleLowerCase("fr")

/**
 * Fonction conservée pour pouvoir réactiver le filtre ultérieurement.
 */
export const contientMotInterdit = (pseudo: string) => {
  const mots = clePseudo(pseudo)
      .replace(/0/gu, "o")
      .replace(/1/gu, "i")
      .replace(/3/gu, "e")
      .replace(/4/gu, "a")
      .replace(/5/gu, "s")
      .split(/[^\p{L}]+/u)

  return [...mots, mots.join("")].some((mot) =>
      MOTS_INTERDITS.has(mot),
  )
}

export const pseudoSeanceValidator = z
    .string({ error: "errors:participation.pseudoVide" })
    .transform(normaliserPseudo)
    .pipe(
        z
            .string()
            .refine(
                (pseudo) => caracteres(pseudo).length >= PSEUDO_SEANCE.MIN,
                "errors:participation.pseudoVide",
            )
            .refine(
                (pseudo) =>
                    caracteres(pseudo).length <= PSEUDO_SEANCE.MAX &&
                    pseudo.length <= PSEUDO_TAILLE_BASE,
                "errors:participation.pseudoTropLong",
            )
            .refine(
                (pseudo) => !CARACTERES_DE_CONTROLE.test(pseudo),
                "errors:participation.pseudoInvalide",
            )
            .refine(
                (pseudo) =>
                    !FILTRE_MOTS_INTERDITS_ACTIF ||
                    !contientMotInterdit(pseudo),
                "errors:participation.pseudoRefuse",
            ),
    )