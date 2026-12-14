import { test } from "node:test"
import assert from "node:assert/strict"

import { computeTotals, firstMoment, isEmptyPeriod, type PeriodData } from "./cashClose"
import { cashCloseReport, tipsByEmployee } from "./reports"

const at = (iso: string) => new Date(iso)

const period: PeriodData = {
  orders: [
    { total: 40_000, tip: 4_000, paymentMethod: "Efectivo", cashAmount: null, transferMethod: null, createdAt: at("2026-12-01T17:00:00Z"), closedAt: at("2026-12-01T18:00:00Z"), items: [{ quantity: 2 }] },
    { total: 30_000, tip: 3_000, paymentMethod: "Mixto", cashAmount: 10_000, transferMethod: "Nequi", createdAt: at("2026-12-01T19:00:00Z"), closedAt: at("2026-12-01T20:00:00Z"), items: [{ quantity: 1 }, { quantity: 3 }] },
  ],
  movements: [
    { type: "BASE_CAJA", amount: 50_000, paymentMethod: "Efectivo", createdAt: at("2026-12-01T12:00:00Z") },
    { type: "COMPRA", amount: 12_000, paymentMethod: "Efectivo", createdAt: at("2026-12-01T13:00:00Z") },
    { type: "GASTO", amount: 8_000, paymentMethod: "Nequi", createdAt: at("2026-12-01T14:00:00Z") },
  ],
  payments: [
    { salary: 20_000, tip: 5_000, paymentMethod: "Efectivo", createdAt: at("2026-12-01T21:00:00Z") },
    { salary: 15_000, tip: 0, paymentMethod: "Nequi", createdAt: at("2026-12-01T21:30:00Z") },
  ],
}

test("neto = ventas + base − gastos − compras − sueldos, sin propinas", () => {
  const t = computeTotals(period)
  assert.equal(t.ventas, 70_000)
  assert.equal(t.neto, 70_000 + 50_000 - 8_000 - 12_000 - 35_000)
  assert.equal(t.totalPropinas, 7_000)
  assert.equal(t.propinasEntregadas, 5_000)
  assert.equal(t.totalPlatos, 6)
})

test("el efectivo en caja solo cuenta lo que entró o salió en efectivo", () => {
  const t = computeTotals(period)
  assert.equal(t.efectivo, 50_000)
  assert.equal(t.nequi, 20_000)
  assert.equal(t.efectivoEnCaja, 50_000 + 50_000 - 12_000 - 0 - 20_000)
})

test("un periodo con solo un pago de propinas no está vacío, y el cierre toma la fecha del primer movimiento", () => {
  assert.equal(isEmptyPeriod({ orders: [], movements: [], payments: [] }), true)
  assert.equal(isEmptyPeriod({ orders: [], movements: [], payments: [period.payments[0]] }), false)
  assert.equal(firstMoment(period)?.toISOString(), "2026-12-01T12:00:00.000Z")
  assert.equal(firstMoment({ orders: [], movements: [], payments: [] }), null)
})

test("el reporte de cierres recupera las ventas a partir del neto guardado", () => {
  const t = computeTotals(period)
  const report = cashCloseReport([{
    id: "1", date: at("2026-12-01T05:00:00Z"), createdAt: at("2026-12-02T03:00:00Z"),
    totalIngresos: t.neto, totalOrdenes: t.totalOrdenes, totalPropinas: t.totalPropinas,
    propinasEntregadas: t.propinasEntregadas, baseCaja: t.baseCaja, totalCompras: t.totalCompras,
    totalGastos: t.totalGastos, totalPagosEmpleados: t.totalPagosEmpleados,
  }])
  assert.equal(report.rows[0].date, "2026-12-01")
  assert.equal(report.rows[0].ingresos, t.ventas)
  assert.equal(report.totals.neto, t.neto)
})

test("propinas por empleado: el rango filtra las columnas, el saldo cuenta todo", () => {
  const collected = [
    { userId: "ana", tip: 5_000, at: at("2026-11-01T15:00:00Z") }, // antes del rango
    { userId: "ana", tip: 3_000, at: at("2026-12-01T15:00:00Z") },
    { userId: "beto", tip: 2_000, at: at("2026-12-01T16:00:00Z") },
  ]
  const delivered = [{ userId: "ana", tip: 4_000, at: at("2026-12-01T22:00:00Z") }]
  const { rows, totals } = tipsByEmployee(
    collected, delivered, new Map([["ana", "Ana"]]),
    at("2026-12-01T05:00:00Z"), at("2026-12-02T05:00:00Z")
  )

  assert.deepEqual(rows[0], { userId: "ana", name: "Ana", cobradas: 3_000, entregadas: 4_000, pendientes: -1_000, saldo: 4_000 })
  assert.equal(rows[1].name, "Empleado eliminado")
  assert.deepEqual(totals, { cobradas: 5_000, entregadas: 4_000, pendientes: 1_000, saldo: 6_000 })
})
