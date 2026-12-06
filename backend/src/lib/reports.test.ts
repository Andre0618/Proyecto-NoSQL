import { test } from "node:test"
import assert from "node:assert/strict"
import {
  dayKey, dayRange, productsSold, salesByPaymentMethod, salesByEmployee, salesByTable, NO_TABLE,
  type SoldItem, type SoldOrder,
} from "./reports"

const order = (o: Partial<SoldOrder> & { id: string }): SoldOrder => ({
  total: 0, tip: 0, paymentMethod: "Efectivo", cashAmount: null, transferMethod: null, userId: "u1", tableId: "t1", platos: 1, ...o,
})

test("dayRange toma días calendario de Colombia (UTC-5) con el último día incluido", () => {
  const { start, end } = dayRange("2026-11-01", "2026-11-02")
  assert.equal(start.toISOString(), "2026-11-01T05:00:00.000Z")
  assert.equal(end.toISOString(), "2026-11-03T05:00:00.000Z")
})

test("dayKey agrupa por día de Colombia: una venta a las 11:58 p. m. no pasa al día siguiente", () => {
  assert.equal(dayKey(new Date("2026-11-02T04:58:00.000Z")), "2026-11-01")
  assert.equal(dayKey(new Date("2026-11-02T05:01:00.000Z")), "2026-11-02")
})

test("productsSold suma por categoría, por producto y por día", () => {
  const d1 = new Date("2026-11-01T18:00:00Z")
  const d2 = new Date("2026-11-02T18:00:00Z")
  const items: SoldItem[] = [
    { productId: "p1", productName: "Bandeja", categoryId: "c1", categoryName: "Platos", quantity: 2, unitPrice: 20000, soldAt: d1 },
    { productId: "p1", productName: "Bandeja", categoryId: "c1", categoryName: "Platos", quantity: 1, unitPrice: 20000, soldAt: d2 },
    { productId: "p2", productName: "Jugo",    categoryId: "c2", categoryName: "Bebidas", quantity: 3, unitPrice: 5000,  soldAt: d1 },
  ]
  const r = productsSold(items)
  assert.deepEqual(r.totals, { quantity: 6, revenue: 75000 })
  assert.equal(r.categories[0].categoryName, "Platos")
  assert.deepEqual(r.categories[0].products, [{ productId: "p1", productName: "Bandeja", quantity: 3, revenue: 60000 }])
  assert.deepEqual(r.byDay, [
    { date: "2026-11-01", quantity: 5, revenue: 55000 },
    { date: "2026-11-02", quantity: 1, revenue: 20000 },
  ])
})

test("productsSold sin ventas devuelve ceros", () => {
  assert.deepEqual(productsSold([]), { totals: { quantity: 0, revenue: 0 }, categories: [], byDay: [] })
})

test("salesByPaymentMethod reparte el pago mixto entre efectivo y la transferencia elegida", () => {
  const r = salesByPaymentMethod([
    order({ id: "a", total: 50000, tip: 5000, paymentMethod: "Efectivo" }),
    order({ id: "b", total: 40000, paymentMethod: "Mixto", cashAmount: 10000, transferMethod: "Nequi" }),
    order({ id: "c", total: 30000, paymentMethod: "Datafono" }),
  ])
  assert.deepEqual(r.totals, { orders: 3, sales: 120000, tips: 5000 })
  assert.deepEqual(r.byChannel, { efectivo: 60000, nequi: 30000, bancolombia: 30000 })
  const mixto = r.byMethod.find(m => m.method === "Mixto")
  assert.deepEqual(mixto, { method: "Mixto", orders: 1, sales: 40000, tips: 0 })
  // "Datafono" (nombre viejo) se cuenta como Bancolombia
  assert.ok(r.byMethod.some(m => m.method === "Bancolombia"))
  assert.ok(!r.byMethod.some(m => m.method === "Datafono"))
})

test("salesByEmployee ordena por ventas y calcula el ticket promedio", () => {
  const rows = salesByEmployee([
    order({ id: "1", total: 10000, userId: "u1", platos: 2 }),
    order({ id: "2", total: 30000, userId: "u2", platos: 3, tip: 3000 }),
    order({ id: "3", total: 20000, userId: "u2", platos: 1 }),
  ], new Map([["u1", "Ana"], ["u2", "Luis"]]))
  assert.equal(rows[0].label, "Luis")
  assert.deepEqual(
    { orders: rows[0].orders, sales: rows[0].sales, tips: rows[0].tips, platos: rows[0].platos, avgTicket: rows[0].avgTicket },
    { orders: 2, sales: 50000, tips: 3000, platos: 4, avgTicket: 25000 }
  )
  assert.equal(rows[1].label, "Ana")
})

test("salesByTable nombra mesas, órdenes sin mesa y mesas eliminadas", () => {
  const rows = salesByTable([
    order({ id: "1", total: 10000, tableId: "t1" }),
    order({ id: "2", total: 20000, tableId: null }),
    order({ id: "3", total: 5000, tableId: "t-borrada" }),
  ], new Map([["t1", 4]]))
  const labels = Object.fromEntries(rows.map(r => [r.key, r.label]))
  assert.equal(labels["t1"], "Mesa 4")
  assert.equal(labels[NO_TABLE], "Sin mesa")
  assert.equal(labels["t-borrada"], "Mesa eliminada")
})
