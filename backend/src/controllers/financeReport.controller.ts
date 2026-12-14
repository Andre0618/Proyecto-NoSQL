import { Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { asyncHandler } from "../lib/asyncHandler"
import { cashCloseReport } from "../lib/reports"
import { getOpenTotals } from "../services/finance.service"
import { getTipsByEmployee } from "../services/tips.service"
import { parseRange, restaurantOf } from "./report.controller"

// Cierres de caja del rango, con ingresos, compras, gastos, sueldos y neto; `open` es lo que aún no se cierra
export const getCashCloseReport = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = restaurantOf(req)
  const { from, to, start, end } = parseRange(req.query)

  const summaries = await prisma.dailySummary.findMany({
    where: { restaurantId, date: { gte: start, lt: end } },
    orderBy: { date: "asc" },
  })
  const { value: open } = await getOpenTotals(restaurantId)

  return res.json({ from, to, ...cashCloseReport(summaries), open })
})

export const getTipsReport = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = restaurantOf(req)
  const { from, to, start, end } = parseRange(req.query)
  return res.json({ from, to, ...(await getTipsByEmployee(restaurantId, start, end)) })
})
