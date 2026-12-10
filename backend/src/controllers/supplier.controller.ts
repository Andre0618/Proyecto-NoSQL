
import { Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { SupplierSchema } from "../lib/validators"
import { asyncHandler } from "../lib/asyncHandler"
import { HTTP } from "../lib/errors"
import { audit } from "../lib/audit"

export const getSuppliers = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.user?.restaurantId

  if (!restaurantId) {
    return res.status(401).json({ message: "Usuario no autenticado" })
  }

  const suppliers = await prisma.supplier.findMany({
    where: { restaurantId },
    orderBy: { name: "asc" },
  })

  return res.json(suppliers)
})

export const createSupplier = asyncHandler(async (req: Request, res: Response) => {
  const data = SupplierSchema.parse(req.body)
  const restaurantId = req.user?.restaurantId

  if (!restaurantId) {
    return res.status(401).json({ message: "Usuario no autenticado" })
  }

  const supplier = await prisma.supplier.create({
    data: {
      ...data,
      restaurantId,
    },
  })

  audit(req, "supplier.create", { supplierId: supplier.id })

  return res.status(HTTP.CREATED).json(supplier)
})
