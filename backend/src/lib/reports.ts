import { splitPayment, type PaidOrder } from "./payments"

// Cálculo de los reportes de ventas. Son funciones puras (sin base de datos) para poder probarlas una por una;
// los controladores solo consultan y se las pasan. Los montos de venta NO incluyen la propina: va aparte.

const TZ = "America/Bogota"
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })

// AAAA-MM-DD en hora de Colombia
export const dayKey = (d: Date): string => dayFmt.format(d)

// Rango [from, to) en UTC a partir de días calendario de Colombia; `to` se incluye completo
export const dayRange = (from: string, to: string) => {
  const start = new Date(`${from}T00:00:00-05:00`)
  const end = new Date(new Date(`${to}T00:00:00-05:00`).getTime() + 24 * 60 * 60 * 1000)
  return { start, end }
}

export const MAX_RANGE_DAYS = 366

// ---------- 1. Productos vendidos por fechas y categorías ----------

export type SoldItem = {
  productId: string
  productName: string
  categoryId: string
  categoryName: string
  quantity: number
  unitPrice: number
  soldAt: Date
}

export type ProductsSoldReport = {
  totals: { quantity: number; revenue: number }
  categories: Array<{
    categoryId: string
    categoryName: string
    quantity: number
    revenue: number
    products: Array<{ productId: string; productName: string; quantity: number; revenue: number }>
  }>
  byDay: Array<{ date: string; quantity: number; revenue: number }>
}

export const productsSold = (items: SoldItem[]): ProductsSoldReport => {
  const cats = new Map<string, ProductsSoldReport["categories"][number]>()
  const days = new Map<string, { quantity: number; revenue: number }>()
  let quantity = 0
  let revenue = 0

  for (const i of items) {
    const amount = i.unitPrice * i.quantity
    quantity += i.quantity
    revenue += amount

    let cat = cats.get(i.categoryId)
    if (!cat) cats.set(i.categoryId, cat = { categoryId: i.categoryId, categoryName: i.categoryName, quantity: 0, revenue: 0, products: [] })
    cat.quantity += i.quantity
    cat.revenue += amount
    const prod = cat.products.find(p => p.productId === i.productId)
    if (prod) { prod.quantity += i.quantity; prod.revenue += amount }
    else cat.products.push({ productId: i.productId, productName: i.productName, quantity: i.quantity, revenue: amount })

    const key = dayKey(i.soldAt)
    const d = days.get(key) ?? { quantity: 0, revenue: 0 }
    d.quantity += i.quantity
    d.revenue += amount
    days.set(key, d)
  }

  const categories = [...cats.values()].sort((a, b) => b.revenue - a.revenue)
  for (const c of categories) c.products.sort((a, b) => b.quantity - a.quantity || a.productName.localeCompare(b.productName))

  return {
    totals: { quantity, revenue },
    categories,
    byDay: [...days].map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date)),
  }
}

// ---------- 2. Ventas por método de pago ----------

export type SoldOrder = PaidOrder & {
  id: string
  tip: number | null
  userId: string
  tableId: string | null
  platos: number
}

// "Datafono" era el nombre anterior de Bancolombia; las órdenes viejas lo conservan
const normalizeMethod = (m: string | null): string => (m === "Datafono" ? "Bancolombia" : m ?? "Sin definir")

export type PaymentMethodReport = {
  totals: { orders: number; sales: number; tips: number }
  // por cómo se cobró la orden (un pago mixto cuenta como "Mixto")
  byMethod: Array<{ method: string; orders: number; sales: number; tips: number }>
  // por dónde entró realmente el dinero (el mixto ya repartido entre efectivo y transferencia)
  byChannel: { efectivo: number; nequi: number; bancolombia: number }
}

export const salesByPaymentMethod = (orders: SoldOrder[]): PaymentMethodReport => {
  const methods = new Map<string, { method: string; orders: number; sales: number; tips: number }>()
  const byChannel = { efectivo: 0, nequi: 0, bancolombia: 0 }
  let sales = 0
  let tips = 0

  for (const o of orders) {
    const tip = o.tip ?? 0
    sales += o.total
    tips += tip

    const name = normalizeMethod(o.paymentMethod)
    const row = methods.get(name) ?? { method: name, orders: 0, sales: 0, tips: 0 }
    row.orders += 1
    row.sales += o.total
    row.tips += tip
    methods.set(name, row)

    const p = splitPayment(o)
    byChannel.efectivo += p.efectivo
    byChannel.nequi += p.nequi
    byChannel.bancolombia += p.bancolombia
  }

  return {
    totals: { orders: orders.length, sales, tips },
    byMethod: [...methods.values()].sort((a, b) => b.sales - a.sales),
    byChannel,
  }
}

// ---------- 3. Ventas por empleado y por mesa ----------

export type SalesGroup = {
  key: string
  label: string
  orders: number
  sales: number
  tips: number
  platos: number
  avgTicket: number
}

const group = (orders: SoldOrder[], keyOf: (o: SoldOrder) => string, labelOf: (key: string) => string): SalesGroup[] => {
  const map = new Map<string, SalesGroup>()
  for (const o of orders) {
    const key = keyOf(o)
    const row = map.get(key) ?? { key, label: labelOf(key), orders: 0, sales: 0, tips: 0, platos: 0, avgTicket: 0 }
    row.orders += 1
    row.sales += o.total
    row.tips += o.tip ?? 0
    row.platos += o.platos
    map.set(key, row)
  }
  const rows = [...map.values()]
  for (const r of rows) r.avgTicket = r.orders ? Math.round(r.sales / r.orders) : 0
  return rows.sort((a, b) => b.sales - a.sales || a.label.localeCompare(b.label))
}

export const salesByEmployee = (orders: SoldOrder[], names: Map<string, string>) =>
  group(orders, o => o.userId, k => names.get(k) ?? "Empleado eliminado")

export const NO_TABLE = "sin-mesa"

export const salesByTable = (orders: SoldOrder[], numbers: Map<string, number>) =>
  group(
    orders,
    o => o.tableId ?? NO_TABLE,
    k => (numbers.has(k) ? `Mesa ${numbers.get(k)}` : k === NO_TABLE ? "Sin mesa" : "Mesa eliminada")
  )

// ---------- 4. Cierres de caja ----------

export type ClosedSummary = {
  id: string
  date: Date
  createdAt: Date
  totalIngresos: number // neto
  totalOrdenes: number
  totalPropinas: number
  propinasEntregadas: number
  baseCaja: number
  totalCompras: number
  totalGastos: number
  totalPagosEmpleados: number
}

export type CashCloseAmounts = {
  ordenes: number
  ingresos: number
  baseCaja: number
  compras: number
  gastos: number
  sueldos: number
  neto: number
  propinasCobradas: number
  propinasEntregadas: number
}

export const cashCloseReport = (summaries: ClosedSummary[]) => {
  const rows = summaries.map(s => ({
    id: s.id,
    date: dayKey(s.date),
    closedAt: s.createdAt,
    ordenes: s.totalOrdenes,
    // el resumen guarda el neto; las ventas salen de deshacer la cuenta
    ingresos: s.totalIngresos - s.baseCaja + s.totalGastos + s.totalCompras + s.totalPagosEmpleados,
    baseCaja: s.baseCaja,
    compras: s.totalCompras,
    gastos: s.totalGastos,
    sueldos: s.totalPagosEmpleados,
    neto: s.totalIngresos,
    propinasCobradas: s.totalPropinas,
    propinasEntregadas: s.propinasEntregadas,
  }))

  const totals: CashCloseAmounts = {
    ordenes: 0, ingresos: 0, baseCaja: 0, compras: 0, gastos: 0, sueldos: 0, neto: 0,
    propinasCobradas: 0, propinasEntregadas: 0,
  }
  for (const row of rows) {
    for (const key of Object.keys(totals) as Array<keyof CashCloseAmounts>) totals[key] += row[key]
  }

  return { rows, totals }
}

// ---------- 5. Propinas por empleado ----------

export type TipEntry = { userId: string; tip: number; at: Date }

export type TipRow = {
  userId: string
  name: string
  cobradas: number
  entregadas: number
  // cobradas − entregadas dentro del rango; negativo = en el rango se entregó más de lo cobrado
  pendientes: number
  // lo que se le debe hoy contando todo el historial guardado
  saldo: number
}

// `collected` son las propinas de las órdenes que atendió cada persona; `delivered`, las que se le pagaron.
// Se pasa todo el historial: el rango solo decide qué entra en las columnas del periodo.
export const tipsByEmployee = (
  collected: TipEntry[],
  delivered: TipEntry[],
  names: Map<string, string>,
  start: Date,
  end: Date
) => {
  const map = new Map<string, TipRow>()
  const rowOf = (userId: string) => {
    let row = map.get(userId)
    if (!row) map.set(userId, row = { userId, name: names.get(userId) ?? "Empleado eliminado", cobradas: 0, entregadas: 0, pendientes: 0, saldo: 0 })
    return row
  }
  const inRange = (at: Date) => at >= start && at < end

  for (const c of collected) {
    const row = rowOf(c.userId)
    row.saldo += c.tip
    if (inRange(c.at)) row.cobradas += c.tip
  }
  for (const d of delivered) {
    const row = rowOf(d.userId)
    row.saldo -= d.tip
    if (inRange(d.at)) row.entregadas += d.tip
  }

  const rows = [...map.values()]
    .map(r => ({ ...r, pendientes: r.cobradas - r.entregadas }))
    .filter(r => r.cobradas || r.entregadas || r.saldo)
    .sort((a, b) => b.saldo - a.saldo || a.name.localeCompare(b.name))

  const totals = rows.reduce(
    (t, r) => ({
      cobradas: t.cobradas + r.cobradas,
      entregadas: t.entregadas + r.entregadas,
      pendientes: t.pendientes + r.pendientes,
      saldo: t.saldo + r.saldo,
    }),
    { cobradas: 0, entregadas: 0, pendientes: 0, saldo: 0 }
  )

  return { rows, totals }
}
