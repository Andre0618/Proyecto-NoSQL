import { Request, Response } from "express"
import { prisma, runTx } from "../lib/prisma"
import { lockClose } from "../lib/locks"
import { invalidateFinance } from "../lib/financeCache"
import { EmployeePaymentSchema } from "../lib/validators"
import { getOpenPeriod, assertInOpenPeriod } from "../lib/period"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError, HTTP } from "../lib/errors"
import { audit } from "../lib/audit"

export const createEmployeePayment = asyncHandler(async (req: Request, res: Response) => {
  const data = EmployeePaymentSchema.parse(req.body)

  const targetUser = await prisma.user.findUnique({
    where: { id: data.userId },
    select: { restaurantId: true },
  })
  if (!targetUser || targetUser.restaurantId !== data.restaurantId) {
    throw new BusinessError("FORBIDDEN")
  }

  const payment = await runTx(async (tx) => {
    // espera a un cierre en curso, así el pago cae completo en un periodo o en el siguiente
    await lockClose(tx, data.restaurantId, "shared")
    return tx.employeePayment.create({
      data: {
        userId: data.userId,
        restaurantId: data.restaurantId,
        salary: data.salary,
        tip: data.tip ?? 0,
        paymentMethod: data.paymentMethod,
        notes: data.notes ?? null,
      },
      include: { user: { select: { name: true, role: true } } },
    })
  })
  await invalidateFinance(data.restaurantId)
  return res.status(HTTP.CREATED).json(payment)
})

export const getPeriodPayments = asyncHandler(async (req: Request, res: Response) => {
  const restaurantId = req.params.restaurantId as string
  const { from } = await getOpenPeriod(restaurantId)
  const payments = await prisma.employeePayment.findMany({
    where: { restaurantId, createdAt: { gt: from } },
    include: { user: { select: { name: true, role: true } } },
    orderBy: { createdAt: "asc" },
  })
  return res.json(payments)
})

export const deleteEmployeePayment = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string
  const payment = await prisma.employeePayment.findUnique({
    where: { id },
    select: { restaurantId: true, createdAt: true },
  })
  if (!payment) throw new BusinessError("RESOURCE_NOT_FOUND")
  if (payment.restaurantId !== req.user?.restaurantId) {
    throw new BusinessError("FORBIDDEN")
  }
  await runTx(async (tx) => {
    await lockClose(tx, payment.restaurantId, "shared")
    await assertInOpenPeriod(payment.restaurantId, payment.createdAt, tx)
    await tx.employeePayment.delete({ where: { id } })
  })
  await invalidateFinance(payment.restaurantId)
  audit(req, "payment.delete", { paymentId: id })
  return res.json({ message: "Pago eliminado" })
})
