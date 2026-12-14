import { prisma, type Tx } from "./prisma"
import { BusinessError } from "./errors"

type Db = Pick<Tx, "dailySummary" | "restaurant">

// "El día" es todo lo que pasó desde el último cierre, no el día del calendario; si no, una venta de las
// 11:58 p. m. desaparece a medianoche. La hora del último cierre se guarda en el restaurante, así no se
// pierde al reiniciar el historial ni al borrar un cierre. Si nunca se cerró, cuenta todo lo registrado.
export const getOpenPeriod = async (
  restaurantId: string,
  db: Db = prisma
): Promise<{ from: Date; lastCloseAt: Date | null }> => {
  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: { lastCloseAt: true },
  })
  if (restaurant?.lastCloseAt) return { from: restaurant.lastCloseAt, lastCloseAt: restaurant.lastCloseAt }

  // cierres hechos antes de que existiera lastCloseAt
  const last = await db.dailySummary.findFirst({
    where: { restaurantId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  })
  if (last) return { from: last.createdAt, lastCloseAt: last.createdAt }

  return { from: new Date(0), lastCloseAt: null }
}

// Lo que ya entró en un cierre no se puede borrar: el resumen guardado dejaría de cuadrar
export const assertInOpenPeriod = async (restaurantId: string, createdAt: Date, db: Db = prisma) => {
  const { from } = await getOpenPeriod(restaurantId, db)
  if (createdAt <= from) throw new BusinessError("ALREADY_CLOSED")
}

// Órdenes cobradas en (from, to]; las viejas sin closedAt usan su fecha de creación
export const chargedBetween = (from: Date, to?: Date) => {
  const range = { gt: from, ...(to ? { lte: to } : {}) }
  return {
    OR: [
      { closedAt: range },
      { closedAt: null, createdAt: range },
    ],
  }
}

export const closedSince = (from: Date, to?: Date) => ({
  status: "CERRADA" as const,
  ...chargedBetween(from, to),
})
