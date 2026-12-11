
import { runTx, type Tx } from "../lib/prisma"
import { BusinessError } from "../lib/errors"
import { refreshInventoryAlerts } from "./inventoryAlerts.service"

export const TX = { timeout: 20_000, maxWait: 10_000 }

export const lockOpenOrder = async (tx: Tx, id: string) => {
  const taken = await tx.order.updateMany({
    where: { id, status: "ABIERTA" },
    data: { total: { increment: 0 } },
  })

  if (taken.count === 0) throw new BusinessError("ORDER_NOT_OPEN")
}

export type NewItem = {
  productId: string
  quantity: number
}

// Descuenta primero los lotes con vencimiento más próximo (FEFO).
// El inventario antiguo que no tenga lotes registrados se conserva
// como stock sin trazabilidad de lote.
export const consumeLotsForSale = async (
  tx: Tx,
  orderItemId: string,
  productId: string,
  restaurantId: string,
  quantity: number
) => {
  const expiringLots = await tx.inventoryLot.findMany({
    where: {
      productId,
      restaurantId,
      quantity: { gt: 0 },
      expirationDate: { not: null },
    },
    orderBy: [
      { expirationDate: "asc" },
      { createdAt: "asc" },
    ],
  })

  const noExpirationLots = await tx.inventoryLot.findMany({
    where: {
      productId,
      restaurantId,
      quantity: { gt: 0 },
      expirationDate: null,
    },
    orderBy: { createdAt: "asc" },
  })

  const lots = [...expiringLots, ...noExpirationLots]
  let remaining = quantity

  for (const lot of lots) {
    if (remaining <= 0) break

    const consumed = Math.min(lot.quantity, remaining)

    const updated = await tx.inventoryLot.updateMany({
      where: {
        id: lot.id,
        quantity: { gte: consumed },
      },
      data: {
        quantity: { decrement: consumed },
      },
    })

    if (updated.count === 0) {
      throw new BusinessError("INSUFFICIENT_STOCK")
    }

    await tx.lotConsumption.create({
      data: {
        orderItemId,
        lotId: lot.id,
        quantity: consumed,
      },
    })

    remaining -= consumed
  }
}

// Devuelve al lote original las cantidades consumidas por una venta.
export const restoreLotConsumptions = async (
  tx: Tx,
  orderItemId: string
) => {
  const consumptions = await tx.lotConsumption.findMany({
    where: { orderItemId },
  })

  for (const consumption of consumptions) {
    await tx.inventoryLot.update({
      where: { id: consumption.lotId },
      data: {
        quantity: { increment: consumption.quantity },
      },
    })
  }

  await tx.lotConsumption.deleteMany({
    where: { orderItemId },
  })
}

export const addItemsToOpenOrder = async (
  orderId: string,
  restaurantId: string,
  tableId: string | null,
  items: NewItem[]
) => {
  const saved = await runTx(async (tx) => {
    await lockOpenOrder(tx, orderId)

    const saved = []

    for (const { productId, quantity } of items) {
      const product = await tx.product.findUnique({
        where: { id: productId },
      })

      if (!product) throw new BusinessError("PRODUCT_NOT_FOUND")

      if (product.restaurantId !== restaurantId) {
        throw new BusinessError("PRODUCT_FOREIGN")
      }

      const decremented = await tx.product.updateMany({
        where: {
          id: productId,
          stock: { gte: quantity },
        },
        data: {
          stock: { decrement: quantity },
        },
      })

      if (decremented.count === 0) {
        const current = await tx.product.findUnique({
          where: { id: productId },
          select: { stock: true },
        })

        throw new BusinessError("INSUFFICIENT_STOCK", {
          available: current?.stock ?? 0,
          productId,
          productName: product.name,
        })
      }

      const existing = await tx.orderItem.findFirst({
        where: { orderId, productId },
      })

      const orderItem = existing
        ? await tx.orderItem.update({
            where: { id: existing.id },
            data: {
              quantity: { increment: quantity },
            },
            include: { product: true },
          })
        : await tx.orderItem.create({
            data: {
              orderId,
              productId,
              quantity,
              unitPrice: product.price,
            },
            include: { product: true },
          })

      await consumeLotsForSale(
        tx,
        orderItem.id,
        productId,
        restaurantId,
        quantity
      )

      saved.push(orderItem)
    }

    const allItems = await tx.orderItem.findMany({
      where: { orderId },
    })

    const total = allItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0
    )

    await tx.order.update({
      where: { id: orderId },
      data: { total },
    })

    if (tableId) {
      await tx.table.update({
        where: { id: tableId },
        data: { status: "OCUPADA" },
      })
    }

    return saved
  }, TX)

  try {
    await refreshInventoryAlerts(restaurantId)
  } catch (error) {
    console.error("Error actualizando alertas después de la venta:", error)
  }

  return saved
}