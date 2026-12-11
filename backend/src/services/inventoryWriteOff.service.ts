
import { runTx, type Tx } from "../lib/prisma"
import { BusinessError } from "../lib/errors"
import { refreshInventoryAlerts } from "./inventoryAlerts.service"

export const TX = { timeout: 20_000, maxWait: 10_000 }

export type NewWriteOff = {
  productId: string
  restaurantId: string
  lotId?: string | null
  quantity: number
  reason: string
  notes?: string | null
}

export const createInventoryWriteOff = async (data: NewWriteOff) => {
  const writeOff = await runTx(async (tx: Tx) => {
    const product = await tx.product.findUnique({
      where: { id: data.productId },
    })

    if (!product || product.restaurantId !== data.restaurantId) {
      throw new BusinessError("PRODUCT_NOT_FOUND")
    }

    if (product.stock < data.quantity) {
      throw new BusinessError("INSUFFICIENT_STOCK", {
        available: product.stock,
        productId: product.id,
        productName: product.name,
      })
    }

    const lots = await tx.inventoryLot.findMany({
      where: {
        productId: data.productId,
        restaurantId: data.restaurantId,
        quantity: { gt: 0 },
      },
      select: { id: true },
    })

    if (!data.lotId && lots.length > 0) {
      throw new BusinessError("FORBIDDEN")
    }

    if (data.lotId) {
      const lot = await tx.inventoryLot.findFirst({
        where: {
          id: data.lotId,
          productId: data.productId,
          restaurantId: data.restaurantId,
        },
      })

      if (!lot) throw new BusinessError("FORBIDDEN")

      const updatedLot = await tx.inventoryLot.updateMany({
        where: {
          id: lot.id,
          quantity: { gte: data.quantity },
        },
        data: {
          quantity: { decrement: data.quantity },
        },
      })

      if (updatedLot.count === 0) {
        throw new BusinessError("INSUFFICIENT_STOCK")
      }
    }

    const updatedProduct = await tx.product.updateMany({
      where: {
        id: product.id,
        stock: { gte: data.quantity },
      },
      data: {
        stock: { decrement: data.quantity },
      },
    })

    if (updatedProduct.count === 0) {
      throw new BusinessError("INSUFFICIENT_STOCK")
    }

    return tx.inventoryWriteOff.create({
      data: {
        productId: data.productId,
        restaurantId: data.restaurantId,
        lotId: data.lotId ?? null,
        quantity: data.quantity,
        reason: data.reason,
        notes: data.notes ?? null,
      },
    })
  }, TX)

  // Actualizar alertas después de confirmar la baja.
  try {
    await refreshInventoryAlerts(data.restaurantId)
  } catch (error) {
    console.error("[inventory] No se pudieron actualizar las alertas:", error)
  }

  return writeOff
}
