import type { Tx } from "../lib/prisma"
import type { PeriodData } from "../lib/cashClose"
import { closedSince } from "../lib/period"

export type PeriodDb = Pick<Tx, "order" | "cashMovement" | "employeePayment">

// Todo lo que entra en las cuentas de (from, to]. Recibe el cliente para servir igual dentro de la
// transacción del cierre, en una petición normal y en las pruebas de rendimiento.
// En orden y no en paralelo: MongoDB no admite operaciones concurrentes dentro de una transacción.
export const loadPeriodData = async (
  db: PeriodDb,
  restaurantId: string,
  from: Date,
  to: Date
): Promise<PeriodData> => {
  const range = { gt: from, lte: to }

  const orders = await db.order.findMany({
    where: { restaurantId, ...closedSince(from, to) },
    select: {
      id: true, total: true, tip: true, paymentMethod: true, cashAmount: true, transferMethod: true,
      createdAt: true, closedAt: true,
      items: { select: { quantity: true } },
    },
  })
  const movements = await db.cashMovement.findMany({
    where: { restaurantId, createdAt: range },
    select: { type: true, amount: true, paymentMethod: true, createdAt: true },
  })
  const payments = await db.employeePayment.findMany({
    where: { restaurantId, createdAt: range },
    select: { salary: true, tip: true, paymentMethod: true, createdAt: true },
  })

  return { orders, movements, payments }
}
