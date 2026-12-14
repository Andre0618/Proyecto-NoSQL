import { Request, Response } from "express"
import { prisma, runTx } from "../lib/prisma"
import { lockClose } from "../lib/locks"
import { invalidateFinance } from "../lib/financeCache"
import { getChartData } from "../services/finance.service"
import { getOpenPeriod } from "../lib/period"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError, HTTP } from "../lib/errors"
import { closeDayForRestaurant, purgeOldArchivedOrders } from "../services/dailyClose.service"
import { audit } from "../lib/audit"

export const closeDay = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = (req.user?.restaurantId ?? req.body.restaurantId) as string
  const result = await closeDayForRestaurant(restaurantId)
  audit(req, "day.close", { kind: result.kind, orders: result.summary.totalOrdenes, net: result.summary.totalIngresos })

  // limpieza opcional (ARCHIVE_RETENTION_DAYS); si falla, el cierre ya quedó hecho
  purgeOldArchivedOrders(restaurantId).catch(err => console.error("No se pudo limpiar órdenes archivadas", err))

  if (result.kind === "updated") {
    return res.status(HTTP.OK).json({ message: "Cierre del día actualizado.", summary: result.summary, updated: true })
  }
  return res.status(HTTP.CREATED).json({ message: "Día cerrado correctamente.", summary: result.summary })
})

export const getPeriod = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string
  const { from, lastCloseAt } = await getOpenPeriod(restaurantId)
  return res.json({ from, lastCloseAt })
})

export const getSummaryChart = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string
  const period = req.query.period === "month" ? "month" : "week"
  return res.json(await getChartData(restaurantId, period))
})

export const deleteDailySummary = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string
  const summary = await prisma.dailySummary.findUnique({
    where: { id },
    select: { restaurantId: true },
  })
  if (!summary) throw new BusinessError("RESOURCE_NOT_FOUND")
  if (summary.restaurantId !== req.user?.restaurantId) {
    throw new BusinessError("FORBIDDEN")
  }
  await runTx(async (tx) => {
    await lockClose(tx, summary.restaurantId, "exclusive")
    // borrar el último cierre no debe devolver el periodo atrás y volver a contar lo que ya se cerró
    const { lastCloseAt } = await getOpenPeriod(summary.restaurantId, tx)
    await tx.restaurant.update({ where: { id: summary.restaurantId }, data: { lastCloseAt }, select: { id: true } })
    await tx.dailySummary.delete({ where: { id } })
  })
  await invalidateFinance(summary.restaurantId)
  audit(req, "summary.delete", { summaryId: id })
  return res.json({ message: "Resumen eliminado" })
})

export const getDailySummaryHistory = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string
  const summaries = await prisma.dailySummary.findMany({
    where: { restaurantId },
    orderBy: { date: "desc" },
  })
  return res.json(summaries)
})
