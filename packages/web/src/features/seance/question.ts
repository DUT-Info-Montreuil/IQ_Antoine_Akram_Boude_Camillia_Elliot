/** Question en cours en séance (CU 2.1 et 2.3, écrans E5 et S3). */

/** Lecture : énoncé seul (SHOW_QUESTION). Réponse : propositions ouvertes (SELECT_ANSWER). */
export type Phase = "lecture" | "reponse"

/** A, B, C… pour la proposition d'indice 0, 1, 2… */
export const lettre = (indice: number) => String.fromCharCode(65 + indice)

/** Couleurs des propositions (maquettes E5 et S3), reprises en boucle au-delà de 4. */
const COULEURS = [
  {
    fond: "bg-[#c0533f]",
    ombre: "shadow-[0_6px_0_#9a3c2c]",
    texte: "text-white",
  },
  {
    fond: "bg-[#3d6e91]",
    ombre: "shadow-[0_6px_0_#2c526d]",
    texte: "text-white",
  },
  {
    fond: "bg-iq-or",
    ombre: "shadow-[0_6px_0_#b08624]",
    texte: "text-iq-foret",
  },
  {
    fond: "bg-[#5e7f2e]",
    ombre: "shadow-[0_6px_0_#43601d]",
    texte: "text-white",
  },
]

export const couleurProposition = (indice: number) =>
  COULEURS[indice % COULEURS.length]

/** Coche ou décoche une proposition ; la sélection reste triée. */
export const basculer = (selection: number[], indice: number) =>
  selection.includes(indice)
    ? selection.filter((i) => i !== indice)
    : [...selection, indice].sort((a, b) => a - b)

/** Part du temps restante, entre 0 et 1. */
export const partRestante = (restant: number, total: number) =>
  total > 0 ? Math.min(1, Math.max(0, restant / total)) : 0
