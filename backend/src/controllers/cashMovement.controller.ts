import { Request, Response } from "express"
import { prisma, runTx } from "../lib/prisma"
import { CashMovementSchema } from "../lib/validators"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError, HTTP } from "../lib/errors"
import { getOpenPeriod, assertInOpenPeriod } from "../lib/period"
import { lockClose } from "../lib/locks"
import { invalidateFinance } from "../lib/financeCache"
import { audit } from "../lib/audit"

export const createCashMovement = asyncHandler(async (req: Request, res: Response) => {
  const data = CashMovementSchema.parse(req.body)

  const movement = await runTx(async (tx) => {
    // espera a un cierre en curso, y evita que dos clics registren dos bases de caja
    await lockClose(tx, data.restaurantId, "shared")

    if (data.type === "BASE_CAJA") {
      const { from } = await getOpenPeriod(data.restaurantId, tx)
      const existingBase = await tx.cashMovement.findFirst({
        where: { restaurantId: data.restaurantId, type: "BASE_CAJA", createdAt: { gt: from } },
      })
      if (existingBase) throw new BusinessError("DUPLICATE_BASE_CAJA")
    }

    return tx.cashMovement.create({
      data: {
        type: data.type,
        concept: data.concept,
        amount: data.amount,
        paymentMethod: data.paymentMethod ?? null,
        notes: data.notes ?? null,
        restaurantId: data.restaurantId,
      },
    })
  })

  await invalidateFinance(data.restaurantId)
  return res.status(HTTP.CREATED).json(movement)
})

export const getCashMovementsByRestaurant = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string
  const movements = await prisma.cashMovement.findMany({
    where: { restaurantId },
    orderBy: { createdAt: "desc" },
  })
  return res.json(movements)
})

export const deleteCashMovement = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string
  const restaurantId = req.user?.restaurantId as string

  await runTx(async (tx) => {
    await lockClose(tx, restaurantId, "shared")
    const movement = await tx.cashMovement.findUnique({ where: { id }, select: { createdAt: true } })
    if (!movement) throw new BusinessError("RESOURCE_NOT_FOUND")
    await assertInOpenPeriod(restaurantId, movement.createdAt, tx)
    await tx.cashMovement.delete({ where: { id } })
  })

  await invalidateFinance(restaurantId)
  audit(req, "cash.delete", { movementId: id })
  return res.json({ message: "Movimiento eliminado correctamente" })
})
