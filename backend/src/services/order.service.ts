import { runTx, type Tx } from "../lib/prisma"
import { BusinessError } from "../lib/errors"

// 5 s se quedan cortos cuando la base está en otra región
export const TX = { timeout: 20_000, maxWait: 10_000 }

// Toma la orden (la bloquea hasta terminar la transacción) solo si sigue abierta. Si otra petición la cerró o
// la canceló un instante antes, esta falla en vez de repetir el efecto (devolver el stock dos veces, etc.).
export const lockOpenOrder = async (tx: Tx, id: string) => {
  const taken = await tx.order.updateMany({
    where: { id, status: "ABIERTA" },
    data: { total: { increment: 0 } },
  })
  if (taken.count === 0) throw new BusinessError("ORDER_NOT_OPEN")
}

export type NewItem = { productId: string; quantity: number }

// Agrega uno o varios productos a una orden abierta en UNA sola transacción: o entran todos o no entra ninguno.
// Usado por "agregar producto" (un ítem) y por "confirmar comanda" (varios).
export const addItemsToOpenOrder = (orderId: string, restaurantId: string, tableId: string | null, items: NewItem[]) =>
  runTx(async (tx) => {
    await lockOpenOrder(tx, orderId)

    const saved = []
    for (const { productId, quantity } of items) {
      const product = await tx.product.findUnique({ where: { id: productId } })
      if (!product) throw new BusinessError("PRODUCT_NOT_FOUND")
      if (product.restaurantId !== restaurantId) throw new BusinessError("PRODUCT_FOREIGN")

      // descuento atómico: si dos meseros piden lo último, solo uno lo consigue
      const decremented = await tx.product.updateMany({
        where: { id: productId, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      })
      if (decremented.count === 0) {
        const current = await tx.product.findUnique({ where: { id: productId }, select: { stock: true } })
        throw new BusinessError("INSUFFICIENT_STOCK", { available: current?.stock ?? 0, productId, productName: product.name })
      }

      const existing = await tx.orderItem.findFirst({ where: { orderId, productId } })
      saved.push(
        existing
          ? await tx.orderItem.update({
              where: { id: existing.id },
              data: { quantity: { increment: quantity } },
              include: { product: true },
            })
          : await tx.orderItem.create({
              data: { orderId, productId, quantity, unitPrice: product.price },
              include: { product: true },
            })
      )
    }

    const allItems = await tx.orderItem.findMany({ where: { orderId } })
    const total = allItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)
    await tx.order.update({ where: { id: orderId }, data: { total } })

    if (tableId) {
      await tx.table.update({ where: { id: tableId }, data: { status: "OCUPADA" } })
    }

    return saved
  }, TX)
