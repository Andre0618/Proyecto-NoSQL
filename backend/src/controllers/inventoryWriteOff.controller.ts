
import { Request, Response } from "express"
import { InventoryWriteOffSchema } from "../lib/validators"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError, HTTP } from "../lib/errors"
import { createInventoryWriteOff } from "../services/inventoryWriteOff.service"
import { prisma } from "../lib/prisma"
import { audit } from "../lib/audit"

export const createWriteOff = asyncHandler(async (req: Request, res: Response) => {
  const data = InventoryWriteOffSchema.parse(req.body)
  const restaurantId = req.user?.restaurantId

  if (!restaurantId) {
    throw new BusinessError("UNAUTHENTICATED")
  }

  const writeOff = await createInventoryWriteOff({
    ...data,
    restaurantId,
  })

  audit(req, "inventory.writeoff.create", {
    writeOffId: writeOff.id,
    productId: writeOff.productId,
    quantity: writeOff.quantity,
  })

  return res.status(HTTP.CREATED).json(writeOff)
})

export const getWriteOffs = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string

  const writeOffs = await prisma.inventoryWriteOff.findMany({
    where: { restaurantId },
    include: {
      product: true,
      lot: true,
    },
    orderBy: { createdAt: "desc" },
  })

  return res.json(writeOffs)
})
