import {
  type Announcements,
  closestCenter,
  defaultDropAnimationSideEffects,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DropAnimation,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import {
  arrayMove,
  hasSortableData,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import {
  Check,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Plus,
  X,
} from "lucide-react"
import { motion, MotionConfig, useReducedMotion } from "motion/react"
import { Dialog } from "radix-ui"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import type { PDFDocumentProxy } from "@razzia/web/features/cours/pdf"
import type {
  ElementDeroule,
  ElementOrdre,
} from "@razzia/web/features/cours/types"
import Loader from "@razzia/web/components/Loader"
import PdfPageCanvas from "@razzia/web/features/cours/components/PdfPageCanvas"
import { usePdfDocument } from "@razzia/web/features/cours/hooks/usePdfDocument"
import { formaterDuree } from "@razzia/web/features/quiz/validation"

type ElementVisuel =
  | { cle: string; type: "PAGE"; numero: number }
  | { cle: string; type: "QUIZ"; element: ElementDeroule; numero: number }

/** Emplacement « + » entre les éléments du déroulé. */
const EmplacementQuiz = ({
  apresPage,
  onInserer,
}: {
  apresPage: number
  onInserer: (apresPage: number) => void
}) => {
  const { t } = useTranslation()

  return (
    <div className="flex h-full items-center px-1">
      <button
        type="button"
        className="flex size-10 shrink-0 items-center justify-center self-center rounded-full border-2 border-dashed border-iq-sauge bg-iq-champ text-iq-olive transition hover:scale-110 hover:border-iq-mousse hover:bg-iq-sauge/40"
        onClick={() => onInserer(apresPage)}
        title={t("manager:cours.insererQuiz", { page: apresPage })}
        aria-label={t("manager:cours.insererQuiz", { page: apresPage })}
      >
        <Plus className="size-5" />
      </button>
    </div>
  )
}

/** Carte d'un quiz placé dans le déroulé. */
const CarteQuiz = ({
  element,
  numero,
  hauteur,
  onOuvrir,
}: {
  element: ElementDeroule
  numero: number
  hauteur: string
  onOuvrir: (idQuiz: number) => void
}) => {
  const { t } = useTranslation()

  return (
    <figure className="flex w-36 shrink-0 flex-col gap-1.5">
      <button
        type="button"
        className="group relative flex flex-col justify-between rounded-xl bg-iq-olive p-3 text-left text-white shadow-[0_4px_0_var(--color-iq-olive-fonce)] transition hover:-translate-y-0.5 hover:shadow-[0_6px_0_var(--color-iq-olive-fonce)] focus-visible:ring-2 focus-visible:ring-iq-mousse focus-visible:outline-none"
        style={{ minHeight: hauteur }}
        onClick={() => onOuvrir(element.id)}
        title={t("manager:cours.modifierQuiz", { titre: element.titre })}
      >
        <span className="text-xl font-extrabold">{t("manager:quiz.quiz")}</span>

        <span className="text-xs leading-tight font-bold">
          {t("manager:cours.resumeQuiz", {
            nb: element.nbQuestions ?? 0,
            duree: formaterDuree(element.dureeSecondes ?? 0),
          })}
        </span>
      </button>

      <figcaption className="line-clamp-2 leading-tight font-bold text-iq-olive">
        {t("manager:quiz.numero", { numero })} · {element.titre}
      </figcaption>
    </figure>
  )
}

interface ApercuProps {
  document: PDFDocumentProxy
  ratio: number
  numero: number | null
  onChange: (numero: number | null) => void
}

/** Agrandissement d'une page avec navigation page par page. */
const ApercuPage = ({ document, ratio, numero, onChange }: ApercuProps) => {
  const { t } = useTranslation()
  const total = document.numPages

  return (
    <Dialog.Root
      open={numero !== null}
      onOpenChange={(open) => !open && onChange(null)}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-iq-foret/80 data-[state=open]:animate-fade" />

        <Dialog.Content
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6 font-iq"
          onKeyDown={(e) => {
            if (numero === null) {
              return
            }

            if (e.key === "ArrowRight" && numero < total) {
              onChange(numero + 1)
            }

            if (e.key === "ArrowLeft" && numero > 1) {
              onChange(numero - 1)
            }
          }}
        >
          <Dialog.Title className="sr-only">
            {t("manager:cours.page", { numero, total })}
          </Dialog.Title>

          <Dialog.Description className="sr-only">
            {t("manager:cours.apercuDescription")}
          </Dialog.Description>

          {numero !== null && (
            <div
              className="w-full"
              style={{
                maxWidth: `min(64rem, calc((100dvh - 9rem) / ${ratio}))`,
              }}
            >
              <PdfPageCanvas
                key={numero}
                document={document}
                numero={numero}
                ratio={ratio}
                immediat
                className="rounded-lg shadow-2xl"
              />
            </div>
          )}

          <div className="flex items-center gap-3 text-iq-creme">
            <button
              type="button"
              className="rounded-xl bg-iq-foret-clair p-3 hover:brightness-125 disabled:opacity-40"
              disabled={numero === null || numero <= 1}
              onClick={() => numero && onChange(numero - 1)}
              title={t("common:previous")}
            >
              <ChevronLeft className="size-5" />
            </button>

            <span className="min-w-28 text-center font-bold">
              {t("manager:cours.page", { numero, total })}
            </span>

            <button
              type="button"
              className="rounded-xl bg-iq-foret-clair p-3 hover:brightness-125 disabled:opacity-40"
              disabled={numero === null || numero >= total}
              onClick={() => numero && onChange(numero + 1)}
              title={t("common:next")}
            >
              <ChevronRight className="size-5" />
            </button>

            <Dialog.Close
              className="ml-4 rounded-xl bg-iq-foret-clair p-3 hover:brightness-125"
              title={t("common:close")}
            >
              <X className="size-5" />
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Courbe des cartes qui s'écartent et de la carte qui se pose. */
const COURBE = "cubic-bezier(0.2, 0, 0, 1)"

const DUREE_MS = 220

/** Durée du halo qui signale la carte qui vient d'être posée. */
const DUREE_HALO_MS = 900

/** Durée du message « Ordre enregistré ». */
const DUREE_CONFIRMATION_MS = 2500

const ANIMATION_POSE: DropAnimation = {
  duration: DUREE_MS,
  easing: COURBE,
  sideEffects: defaultDropAnimationSideEffects({
    styles: { active: { opacity: "0" } },
  }),
}

/** Sens des flèches horizontales dans l'ordre du déroulé. */
const SENS_FLECHE: Partial<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
}

/**
 * Au clavier, ← et → passent à la carte précédente ou suivante du déroulé,
 * même sur une autre ligne (dnd-kit s'arrête au bout de la ligne). ↑ et ↓
 * gardent le comportement de dnd-kit.
 */
const coordonneesClavier: KeyboardCoordinateGetter = (event, args) => {
  const sens = SENS_FLECHE[event.code]
  const { active, over, collisionRect, droppableRects, droppableContainers } =
    args.context

  if (!sens || !hasSortableData(active) || !collisionRect) {
    return sortableKeyboardCoordinates(event, args)
  }

  event.preventDefault()

  const indexActif = active.data.current.sortable.index
  const indexActuel = hasSortableData(over)
    ? over.data.current.sortable.index
    : indexActif
  const cible = droppableContainers
    .getEnabled()
    .find(
      (entree) =>
        hasSortableData(entree) &&
        entree.data.current.sortable.index === indexActuel + sens,
    )
  const rect = cible ? droppableRects.get(cible.id) : undefined

  if (!rect) {
    return undefined
  }

  // Même calage que dnd-kit : après la carte saisie, on aligne sur son bord droit.
  const apres = indexActuel + sens > indexActif

  return {
    x: apres ? rect.left - (collisionRect.width - rect.width) : rect.left,
    y: apres ? rect.top - (collisionRect.height - rect.height) : rect.top,
  }
}

interface ElementTriableProps {
  cle: string
  libelle: string
  contenu: ReactNode
  emplacement: ReactNode
  deplacementEnCours: boolean
  vientDEtrePose: boolean
  mouvementReduit: boolean
}

/**
 * Carte du déroulé qu'on déplace à la souris, au doigt (appui long) ou au
 * clavier depuis sa poignée. Pendant le déplacement, sa place est marquée
 * par un emplacement en pointillés et les autres cartes s'écartent.
 */
const ElementTriable = ({
  cle,
  libelle,
  contenu,
  emplacement,
  deplacementEnCours,
  vientDEtrePose,
  mouvementReduit,
}: ElementTriableProps) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: cle,
    transition: mouvementReduit ? null : { duration: DUREE_MS, easing: COURBE },
  })

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="flex items-start gap-2"
    >
      <div
        {...listeners}
        className={`group relative rounded-xl transition-[translate,box-shadow] duration-200 select-none ${
          isDragging ? "" : "cursor-grab hover:-translate-y-1"
        } ${
          vientDEtrePose
            ? "shadow-[0_0_0_3px_var(--color-iq-mousse)]"
            : "shadow-[0_0_0_0_transparent]"
        }`}
      >
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          aria-label={libelle}
          title={libelle}
          className="absolute -top-2 -left-2 z-10 flex size-7 cursor-grab items-center justify-center rounded-full border border-iq-bordure bg-white text-iq-gris opacity-0 shadow-sm transition group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-iq-mousse focus-visible:outline-none active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </button>

        <div className={isDragging ? "invisible" : undefined}>{contenu}</div>

        {isDragging && (
          <div
            aria-hidden
            className="absolute inset-0 rounded-xl border-2 border-dashed border-iq-mousse bg-iq-champ/70"
          />
        )}
      </div>

      <div
        className={`transition-opacity duration-200 ${
          deplacementEnCours ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        {emplacement}
      </div>
    </li>
  )
}

interface Props {
  fichier: Blob | undefined
  deroule: ElementDeroule[]
  onInserer: (apresPage: number) => void
  onOuvrirQuiz: (idQuiz: number) => void
  ordreInitial?: ElementOrdre[]
  onReorganiser: (ordre: ElementOrdre[]) => void
  /** État de l'enregistrement du dernier ordre (statut de la mutation). */
  enregistrement?: "idle" | "pending" | "success" | "error"
  /** Moment où ce dernier enregistrement est parti (identifie la confirmation). */
  enregistreLe?: number
}

/**
 * Déroulé du cours :
 * les pages PDF et les quiz peuvent être réorganisés par glisser-déposer.
 */
const DerouleCours = ({
  fichier,
  deroule,
  onInserer,
  onOuvrirQuiz,
  ordreInitial,
  onReorganiser,
  enregistrement = "idle",
  enregistreLe = 0,
}: Props) => {
  const pdf = usePdfDocument(fichier)

  const [apercu, setApercu] = useState<number | null>(null)
  const [ordre, setOrdre] = useState<string[]>([])
  const [cleActive, setCleActive] = useState<string | null>(null)
  const [dernierePosee, setDernierePosee] = useState<string | null>(null)
  const [confirmationExpireePour, setConfirmationExpireePour] = useState<
    number | null
  >(null)

  const { t } = useTranslation()
  const mouvementReduit = useReducedMotion() ?? false

  // Souris : le déplacement démarre après 6 px, un simple clic ouvre encore la
  // page ou le quiz. Doigt : appui long, pour laisser la page défiler.
  const capteurs = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: coordonneesClavier,
    }),
  )

  // Halo bref sur la carte qui vient d'être posée.
  useEffect(() => {
    if (!dernierePosee) {
      return
    }

    const minuteur = setTimeout(() => setDernierePosee(null), DUREE_HALO_MS)

    return () => clearTimeout(minuteur)
  }, [dernierePosee])

  // « Ordre enregistré » s'affiche un moment après chaque enregistrement.
  const confirmation =
    enregistrement === "success" && confirmationExpireePour !== enregistreLe

  useEffect(() => {
    if (enregistrement !== "success") {
      return
    }

    const minuteur = setTimeout(
      () => setConfirmationExpireePour(enregistreLe),
      DUREE_CONFIRMATION_MS,
    )

    return () => clearTimeout(minuteur)
  }, [enregistrement, enregistreLe])

  const nbPages = pdf.etat === "pret" ? pdf.document.numPages : 0

  const quiz = useMemo(
    () =>
      deroule
        .filter((e) => e.type === "QUIZ")
        .sort(
          (a, b) => (a.apresPage ?? 0) - (b.apresPage ?? 0) || a.rang - b.rang,
        ),
    [deroule],
  )

  // Initialise l'ordre des éléments lors du chargement du cours.
  useEffect(() => {
    if (!nbPages) {
      return
    }

    if (ordreInitial?.length) {
      setOrdre(
        ordreInitial.map((element) =>
          element.type === "PAGE"
            ? `page-${element.numeroPdf}`
            : `quiz-${element.id}`,
        ),
      )

      return
    }

    const nouvelOrdre: string[] = []

    // La page 0 n'existe pas : elle porte les quiz placés avant la page 1.
    for (let numero = 0; numero <= nbPages; numero += 1) {
      if (numero > 0) {
        nouvelOrdre.push(`page-${numero}`)
      }

      for (const e of quiz.filter((q) => (q.apresPage ?? 0) === numero)) {
        nouvelOrdre.push(`quiz-${e.id}`)
      }
    }

    setOrdre(nouvelOrdre)
  }, [fichier, deroule, nbPages, ordreInitial, quiz])

  if (pdf.etat === "erreur") {
    return (
      <p className="rounded-2xl bg-white p-8 text-center font-semibold text-red-600">
        {t("errors:cours.affichageImpossible")}
      </p>
    )
  }

  if (pdf.etat === "chargement") {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-iq-gris">
        <Loader className="size-12 text-iq-olive" />
        <p>{t("manager:cours.chargementPdf")}</p>
      </div>
    )
  }

  const { document, ratio } = pdf
  const hauteur = `${9 * ratio}rem`

  const elements: ElementVisuel[] = []

  // La page 0 n'existe pas : elle porte les quiz placés avant la page 1.
  for (let numero = 0; numero <= document.numPages; numero += 1) {
    if (numero > 0) {
      elements.push({
        cle: `page-${numero}`,
        type: "PAGE",
        numero,
      })
    }

    quiz
      .filter((e) => (e.apresPage ?? 0) === numero)
      .forEach((element) => {
        elements.push({
          cle: `quiz-${element.id}`,
          type: "QUIZ",
          element,
          numero: quiz.indexOf(element) + 1,
        })
      })
  }

  const elementsParCle = new Map(
    elements.map((element) => [element.cle, element]),
  )

  const ordreAffiche = [
    ...ordre.filter((cle) => elementsParCle.has(cle)),
    ...elements
      .filter((element) => !ordre.includes(element.cle))
      .map((element) => element.cle),
  ]

  // Les quiz sont numérotés dans l'ordre affiché, comme pendant la présentation.
  let numeroQuiz = 0

  for (const cle of ordreAffiche) {
    const element = elementsParCle.get(cle)

    if (element?.type === "QUIZ") {
      numeroQuiz += 1
      elementsParCle.set(cle, { ...element, numero: numeroQuiz })
    }
  }

  /** « Page 3 » ou « Quiz 2 », pour les libellés et les annonces. */
  const nommer = (cle: UniqueIdentifier) => {
    const element = elementsParCle.get(String(cle))

    if (!element) {
      return ""
    }

    return element.type === "PAGE"
      ? t("manager:cours.pageCourte", { numero: element.numero })
      : t("manager:quiz.numero", { numero: element.numero })
  }

  const position = (cle: UniqueIdentifier) => ({
    position: ordreAffiche.indexOf(String(cle)) + 1,
    total: ordreAffiche.length,
  })

  // Annonces pour les lecteurs d'écran, en français et non en anglais.
  const annonces: Announcements = {
    onDragStart: ({ active }) =>
      t("manager:cours.annonceSaisie", { element: nommer(active.id) }),
    onDragOver: ({ active, over }) =>
      over
        ? t("manager:cours.annonceSurvol", {
            element: nommer(active.id),
            ...position(over.id),
          })
        : t("manager:cours.annonceHorsZone", { element: nommer(active.id) }),
    onDragEnd: ({ active, over }) =>
      over
        ? t("manager:cours.annoncePose", {
            element: nommer(active.id),
            ...position(over.id),
          })
        : t("manager:cours.annonceAnnule", { element: nommer(active.id) }),
    onDragCancel: ({ active }) =>
      t("manager:cours.annonceAnnule", { element: nommer(active.id) }),
  }

  /** Contenu d'une carte, dans la liste et sous le doigt pendant le déplacement. */
  const contenu = (element: ElementVisuel) =>
    element.type === "PAGE" ? (
      <figure className="flex w-36 flex-col gap-1.5">
        <button
          type="button"
          className="overflow-hidden rounded-xl shadow-[0_3px_10px_rgba(30,51,24,0.1)] ring-transparent transition hover:ring-2 hover:ring-iq-mousse focus-visible:ring-2 focus-visible:outline-none"
          onClick={() => setApercu(element.numero)}
          title={t("manager:cours.agrandir", { numero: element.numero })}
        >
          <PdfPageCanvas
            document={document}
            numero={element.numero}
            ratio={ratio}
          />
        </button>

        <figcaption className="text-iq-gris">
          {t("manager:cours.pageCourte", { numero: element.numero })}
        </figcaption>
      </figure>
    ) : (
      <CarteQuiz
        element={element.element}
        numero={element.numero}
        hauteur={hauteur}
        onOuvrir={onOuvrirQuiz}
      />
    )

  /** Pose la carte à la place de celle qu'elle survole, puis enregistre. */
  const terminerDeplacement = ({ active, over }: DragEndEvent) => {
    setCleActive(null)

    if (!over || active.id === over.id) {
      return
    }

    const depart = ordreAffiche.indexOf(String(active.id))
    const arrivee = ordreAffiche.indexOf(String(over.id))

    if (depart === -1 || arrivee === -1) {
      return
    }

    const nouvelOrdre = arrayMove(ordreAffiche, depart, arrivee)

    setOrdre(nouvelOrdre)
    setDernierePosee(String(active.id))
    onReorganiser(
      nouvelOrdre.flatMap((cle): ElementOrdre[] => {
        const element = elementsParCle.get(cle)

        if (!element) {
          return []
        }

        return element.type === "PAGE"
          ? [{ type: "PAGE", numeroPdf: element.numero }]
          : [{ type: "QUIZ", id: element.element.id }]
      }),
    )
  }

  const elementActif = cleActive ? elementsParCle.get(cleActive) : undefined

  return (
    <MotionConfig reducedMotion="user">
      <div className="mb-4 flex min-h-6 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-iq-gris">
        <p className="flex items-center gap-2">
          <GripVertical className="size-4 shrink-0" />
          <span>{t("manager:cours.aideDeroule")}</span>
        </p>

        <p
          role="status"
          className={`flex items-center gap-1.5 font-semibold text-iq-olive transition-opacity duration-300 ${
            confirmation ? "opacity-100" : "opacity-0"
          }`}
        >
          {confirmation && (
            <>
              <Check className="size-4 text-iq-mousse" />
              {t("manager:cours.ordreEnregistre")}
            </>
          )}
        </p>
      </div>

      <DndContext
        sensors={capteurs}
        collisionDetection={closestCenter}
        accessibility={{
          announcements: annonces,
          screenReaderInstructions: {
            draggable: t("manager:cours.instructionsDeplacement"),
          },
        }}
        onDragStart={({ active }) => setCleActive(String(active.id))}
        onDragEnd={terminerDeplacement}
        onDragCancel={() => setCleActive(null)}
      >
        <SortableContext items={ordreAffiche} strategy={rectSortingStrategy}>
          <ol className="flex flex-wrap items-start gap-x-3 gap-y-6">
            {ordreAffiche.map((cle) => {
              const element = elementsParCle.get(cle)

              if (!element) {
                return null
              }

              return (
                <ElementTriable
                  key={cle}
                  cle={cle}
                  libelle={t("manager:cours.deplacerElement", {
                    element: nommer(cle),
                  })}
                  contenu={contenu(element)}
                  emplacement={
                    <EmplacementQuiz
                      apresPage={
                        element.type === "PAGE"
                          ? element.numero
                          : (element.element.apresPage ?? 0)
                      }
                      onInserer={onInserer}
                    />
                  }
                  deplacementEnCours={cleActive !== null}
                  vientDEtrePose={dernierePosee === cle}
                  mouvementReduit={mouvementReduit}
                />
              )
            })}
          </ol>
        </SortableContext>

        <DragOverlay dropAnimation={mouvementReduit ? null : ANIMATION_POSE}>
          {elementActif && (
            <motion.div
              initial={{ scale: 1, rotate: 0 }}
              animate={{ scale: 1.05, rotate: -2 }}
              transition={{ type: "spring", stiffness: 420, damping: 28 }}
              className="cursor-grabbing drop-shadow-[0_18px_22px_rgba(30,51,24,0.3)]"
            >
              {contenu(elementActif)}
            </motion.div>
          )}
        </DragOverlay>
      </DndContext>

      <ApercuPage
        document={document}
        ratio={ratio}
        numero={apercu}
        onChange={setApercu}
      />
    </MotionConfig>
  )
}

export default DerouleCours
