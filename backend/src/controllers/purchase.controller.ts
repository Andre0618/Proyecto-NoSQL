import { Request, Response } from "express"
import { prisma, runTx } from "../lib/prisma"
import { lockClose } from "../lib/locks"
import { invalidateFinance } from "../lib/financeCache"
import { PurchaseSchema } from "../lib/validators"
import { asyncHandler } from "../lib/asyncHandler"
import { HTTP } from "../lib/errors"
import { audit } from "../lib/audit"
import { refreshInventoryAlerts } from "../services/inventoryAlerts.service"

export const getPurchases = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.user?.restaurantId

  if (!restaurantId) {
    return res.status(401).json({ message: "Usuario no autenticado" })
  }

  const purchases = await prisma.purchase.findMany({
    where: { restaurantId },
    include: {
      supplier: true,
      items: {
        include: { product: true },
      },
    },
    orderBy: { createdAt: "desc" },
  })

  return res.json(purchases)
})

export const createPurchase = asyncHandler(async (req: Request, res: Response) => {
  const data = PurchaseSchema.parse(req.body)
  const restaurantId = req.user?.restaurantId

  if (!restaurantId) {
    return res.status(401).json({ message: "Usuario no autenticado" })
  }

  // Verificar que el proveedor pertenezca al restaurante
  const supplier = await prisma.supplier.findFirst({
    where: {
      id: data.supplierId,
      restaurantId,
    },
  })

  if (!supplier) {
    return res.status(404).json({ message: "Proveedor no encontrado" })
  }

  // Verificar que todos los productos pertenezcan al restaurante
  const productIds = [...new Set(data.items.map(item => item.productId))]

  const products = await prisma.product.findMany({
    where: {
      id: { in: productIds },
      restaurantId,
    },
  })

  if (products.length !== productIds.length) {
    return res.status(400).json({
      message: "Uno o más productos no pertenecen a este restaurante",
    })
  }

  const total = data.items.reduce(
    (sum, item) => sum + item.quantity * item.unitCost,
    0
  )

  const purchase = await runTx(async (tx) => {
    // la compra sale de la caja: espera a un cierre en curso
    await lockClose(tx, restaurantId, "shared")

    const newPurchase = await tx.purchase.create({
      data: {
        supplierId: data.supplierId,
        restaurantId,
        total,
        paymentMethod: data.paymentMethod ?? null,
        notes: data.notes ?? null,
      },
    })

    for (const item of data.items) {
      const subtotal = item.quantity * item.unitCost

      await tx.purchaseItem.create({
        data: {
          purchaseId: newPurchase.id,
          productId: item.productId,
          quantity: item.quantity,
          unitCost: item.unitCost,
          subtotal,
        },
      })

      await tx.product.update({
        where: { id: item.productId },
        data: {
          stock: { increment: item.quantity },
          costPrice: item.unitCost,
        },
      })

      await tx.inventoryLot.create({
        data: {
          productId: item.productId,
          restaurantId,
          purchaseId: newPurchase.id,
          initialQuantity: item.quantity,
          quantity: item.quantity,
          expirationDate: item.expirationDate
            ? new Date(item.expirationDate)
            : null,
        },
      })
    }

    await tx.cashMovement.create({
      data: {
        type: "COMPRA",
        concept: `Compra a ${supplier.name}`,
        amount: total,
        paymentMethod: data.paymentMethod ?? null,
        notes: data.notes ?? null,
        restaurantId,
      },
    })

    return tx.purchase.findUniqueOrThrow({
      where: { id: newPurchase.id },
      include: {
        supplier: true,
        items: {
          include: { product: true },
        },
      },
    })
  })

    try {
    await refreshInventoryAlerts(restaurantId)
  } catch (error) {
    console.error(
      "[inventory] No se pudieron actualizar las alertas después de la compra:",
      error
    )
  }

  await invalidateFinance(restaurantId)

  audit(req, "purchase.create", {
    purchaseId: purchase.id,
    total,
  })

  return res.status(HTTP.CREATED).json(purchase)
})