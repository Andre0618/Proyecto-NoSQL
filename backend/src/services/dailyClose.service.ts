import { DailySummary } from "@prisma/client"
import { prisma, runTx } from "../lib/prisma"
import { colombiaDayStart } from "../lib/date"
import { getOpenPeriod, closedSince } from "../lib/period"
import { computeTotals, firstMoment, isEmptyPeriod } from "../lib/cashClose"
import { invalidateFinance } from "../lib/financeCache"
import { loadPeriodData } from "./periodData.service"
import { BusinessError } from "../lib/errors"
import { env } from "../lib/env"
import { lockClose } from "../lib/locks"

export type CloseDayResult =
  | { kind: "created"; summary: DailySummary }
  | { kind: "updated"; summary: DailySummary }

// Cierra lo que pasó desde el último cierre. El resumen lleva la fecha del primer movimiento, así un cierre
// de madrugada de un turno de ayer queda como el de ayer; si esa fecha ya tenía resumen, se le suma.
// Las propinas van aparte: no cuentan como ingreso.
export const closeDayForRestaurant = async (restaurantId: string): Promise<CloseDayResult> => {
  const result = await runTx(async (tx) => {
    // dos cierres a la vez (doble clic, dos dispositivos) no se pisan: el segundo espera y ya no encuentra nada.
    // Cobros, movimientos y pagos toman el mismo candado, así que nada se cuela mientras se cierra.
    await lockClose(tx, restaurantId, "exclusive")

    const closedAt = new Date()
    const { from } = await getOpenPeriod(restaurantId, tx)
    const period = await loadPeriodData(tx, restaurantId, from, closedAt)
    if (isEmptyPeriod(period)) throw new BusinessError("EMPTY_DAY")

    const totals = computeTotals(period)
    const date = colombiaDayStart(firstMoment(period) ?? closedAt)

    const data = {
      totalIngresos: totals.neto,
      totalOrdenes:  totals.totalOrdenes,
      totalPlatos:   totals.totalPlatos,
      totalPropinas: totals.totalPropinas,
      efectivo:      totals.efectivo,
      bancolombia:   totals.bancolombia,
      nequi:         totals.nequi,
      totalGastos:   totals.totalGastos,
      totalCompras:  totals.totalCompras,
      gastosEfectivo:  totals.gastosEfectivo,
      comprasEfectivo: totals.comprasEfectivo,
      totalPagosEmpleados: totals.totalPagosEmpleados,
      propinasEntregadas:  totals.propinasEntregadas,
      sueldosEfectivo:     totals.sueldosEfectivo,
      propinasEntregadasEfectivo: totals.propinasEntregadasEfectivo,
      baseCaja:      totals.baseCaja,
    }

    const existing = await tx.dailySummary.findUnique({
      where: { restaurantId_date: { restaurantId, date } },
    })

    const summary = existing
      ? await tx.dailySummary.update({
          where: { id: existing.id },
          data: {
            ...Object.fromEntries(Object.entries(data).map(([key, value]) => [key, { increment: value }])),
            // hora del último cierre de esta fecha
            createdAt: closedAt,
          },
        })
      : await tx.dailySummary.create({ data: { ...data, date, restaurantId, createdAt: closedAt } })

    await tx.order.updateMany({
      where: { restaurantId, ...closedSince(from, closedAt) },
      data: { status: "ARCHIVADA" },
    })

    // desde aquí empieza el siguiente periodo
    await tx.restaurant.update({ where: { id: restaurantId }, data: { lastCloseAt: closedAt }, select: { id: true } })

    return { kind: existing ? ("updated" as const) : ("created" as const), summary }
  }, { timeout: 30_000, maxWait: 10_000 })

  await invalidateFinance(restaurantId)
  return result
}

// Borra órdenes archivadas viejas; los cierres no se tocan. Sin la variable no hace nada.
export const purgeOldArchivedOrders = async (restaurantId: string): Promise<number> => {
  const days = env.archiveRetentionDays
  if (!days || !Number.isFinite(days) || days < 7) return 0
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  const { count } = await prisma.order.deleteMany({
    where: { restaurantId, status: "ARCHIVADA", createdAt: { lt: cutoff } },
  })
  return count
}
