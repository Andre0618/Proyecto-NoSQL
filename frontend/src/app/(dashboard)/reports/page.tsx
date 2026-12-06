"use client"

import { useCallback, useEffect, useState } from "react"

import api from "@/lib/axios"
import { useCurrentUser } from "@/lib/auth"
import { apiMessage } from "@/lib/errors"
import { cop, dayKey } from "@/lib/format"
import { cn } from "@/lib/utils"
import type {
  Category, PaymentMethodReport, ProductsSoldReport, SalesGroupReport, SalesGroup,
} from "@/types/api"
import TopBar from "@/components/ui/layout/TopBar"
import { Field, Input, Select } from "@/components/ui/input"
import { useToast } from "@/components/ui/toast"

type Tab = "products" | "payments" | "employees" | "tables"

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "products",  label: "Productos" },
  { id: "payments",  label: "Medios de pago" },
  { id: "employees", label: "Por empleado" },
  { id: "tables",    label: "Por mesa" },
]

const ENDPOINT: Record<Tab, string> = {
  products:  "products-sold",
  payments:  "payment-methods",
  employees: "by-employee",
  tables:    "by-table",
}

const daysAgo = (n: number) => dayKey(new Date(Date.now() - n * 24 * 60 * 60 * 1000))

const th = "px-4 py-2 text-left text-sm font-semibold text-soft"
const td = "px-4 py-2.5 tnum"

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface px-4 py-3">
      <p className="text-sm text-soft">{label}</p>
      <p className="font-display text-xl font-bold tnum">{value}</p>
    </div>
  )
}

function GroupTable({ rows, first }: { rows: SalesGroup[]; first: string }) {
  if (rows.length === 0) return <p className="px-6 py-12 text-center text-soft">No hay ventas en este rango.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px]">
        <thead><tr className="border-b border-line">
          <th className={th}>{first}</th>
          <th className={cn(th, "text-right")}>Órdenes</th>
          <th className={cn(th, "text-right")}>Platos</th>
          <th className={cn(th, "text-right")}>Ventas</th>
          <th className={cn(th, "text-right")}>Ticket prom.</th>
          <th className={cn(th, "text-right")}>Propinas</th>
        </tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.key} className="border-t border-line first:border-0">
              <td className="px-4 py-2.5 font-semibold">{r.label}</td>
              <td className={cn(td, "text-right")}>{r.orders}</td>
              <td className={cn(td, "text-right")}>{r.platos}</td>
              <td className={cn(td, "text-right font-semibold")}>{cop(r.sales)}</td>
              <td className={cn(td, "text-right")}>{cop(r.avgTicket)}</td>
              <td className={cn(td, "text-right text-soft")}>{cop(r.tips)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ReportsPage() {
  const toast = useToast()
  const { restaurantId } = useCurrentUser()

  const [tab, setTab] = useState<Tab>("products")
  const [from, setFrom] = useState(() => daysAgo(6))
  const [to, setTo] = useState(() => daysAgo(0))
  const [categoryId, setCategoryId] = useState("")
  const [categories, setCategories] = useState<Category[]>([])

  const [loading, setLoading] = useState(true)
  const [products, setProducts] = useState<ProductsSoldReport | null>(null)
  const [payments, setPayments] = useState<PaymentMethodReport | null>(null)
  const [group, setGroup] = useState<SalesGroupReport | null>(null)

  useEffect(() => {
    if (!restaurantId) return
    api.get(`/categories/${restaurantId}`).then(r => setCategories(r.data)).catch(() => {})
  }, [restaurantId])

  const load = useCallback(async () => {
    if (!restaurantId || !from || !to) return
    setLoading(true)
    try {
      const params = { from, to, ...(tab === "products" && categoryId ? { categoryId } : {}) }
      const res = await api.get(`/reports/${ENDPOINT[tab]}/${restaurantId}`, { params })
      if (tab === "products") setProducts(res.data)
      else if (tab === "payments") setPayments(res.data)
      else setGroup(res.data)
    } catch (err) {
      toast.error(apiMessage(err, "No se pudo cargar el reporte."))
    } finally {
      setLoading(false)
    }
  }, [restaurantId, from, to, tab, categoryId, toast])

  useEffect(() => { load() }, [load])

  return (
    <>
      <TopBar title="Reportes" />

      <div className="flex-1 overflow-y-auto px-4 pb-10 pt-2 md:px-7">
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Desde"><Input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></Field>
          <Field label="Hasta"><Input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></Field>
          {tab === "products" && (
            <Field label="Categoría" className="col-span-2">
              <Select value={categoryId} onChange={e => setCategoryId(e.target.value)}>
                <option value="">Todas</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          )}
        </div>

        <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto">
          {TABS.map(t => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "h-10 shrink-0 rounded-md px-4 text-[15px] font-semibold transition-colors",
                tab === t.id ? "bg-brand/15 text-brand" : "text-soft hover:bg-surface-2 hover:text-ink"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-md bg-surface-2/50" />)}
          </div>
        ) : tab === "products" && products ? (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3">
              <Stat label="Unidades vendidas" value={String(products.totals.quantity)} />
              <Stat label="Ventas" value={cop(products.totals.revenue)} />
            </div>
            {products.categories.length === 0 ? (
              <p className="rounded-lg bg-surface px-6 py-12 text-center text-soft">No hay ventas en este rango.</p>
            ) : (
              <div className="flex flex-col gap-4">
                {products.categories.map(c => (
                  <section key={c.categoryId} className="overflow-hidden rounded-lg bg-surface">
                    <header className="flex items-center justify-between bg-surface-2/50 px-4 py-2.5">
                      <h2 className="font-display font-bold">{c.categoryName}</h2>
                      <p className="text-sm text-soft tnum">{c.quantity} uds · <span className="font-semibold text-ink">{cop(c.revenue)}</span></p>
                    </header>
                    <ul>
                      {c.products.map(p => (
                        <li key={p.productId} className="flex items-center justify-between border-t border-line px-4 py-2.5 first:border-0">
                          <span className="min-w-0 truncate">{p.productName}</span>
                          <span className="shrink-0 pl-3 text-right tnum"><span className="text-soft">{p.quantity} uds · </span>{cop(p.revenue)}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
                <section className="overflow-hidden rounded-lg bg-surface">
                  <header className="bg-surface-2/50 px-4 py-2.5"><h2 className="font-display font-bold">Por día</h2></header>
                  <ul>
                    {products.byDay.map(d => (
                      <li key={d.date} className="flex items-center justify-between border-t border-line px-4 py-2.5 first:border-0">
                        <span className="tnum">{d.date}</span>
                        <span className="tnum"><span className="text-soft">{d.quantity} uds · </span>{cop(d.revenue)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}
          </>
        ) : tab === "payments" && payments ? (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Órdenes" value={String(payments.totals.orders)} />
              <Stat label="Ventas" value={cop(payments.totals.sales)} />
              <Stat label="Propinas" value={cop(payments.totals.tips)} />
              <Stat label="Efectivo recibido" value={cop(payments.byChannel.efectivo)} />
            </div>
            <section className="mb-4 overflow-x-auto rounded-lg bg-surface">
              <table className="w-full min-w-[420px]">
                <thead><tr className="border-b border-line">
                  <th className={th}>Cómo se cobró</th>
                  <th className={cn(th, "text-right")}>Órdenes</th>
                  <th className={cn(th, "text-right")}>Ventas</th>
                  <th className={cn(th, "text-right")}>Propinas</th>
                </tr></thead>
                <tbody>
                  {payments.byMethod.length === 0 && (
                    <tr><td colSpan={4} className="px-6 py-12 text-center text-soft">No hay ventas en este rango.</td></tr>
                  )}
                  {payments.byMethod.map(m => (
                    <tr key={m.method} className="border-t border-line first:border-0">
                      <td className="px-4 py-2.5 font-semibold">{m.method}</td>
                      <td className={cn(td, "text-right")}>{m.orders}</td>
                      <td className={cn(td, "text-right font-semibold")}>{cop(m.sales)}</td>
                      <td className={cn(td, "text-right text-soft")}>{cop(m.tips)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <p className="mb-2 text-sm text-soft">Por dónde entró el dinero (el pago mixto ya repartido)</p>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Efectivo" value={cop(payments.byChannel.efectivo)} />
              <Stat label="Nequi" value={cop(payments.byChannel.nequi)} />
              <Stat label="Bancolombia" value={cop(payments.byChannel.bancolombia)} />
            </div>
          </>
        ) : (tab === "employees" || tab === "tables") && group ? (
          <section className="rounded-lg bg-surface">
            <GroupTable rows={group.rows} first={tab === "employees" ? "Empleado" : "Mesa"} />
          </section>
        ) : null}
      </div>
    </>
  )
}
