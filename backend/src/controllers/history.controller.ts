import { Request, Response } from "express"
import { randomUUID } from "crypto"
import { z } from "zod"
import { prisma, runTx } from "../lib/prisma"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError } from "../lib/errors"
import { redis } from "../lib/redis"
import { getOpenPeriod, chargedBetween } from "../lib/period"
import { lockClose } from "../lib/locks"
import { invalidateFinance } from "../lib/financeCache"
import { audit } from "../lib/audit"

// Reinicio controlado del historial: primero se descarga un respaldo completo, que entrega un permiso de un solo
// uso guardado en Redis. Solo con ese permiso se borra, y solo lo que el respaldo trae.

const RESET_TTL_SECONDS = 15 * 60
const resetKey = (restaurantId: string, token: string) => `finance:reset:${restaurantId}:${token}`

// Aquí Redis no es opcional: sin él no hay forma de comprobar el respaldo, así que no se borra nada
const needRedis = async <T>(op: () => Promise<T>): Promise<T> => {
  try {
    return await op()
  } catch (err) {
    console.error("[redis] reinicio del historial:", (err as Error).message)
    throw new BusinessError("STORE_UNAVAILABLE")
  }
}

// Órdenes ya archivadas por un cierre hecho hasta `until`
const archivedUntil = (restaurantId: string, until: Date) => ({
  restaurantId,
  status: "ARCHIVADA" as const,
  ...chargedBetween(new Date(0), until),
})

export const downloadBackup = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string

  const { lastCloseAt: until } = await getOpenPeriod(restaurantId)
  if (!until) throw new BusinessError("NO_CLOSINGS")

  const restaurant = await prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true, name: true } })
  const summaries = await prisma.dailySummary.findMany({
    where: { restaurantId, createdAt: { lte: until } },
    orderBy: { date: "asc" },
  })
  const cashMovements = await prisma.cashMovement.findMany({
    where: { restaurantId, createdAt: { lte: until } },
    orderBy: { createdAt: "asc" },
  })
  const employeePayments = await prisma.employeePayment.findMany({
    where: { restaurantId, createdAt: { lte: until } },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { name: true } } },
  })
  const orders = await prisma.order.findMany({
    where: archivedUntil(restaurantId, until),
    orderBy: { createdAt: "asc" },
    include: {
      items: { include: { product: { select: { name: true } } } },
      table: { select: { number: true } },
      user: { select: { name: true } },
    },
  })

  const token = randomUUID()
  await needRedis(() => redis.set(resetKey(restaurantId, token), until.toISOString(), "EX", RESET_TTL_SECONDS))

  audit(req, "history.backup", { until: until.toISOString(), orders: orders.length, summaries: summaries.length })

  res.setHeader("Content-Disposition", `attachment; filename=respaldo-${Date.now()}.json`)
  res.setHeader("X-Report-Until", until.toISOString())
  res.setHeader("X-Reset-Token", token)
  return res.json({
    version: 1,
    generatedAt: new Date().toISOString(),
    until: until.toISOString(),
    restaurant,
    summaries,
    cashMovements,
    employeePayments,
    orders,
  })
})

const ResetSchema = z.object({ token: z.uuid() })

export const resetHistory = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string
  const { token } = ResetSchema.parse(req.query)
  const key = resetKey(restaurantId, token)

  // se lee y se borra a la vez: el permiso sirve una sola vez
  const stored = await needRedis(async () => {
    const result = await redis.multi().get(key).del(key).exec()
    return result?.[0]?.[1] as string | null
  })
  if (!stored) throw new BusinessError("RESET_EXPIRED")
  const until = new Date(stored)

  const deleted = await runTx(async (tx) => {
    await lockClose(tx, restaurantId, "exclusive")

    // con un cierre nuevo el respaldo ya no coincide con lo guardado
    const { lastCloseAt } = await getOpenPeriod(restaurantId, tx)
    if (lastCloseAt?.getTime() !== until.getTime()) throw new BusinessError("RESET_EXPIRED")

    const movements = await tx.cashMovement.deleteMany({ where: { restaurantId, createdAt: { lte: until } } })
    const payments  = await tx.employeePayment.deleteMany({ where: { restaurantId, createdAt: { lte: until } } })
    const orders    = await tx.order.deleteMany({ where: archivedUntil(restaurantId, until) })
    const summaries = await tx.dailySummary.deleteMany({ where: { restaurantId, createdAt: { lte: until } } })
    // sin resúmenes, esta es la única constancia de dónde empieza el periodo
    await tx.restaurant.update({ where: { id: restaurantId }, data: { lastCloseAt: until }, select: { id: true } })

    return { movements: movements.count, payments: payments.count, orders: orders.count, summaries: summaries.count }
  }, { timeout: 60_000, maxWait: 10_000 })

  await invalidateFinance(restaurantId)
  audit(req, "history.reset", { until: until.toISOString(), deleted })
  return res.json({ message: "Historial reiniciado.", deleted })
})
