"use client"

import { useCallback, useEffect, useState } from "react"

import api from "@/lib/axios"
import { useCurrentUser } from "@/lib/auth"
import { apiMessage } from "@/lib/errors"
import { cop, dayKey } from "@/lib/format"
import { cn } from "@/lib/utils"
import type {
  Category, PaymentMethodReport, ProductsSoldReport, SalesGroupReport, SalesGroup,
  CashCloseReport, TipsReport,
} from "@/types/api"
import { CashCloseView, TipsView } from "@/components/reports/FinanceReports"
import TopBar from "@/components/ui/layout/TopBar"
import { Field, Input, Select } from "@/components/ui/input"
import { useToast } from "@/components/ui/toast"

type InventoryItem = {
  id: string
  name: string
  category: string
  unit: string
  stock: number
  minStock: number
  costPrice: number
  status: "AGOTADO" | "STOCK_BAJO" | "NORMAL"
}

type InventoryReport = {
  totalProducts: number
  lowStock: number
  outOfStock: number
  items: InventoryItem[]
}

type InventoryCostReport = {
  totalInventoryCost: number
  totalProducts: number
  items: {
    id: string
    name: string
    unit: string
    quantity: number
    unitCost: number
    totalCost: number
  }[]
}

type ExpirationReport = {
  days: number
  totalExpiringLots: number
  totalWriteOffs: number
  expiringLots: {
    lotId: string
    productId: string
    productName: string
    unit: string
    quantity: number
    expirationDate: string
    daysRemaining: number
  }[]
  writeOffs: {
    id: string
    quantity: number
    reason: string
    notes: string | null
    createdAt: string
    product: {
      id: string
      name: string
      unit: string
    }
    lotId: string | null
  }[]
}

type InventoryAlerts = {
  stockAlerts: {
    productId: string
    productName: string
    stock: number
    minStock: number
    unit: string
    status: string
  }[]
  expirationAlerts: {
    lotId: string
    productId: string
    productName: string
    quantity: number
    unit: string
    expirationDate: string
    daysRemaining: number
  }[]
}

type Tab =
  | "products"
  | "payments"
  | "employees"
  | "tables"
  | "inventory"
  | "inventoryCost"
  | "expiration"
  | "alerts"
  | "cashClose"
  | "tips"

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "products",  label: "Productos" },
  { id: "payments",  label: "Medios de pago" },
  { id: "employees", label: "Por empleado" },
  { id: "tables",    label: "Por mesa" },
  { id: "cashClose", label: "Cierres de caja" },
  { id: "tips",      label: "Propinas" },
  { id: "inventory", label: "Inventario actual" },
  { id: "inventoryCost", label: "Costo inventario" },
  { id: "expiration", label: "Vencimientos y bajas" },
  { id: "alerts", label: "Alertas" },
]

const ENDPOINT: Record<Tab, string> = {
  products: "products-sold",
  payments: "payment-methods",
  employees: "by-employee",
  tables: "by-table",
  inventory: "inventory",
  inventoryCost: "inventory-cost",
  expiration: "expiration-writeoffs",
  alerts: "inventory-alerts",
  cashClose: "cash-close",
  tips: "tips",
}

// los que se filtran por rango de fechas
const RANGE_TABS: Tab[] = ["products", "payments", "employees", "tables", "cashClose", "tips"]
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

  const [inventory, setInventory] =
    useState<InventoryReport | null>(null)

  const [inventoryCost, setInventoryCost] =
    useState<InventoryCostReport | null>(null)

  const [expiration, setExpiration] =
    useState<ExpirationReport | null>(null)

  const [alerts, setAlerts] =
    useState<InventoryAlerts | null>(null)

  const [expirationDays, setExpirationDays] = useState(7)

  const [cashClose, setCashClose] = useState<CashCloseReport | null>(null)
  const [tips, setTips] = useState<TipsReport | null>(null)

  useEffect(() => {
    if (!restaurantId) return
    api.get(`/categories/${restaurantId}`).then(r => setCategories(r.data)).catch(() => {})
  }, [restaurantId])

  
const load = useCallback(async () => {
  if (!restaurantId) return

  if (
    RANGE_TABS.includes(tab) &&
    (!from || !to)
  ) return

  setLoading(true)

  try {
    const params: Record<string, string> = {}

    // Parámetros para reportes de ventas
    if (RANGE_TABS.includes(tab)) {
      params.from = from
      params.to = to
    }

    // Filtro por categoría en productos vendidos
    if (tab === "products" && categoryId) {
      params.categoryId = categoryId
    }

    // Días de anticipación para vencimientos
    if (tab === "expiration") {
      params.days = String(expirationDays)
    }

    const res = await api.get(
      `/reports/${ENDPOINT[tab]}/${restaurantId}`,
      { params }
    )

    // Reportes de ventas
    if (tab === "products") {
      setProducts(res.data)
    } else if (tab === "payments") {
      setPayments(res.data)
    } else if (tab === "employees" || tab === "tables") {
      setGroup(res.data)
    }

    // Reportes de inventario
    else if (tab === "inventory") {
      setInventory(res.data)
    } else if (tab === "inventoryCost") {
      setInventoryCost(res.data)
    } else if (tab === "expiration") {
      setExpiration(res.data)
    } else if (tab === "alerts") {
      setAlerts(res.data)
    } else if (tab === "cashClose") {
      setCashClose(res.data)
    } else if (tab === "tips") {
      setTips(res.data)
    }

  } catch (err) {
    toast.error(apiMessage(err, "No se pudo cargar el reporte."))
  } finally {
    setLoading(false)
  }
}, [
  restaurantId,
  from,
  to,
  tab,
  categoryId,
  expirationDays,
  toast
])

useEffect(() => {
  load()
}, [load])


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
          {tab === "expiration" && (
            <Field label="Próximos a vencer" className="col-span-2">
              <Select
                value={String(expirationDays)}
                onChange={e => setExpirationDays(Number(e.target.value))}
              >
                <option value="7">Próximos 7 días</option>
                <option value="15">Próximos 15 días</option>
                <option value="30">Próximos 30 días</option>
                <option value="60">Próximos 60 días</option>
                <option value="90">Próximos 90 días</option>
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
    <GroupTable
      rows={group.rows}
      first={tab === "employees" ? "Empleado" : "Mesa"}
    />
  </section>

) : tab === "inventory" && inventory ? (
  <>
    <div className="mb-4 grid grid-cols-3 gap-3">
      <Stat label="Productos" value={String(inventory.totalProducts)} />
      <Stat label="Stock bajo" value={String(inventory.lowStock)} />
      <Stat label="Agotados" value={String(inventory.outOfStock)} />
    </div>

    <section className="overflow-x-auto rounded-lg bg-surface">
      <table className="w-full min-w-[750px]">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>Producto</th>
            <th className={th}>Categoría</th>
            <th className={cn(th, "text-right")}>Existencias</th>
            <th className={cn(th, "text-right")}>Stock mínimo</th>
            <th className={cn(th, "text-right")}>Costo unitario</th>
            <th className={th}>Estado</th>
          </tr>
        </thead>
        <tbody>
          {inventory.items.map(item => (
            <tr key={item.id} className="border-t border-line">
              <td className="px-4 py-2.5 font-semibold">{item.name}</td>
              <td className={td}>{item.category}</td>
              <td className={cn(td, "text-right")}>
                {item.stock} {item.unit}
              </td>
              <td className={cn(td, "text-right")}>{item.minStock}</td>
              <td className={cn(td, "text-right")}>{cop(item.costPrice)}</td>
              <td className="px-4 py-2.5">
                <span className={
                  item.status === "AGOTADO"
                    ? "font-semibold text-red-500"
                    : item.status === "STOCK_BAJO"
                      ? "font-semibold text-amber-500"
                      : "font-semibold text-emerald-500"
                }>
                  {item.status === "AGOTADO"
                    ? "Agotado"
                    : item.status === "STOCK_BAJO"
                      ? "Stock bajo"
                      : "Normal"}
                </span>
              </td>
            </tr>
          ))}

          {inventory.items.length === 0 && (
            <tr>
              <td colSpan={6} className="px-6 py-12 text-center text-soft">
                No hay productos registrados.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  </>

) : tab === "inventoryCost" && inventoryCost ? (
  <>
    <div className="mb-4 grid grid-cols-2 gap-3">
      <Stat
        label="Costo total del inventario"
        value={cop(inventoryCost.totalInventoryCost)}
      />
      <Stat
        label="Productos registrados"
        value={String(inventoryCost.totalProducts)}
      />
    </div>

    <section className="overflow-x-auto rounded-lg bg-surface">
      <table className="w-full min-w-[600px]">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>Producto</th>
            <th className={cn(th, "text-right")}>Cantidad</th>
            <th className={cn(th, "text-right")}>Costo unitario</th>
            <th className={cn(th, "text-right")}>Costo total</th>
          </tr>
        </thead>
        <tbody>
          {inventoryCost.items.map(item => (
            <tr key={item.id} className="border-t border-line">
              <td className="px-4 py-2.5 font-semibold">{item.name}</td>
              <td className={cn(td, "text-right")}>
                {item.quantity} {item.unit}
              </td>
              <td className={cn(td, "text-right")}>{cop(item.unitCost)}</td>
              <td className={cn(td, "text-right font-semibold")}>
                {cop(item.totalCost)}
              </td>
            </tr>
          ))}

          {inventoryCost.items.length === 0 && (
            <tr>
              <td colSpan={4} className="px-6 py-12 text-center text-soft">
                No hay productos registrados.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  </>

) : tab === "expiration" && expiration ? (
  <>
    <div className="mb-4 grid grid-cols-2 gap-3">
      <Stat
        label="Lotes próximos a vencer"
        value={String(expiration.totalExpiringLots)}
      />
      <Stat
        label="Bajas registradas"
        value={String(expiration.totalWriteOffs)}
      />
    </div>

    <section className="mb-4 overflow-x-auto rounded-lg bg-surface">
      <header className="bg-surface-2/50 px-4 py-3">
        <h2 className="font-display font-bold">
          Productos próximos a vencer
        </h2>
        <p className="text-sm text-soft">
          Próximos {expiration.days} días
        </p>
      </header>

      <table className="w-full min-w-[600px]">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>Producto</th>
            <th className={cn(th, "text-right")}>Cantidad</th>
            <th className={th}>Vencimiento</th>
            <th className={cn(th, "text-right")}>Días restantes</th>
          </tr>
        </thead>
        <tbody>
          {expiration.expiringLots.map(lot => (
            <tr key={lot.lotId} className="border-t border-line">
              <td className="px-4 py-2.5 font-semibold">
                {lot.productName}
              </td>
              <td className={cn(td, "text-right")}>
                {lot.quantity} {lot.unit}
              </td>
              <td className={td}>
                {new Date(lot.expirationDate).toLocaleDateString("es-CO")}
              </td>
              <td className={cn(td, "text-right font-semibold")}>
                {lot.daysRemaining}
              </td>
            </tr>
          ))}

          {expiration.expiringLots.length === 0 && (
            <tr>
              <td colSpan={4} className="px-6 py-10 text-center text-soft">
                No hay lotes próximos a vencer en este período.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>

    <section className="overflow-x-auto rounded-lg bg-surface">
      <header className="bg-surface-2/50 px-4 py-3">
        <h2 className="font-display font-bold">Historial de bajas</h2>
      </header>

      <table className="w-full min-w-[650px]">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>Producto</th>
            <th className={cn(th, "text-right")}>Cantidad</th>
            <th className={th}>Motivo</th>
            <th className={th}>Fecha</th>
          </tr>
        </thead>
        <tbody>
          {expiration.writeOffs.map(item => (
            <tr key={item.id} className="border-t border-line">
              <td className="px-4 py-2.5 font-semibold">
                {item.product.name}
              </td>
              <td className={cn(td, "text-right")}>
                {item.quantity} {item.product.unit}
              </td>
              <td className={td}>{item.reason}</td>
              <td className={td}>
                {new Date(item.createdAt).toLocaleDateString("es-CO")}
              </td>
            </tr>
          ))}

          {expiration.writeOffs.length === 0 && (
            <tr>
              <td colSpan={4} className="px-6 py-10 text-center text-soft">
                No hay bajas registradas.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  </>

) : tab === "alerts" && alerts ? (
  <>
    <section className="mb-4 overflow-hidden rounded-lg bg-surface">
      <header className="bg-surface-2/50 px-4 py-3">
        <h2 className="font-display font-bold">Alertas de stock bajo</h2>
      </header>

      {alerts.stockAlerts.length === 0 ? (
        <p className="px-6 py-10 text-center text-soft">
          No hay alertas de stock bajo.
        </p>
      ) : (
        alerts.stockAlerts.map(alert => (
          <div
            key={alert.productId}
            className="flex items-center justify-between gap-3 border-t border-line px-4 py-3"
          >
            <div>
              <p className="font-semibold">{alert.productName}</p>
              <p className="text-sm text-soft">
                Mínimo: {alert.minStock} {alert.unit}
              </p>
            </div>
            <div className="text-right">
              <p className="font-bold text-amber-500">
                {alert.status === "AGOTADO" ? "Agotado" : "Stock bajo"}
              </p>
              <p className="text-sm text-soft">
                Disponible: {alert.stock} {alert.unit}
              </p>
            </div>
          </div>
        ))
      )}
    </section>

    <section className="overflow-hidden rounded-lg bg-surface">
      <header className="bg-surface-2/50 px-4 py-3">
        <h2 className="font-display font-bold">
          Alertas de vencimiento
        </h2>
      </header>

      {alerts.expirationAlerts.length === 0 ? (
        <p className="px-6 py-10 text-center text-soft">
          No hay alertas de vencimiento.
        </p>
      ) : (
        alerts.expirationAlerts.map(alert => (
          <div
            key={alert.lotId}
            className="flex items-center justify-between gap-3 border-t border-line px-4 py-3"
          >
            <div>
              <p className="font-semibold">{alert.productName}</p>
              <p className="text-sm text-soft">
                {alert.quantity} {alert.unit}
              </p>
            </div>
            <div className="text-right">
              <p className="font-semibold text-amber-500">
                {alert.daysRemaining} días
              </p>
              <p className="text-sm text-soft">
                {new Date(alert.expirationDate).toLocaleDateString("es-CO")}
              </p>
            </div>
          </div>
        ))
      )}
    </section>
  </>

) : tab === "cashClose" && cashClose ? (
  <CashCloseView report={cashClose} />
) : tab === "tips" && tips ? (
  <TipsView report={tips} />
) : null}

      </div>
    </>
  )
}
