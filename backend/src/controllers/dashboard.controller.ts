import { Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { asyncHandler } from "../lib/asyncHandler"
import { getFinanceDashboard } from "../services/finance.service"

export const getDashboard = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string
  const period = req.query.period === "month" ? "month" : "week"
  const useCache = req.query.cache !== "off"

  const { value, status } = await getFinanceDashboard(restaurantId, period, useCache)

  // las mesas cambian con cada pedido: se consultan siempre en vivo y no entran en la caché
  const tables = await prisma.table.findMany({ where: { restaurantId }, select: { status: true } })

  res.setHeader("X-Cache", status)
  return res.json({
    ...value,
    mesasOcupadas: tables.filter(t => t.status === "OCUPADA").length,
    totalMesas: tables.length,
  })
})
