import { Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError } from "../lib/errors"
import { ReportQuerySchema } from "../lib/validators"
import {
  dayKey, dayRange, MAX_RANGE_DAYS, productsSold, salesByPaymentMethod, salesByEmployee, salesByTable,
  type SoldItem, type SoldOrder,
} from "../lib/reports"

// Se cuentan las órdenes cobradas: CERRADA, y ARCHIVADA (cobrada y ya incluida en un cierre del día).
// La fecha de venta es la del cobro (closedAt); las órdenes viejas sin closedAt usan su fecha de creación.
const SOLD = ["CERRADA", "ARCHIVADA"] as const

const soldBetween = (start: Date, end: Date) => ({
  status: { in: [...SOLD] },
  OR: [
    { closedAt: { gte: start, lt: end } },
    { closedAt: null, createdAt: { gte: start, lt: end } },
  ],
})

// from/to opcionales: sin ellos, los últimos 7 días contando hoy
const parseRange = (query: unknown) => {
  const q = ReportQuerySchema.parse(query)
  const today = dayKey(new Date())
  const to = q.to ?? today
  const from = q.from ?? dayKey(new Date(dayRange(to, to).start.getTime() - 6 * 24 * 60 * 60 * 1000))
  const { start, end } = dayRange(from, to)

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new BusinessError("VALIDATION_ERROR", { message: "Fecha inválida." })
  }
  if (start >= end) throw new BusinessError("VALIDATION_ERROR", { message: "La fecha inicial no puede ser posterior a la final." })
  if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_RANGE_DAYS) {
    throw new BusinessError("VALIDATION_ERROR", { message: `El rango máximo es de ${MAX_RANGE_DAYS} días.` })
  }
  return { from, to, start, end, categoryId: q.categoryId }
}

const loadOrders = async (restaurantId: string, start: Date, end: Date): Promise<SoldOrder[]> => {
  const rows = await prisma.order.findMany({
    where: { restaurantId, ...soldBetween(start, end) },
    select: {
      id: true, total: true, tip: true, paymentMethod: true, cashAmount: true, transferMethod: true,
      userId: true, tableId: true,
      items: { select: { quantity: true } },
    },
  })
  return rows.map(r => ({
    id: r.id, total: r.total, tip: r.tip, paymentMethod: r.paymentMethod, cashAmount: r.cashAmount,
    transferMethod: r.transferMethod, userId: r.userId, tableId: r.tableId,
    platos: r.items.reduce((s, i) => s + i.quantity, 0),
  }))
}

const restaurantOf = (req: Request) => {
  const id = req.user?.restaurantId
  if (!id) throw new BusinessError("UNAUTHENTICATED")
  return id
}

export const getProductsSold = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = restaurantOf(req)
  const { from, to, start, end, categoryId } = parseRange(req.query)

  if (categoryId) {
    const category = await prisma.category.findUnique({ where: { id: categoryId }, select: { id: true } })
    if (!category) throw new BusinessError("RESOURCE_NOT_FOUND")
  }

  const rows = await prisma.orderItem.findMany({
    where: {
      order: soldBetween(start, end),
      ...(categoryId ? { product: { categoryId } } : {}),
    },
    select: {
      productId: true, quantity: true, unitPrice: true,
      product: { select: { name: true, categoryId: true, category: { select: { name: true } } } },
      order: { select: { closedAt: true, createdAt: true } },
    },
  })

  const items: SoldItem[] = rows.map(r => ({
    productId: r.productId,
    productName: r.product.name,
    categoryId: r.product.categoryId,
    categoryName: r.product.category.name,
    quantity: r.quantity,
    unitPrice: r.unitPrice,
    soldAt: r.order.closedAt ?? r.order.createdAt,
  }))

  return res.json({ from, to, categoryId: categoryId ?? null, ...productsSold(items) })
})

export const getSalesByPaymentMethod = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = restaurantOf(req)
  const { from, to, start, end } = parseRange(req.query)
  const orders = await loadOrders(restaurantId, start, end)
  return res.json({ from, to, ...salesByPaymentMethod(orders) })
})

export const getSalesByEmployee = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = restaurantOf(req)
  const { from, to, start, end } = parseRange(req.query)
  const orders = await loadOrders(restaurantId, start, end)

  const ids = [...new Set(orders.map(o => o.userId))]
  const users = ids.length ? await prisma.user.findMany({ where: { restaurantId, id: { in: ids } }, select: { id: true, name: true } }) : []
  const names = new Map<string, string>(users.map(u => [u.id, u.name]))

  return res.json({ from, to, rows: salesByEmployee(orders, names) })
})

export const getSalesByTable = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = restaurantOf(req)
  const { from, to, start, end } = parseRange(req.query)
  const orders = await loadOrders(restaurantId, start, end)

  const ids = [...new Set(orders.map(o => o.tableId).filter((t): t is string => !!t))]
  const tables = ids.length ? await prisma.table.findMany({ where: { restaurantId, id: { in: ids } }, select: { id: true, number: true } }) : []
  const numbers = new Map<string, number>(tables.map(t => [t.id, t.number]))

  return res.json({ from, to, rows: salesByTable(orders, numbers) })
})
