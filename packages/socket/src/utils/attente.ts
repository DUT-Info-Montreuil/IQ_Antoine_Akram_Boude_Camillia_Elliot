/**
 * IQ (SCRUM-31) : attend que toutes les promesses se terminent (succès ou
 * échec), mais au plus `delaiMs`. Renvoie false si le délai a été atteint.
 */
export const attendreAuPlus = async (
  promesses: Iterable<Promise<unknown>>,
  delaiMs: number,
): Promise<boolean> => {
  let annuler = (): void => undefined
  const delai = new Promise<false>((resolve) => {
    const minuteur = setTimeout(() => {
      resolve(false)
    }, delaiMs)

    annuler = () => {
      clearTimeout(minuteur)
    }
  })

  try {
    return await Promise.race([
      Promise.allSettled(promesses).then(() => true),
      delai,
    ])
  } finally {
    annuler()
  }
}
