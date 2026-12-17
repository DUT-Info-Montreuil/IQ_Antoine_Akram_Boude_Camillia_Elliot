import { z } from "zod"

/**
 * Pseudo d'un étudiant dans une séance (CU 2.2, RG-11) : 1 à 16 caractères,
 * unique dans la séance, refusé s'il contient un mot interdit (si le filtre
 * est actif).
 */
export const PSEUDO_SEANCE = { MIN: 1, MAX: 16 } as const

/** Taille de la colonne participation.pseudo (varchar 32). */
const PSEUDO_TAILLE_BASE = 32

const segmenteur = new Intl.Segmenter("fr", { granularity: "grapheme" })

/**
 * Caractères tels qu'on les voit : un emoji composé (👨‍👩‍👧) ou une lettre
 * accentuée décomposée comptent pour un.
 */
export const caracteres = (texte: string) =>
  Array.from(segmenteur.segment(texte), ({ segment }) => segment)

/**
 * Filtre des mots interdits (cas d'erreur 5b du CU 2.2) désactivé en attendant
 * la décision du client (SCRUM-164) : la liste et le contrôle restent en place,
 * il suffit de repasser à true pour le réactiver, côté serveur comme client.
 */
// Typé boolean (et non false) : le contrôle reste valide quelle que soit sa valeur.
export const FILTRE_MOTS_INTERDITS_ACTIF = false as boolean

/**
 * Mots refusés dans un pseudo (cas d'erreur 5b du CU 2.2). Liste courte,
 * comparée mot à mot après normalisation : « Conrad » ou « Baconnet » passent.
 */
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

// Contrôle, invisibles et inversion de sens. Le liant U+200D reste permis : il
// assemble les emojis composés.
const CARACTERES_DE_CONTROLE =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/u

const sansAccents = (texte: string) =>
  texte.normalize("NFD").replace(/\p{Diacritic}/gu, "")

/** Espaces de bord retirés, espaces internes réduits à un seul, forme NFC. */
export const normaliserPseudo = (pseudo: string) =>
  pseudo.normalize("NFC").trim().replace(/\s+/gu, " ")

/**
 * Clé d'unicité dans la séance : « Élise », « elise » et « ELISE » se
 * confondraient au projecteur, ils sont donc considérés comme le même pseudo.
 */
export const clePseudo = (pseudo: string) =>
  sansAccents(normaliserPseudo(pseudo)).toLocaleLowerCase("fr")

/**
 * Vrai si un mot du pseudo (lettres seules, sans accents, chiffres lus comme
 * des lettres) est interdit, ou si le pseudo entier l'est une fois ses
 * séparateurs retirés (« pu-tain »).
 */
export const contientMotInterdit = (pseudo: string) => {
  const mots = clePseudo(pseudo)
    .replace(/0/gu, "o")
    .replace(/1/gu, "i")
    .replace(/3/gu, "e")
    .replace(/4/gu, "a")
    .replace(/5/gu, "s")
    .split(/[^\p{L}]+/u)

  return [...mots, mots.join("")].some((mot) => MOTS_INTERDITS.has(mot))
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
      // 16 caractères visibles, et dans la colonne en base (emojis composés).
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
          !FILTRE_MOTS_INTERDITS_ACTIF || !contientMotInterdit(pseudo),
        "errors:participation.pseudoRefuse",
      ),
  )
