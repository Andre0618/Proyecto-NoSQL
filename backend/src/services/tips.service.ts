import { prisma } from "../lib/prisma"
import { tipsByEmployee } from "../lib/reports"

// Propinas cobradas (órdenes ya pagadas) y entregadas (pagos a empleados) de todo el historial guardado.
// `until` limita a lo que entra en un reporte que luego se puede reiniciar.
export const getTipsByEmployee = async (restaurantId: string, start: Date, end: Date, until?: Date) => {
  const orders = await prisma.order.findMany({
    where: {
      restaurantId,
      status: { in: ["CERRADA", "ARCHIVADA"] },
      tip: { gt: 0 },
      ...(until ? { createdAt: { lte: until } } : {}),
    },
    select: { userId: true, tip: true, createdAt: true, closedAt: true },
  })
  const payments = await prisma.employeePayment.findMany({
    where: { restaurantId, tip: { gt: 0 }, ...(until ? { createdAt: { lte: until } } : {}) },
    select: { userId: true, tip: true, createdAt: true },
  })
  const users = await prisma.user.findMany({ where: { restaurantId }, select: { id: true, name: true } })

  return tipsByEmployee(
    orders.map(o => ({ userId: o.userId, tip: o.tip, at: o.closedAt ?? o.createdAt })),
    payments.map(p => ({ userId: p.userId, tip: p.tip, at: p.createdAt })),
    new Map(users.map(u => [u.id, u.name])),
    start,
    end
  )
}
