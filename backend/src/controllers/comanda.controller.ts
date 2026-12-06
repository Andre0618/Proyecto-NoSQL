import { Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { ComandaSchema } from "../lib/validators"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError, HTTP } from "../lib/errors"
import { getDraft, saveDraft, clearDraft, mergeItems } from "../lib/comandaDraft"
import { withTableLock } from "../lib/resourceLock"
import { addItemsToOpenOrder } from "../services/order.service"

// la mesa debe ser del restaurante de la petición (prisma ya limita la consulta al restaurante)
const requireTable = async (tableId: string) => {
  const table = await prisma.table.findUnique({ where: { id: tableId }, select: { id: true } })
  if (!table) throw new BusinessError("RESOURCE_NOT_FOUND")
}

const ctx = (req: Request) => {
  const restaurantId = req.user?.restaurantId
  const userId = req.user?.userId
  if (!restaurantId || !userId) throw new BusinessError("UNAUTHENTICATED")
  return { restaurantId, userId, tableId: req.params.tableId as string }
}

export const getComanda = asyncHandler(async (req: Request, res: Response) => {
  const { restaurantId, tableId } = ctx(req)
  await requireTable(tableId)
  const draft = await getDraft(restaurantId, tableId)
  return res.json(draft ?? { tableId, items: [], updatedAt: null })
})

// Reemplaza el borrador completo con lo que el mesero lleva armado
export const saveComanda = asyncHandler(async (req: Request, res: Response) => {
  const { restaurantId, userId, tableId } = ctx(req)
  const { items } = ComandaSchema.parse(req.body)
  await requireTable(tableId)

  const merged = mergeItems(items)
  if (merged.length > 0) {
    const found = await prisma.product.findMany({ where: { restaurantId, id: { in: merged.map(i => i.productId) } }, select: { id: true } })
    if (found.length !== merged.length) throw new BusinessError("PRODUCT_NOT_FOUND")
  }

  const draft = await saveDraft(restaurantId, { tableId, userId, items: merged, updatedAt: new Date().toISOString() })
  return res.json(draft)
})

export const discardComanda = asyncHandler(async (req: Request, res: Response) => {
  const { restaurantId, tableId } = ctx(req)
  await requireTable(tableId)
  await clearDraft(restaurantId, tableId)
  return res.json({ message: "Comanda descartada." })
})

// Envía la comanda: abre la orden de la mesa si hace falta, pasa todos los ítems a la base en una sola
// transacción (descuenta inventario) y borra el borrador. Si algún producto no alcanza, no entra ninguno.
export const confirmComanda = asyncHandler(async (req: Request, res: Response) => {
  const { restaurantId, userId, tableId } = ctx(req)
  await requireTable(tableId)

  const draft = await getDraft(restaurantId, tableId)
  if (!draft || draft.items.length === 0) throw new BusinessError("ORDER_EMPTY")

  const order = await withTableLock(restaurantId, { tableId }, async () => {
    const open = await prisma.order.findFirst({ where: { tableId, restaurantId, status: "ABIERTA" }, select: { id: true } })
    const orderId = open?.id ?? (await prisma.order.create({
      data: { tableId, restaurantId, userId, total: 0, status: "ABIERTA" },
      select: { id: true },
    })).id

    await addItemsToOpenOrder(orderId, restaurantId, tableId, draft.items)
    return prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { product: true } }, table: true } })
  })

  await clearDraft(restaurantId, tableId)
  return res.status(HTTP.CREATED).json(order)
})
