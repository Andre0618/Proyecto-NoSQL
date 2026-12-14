import { sumPayments, type PaidOrder } from "./payments"

// Las cuentas de un periodo de caja. Son funciones puras (sin base de datos): el cierre del día, el dashboard,
// los reportes y las pruebas de rendimiento usan exactamente la misma fórmula.

export type PeriodOrder = PaidOrder & {
  tip: number | null
  createdAt: Date
  closedAt: Date | null
  items: Array<{ quantity: number }>
}

export type PeriodMovement = {
  type: "COMPRA" | "GASTO" | "BASE_CAJA"
  amount: number
  paymentMethod: string | null
  createdAt: Date
}

export type PeriodPayment = {
  salary: number
  tip: number
  paymentMethod: string
  createdAt: Date
}

export type PeriodData = {
  orders: PeriodOrder[]
  movements: PeriodMovement[]
  payments: PeriodPayment[]
}

export type PeriodTotals = {
  totalOrdenes: number
  totalPlatos: number
  ventas: number
  efectivo: number
  bancolombia: number
  nequi: number
  totalPropinas: number
  baseCaja: number
  totalGastos: number
  totalCompras: number
  gastosEfectivo: number
  comprasEfectivo: number
  totalPagosEmpleados: number
  propinasEntregadas: number
  sueldosEfectivo: number
  propinasEntregadasEfectivo: number
  // ventas + base − gastos − compras − sueldos; las propinas no son ingreso
  neto: number
  // base + ventas en efectivo − lo pagado en efectivo
  efectivoEnCaja: number
}

const sum = <T>(items: T[], pick: (item: T) => number) => items.reduce((s, i) => s + pick(i), 0)

export const computeTotals = ({ orders, movements, payments }: PeriodData): PeriodTotals => {
  const movement = (type: PeriodMovement["type"], method?: string) =>
    sum(movements.filter(m => m.type === type && (!method || m.paymentMethod === method)), m => m.amount)

  const inCash = payments.filter(p => p.paymentMethod === "Efectivo")
  const porMedio = sumPayments(orders)

  const ventas = sum(orders, o => o.total)
  const baseCaja = movement("BASE_CAJA")
  const totalGastos = movement("GASTO")
  const totalCompras = movement("COMPRA")
  const gastosEfectivo = movement("GASTO", "Efectivo")
  const comprasEfectivo = movement("COMPRA", "Efectivo")
  const totalPagosEmpleados = sum(payments, p => p.salary)
  const sueldosEfectivo = sum(inCash, p => p.salary)

  return {
    totalOrdenes: orders.length,
    totalPlatos: sum(orders, o => sum(o.items, i => i.quantity)),
    ventas,
    efectivo: porMedio.efectivo,
    bancolombia: porMedio.bancolombia,
    nequi: porMedio.nequi,
    totalPropinas: sum(orders, o => o.tip ?? 0),
    baseCaja,
    totalGastos,
    totalCompras,
    gastosEfectivo,
    comprasEfectivo,
    totalPagosEmpleados,
    propinasEntregadas: sum(payments, p => p.tip),
    sueldosEfectivo,
    propinasEntregadasEfectivo: sum(inCash, p => p.tip),
    neto: ventas + baseCaja - totalGastos - totalCompras - totalPagosEmpleados,
    efectivoEnCaja: baseCaja + porMedio.efectivo - comprasEfectivo - gastosEfectivo - sueldosEfectivo,
  }
}

export const isEmptyPeriod = ({ orders, movements, payments }: PeriodData): boolean =>
  orders.length === 0 && movements.length === 0 && payments.length === 0

// El primer movimiento del periodo: es la fecha con la que queda el cierre
export const firstMoment = ({ orders, movements, payments }: PeriodData): Date | null => {
  const moments = [
    ...orders.map(o => (o.closedAt ?? o.createdAt).getTime()),
    ...movements.map(m => m.createdAt.getTime()),
    ...payments.map(p => p.createdAt.getTime()),
  ]
  return moments.length ? new Date(moments.reduce((a, b) => Math.min(a, b))) : null
}
