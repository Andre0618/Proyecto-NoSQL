import { cop, copMinus } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { CashCloseReport, TipsReport } from "@/types/api"

const th = "px-4 py-2 text-right text-sm font-semibold text-soft first:text-left"
const td = "px-4 py-2.5 text-right tnum first:text-left"

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface px-4 py-3">
      <p className="text-sm text-soft">{label}</p>
      <p className="font-display text-xl font-bold tnum">{value}</p>
    </div>
  )
}

export function CashCloseView({ report }: { report: CashCloseReport }) {
  const { rows, totals, open } = report
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Ingresos" value={cop(totals.ingresos)} />
        <Stat label="Compras" value={cop(totals.compras)} />
        <Stat label="Gastos" value={cop(totals.gastos)} />
        <Stat label="Sueldos" value={cop(totals.sueldos)} />
        <Stat label="Neto" value={cop(totals.neto)} />
      </div>

      <p className="mb-4 rounded-lg bg-surface-2 px-4 py-3 text-[15px]">
        Sin cerrar todavía: ventas <strong className="tnum">{cop(open.ventas)}</strong>, neto{" "}
        <strong className="tnum">{cop(open.neto)}</strong>, efectivo en caja <strong className="tnum">{cop(open.efectivoEnCaja)}</strong>.
      </p>

      <section className="overflow-x-auto rounded-lg bg-surface">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr className="border-b border-line">
              {["Cierre", "Órdenes", "Ingresos", "Base", "Compras", "Gastos", "Sueldos", "Neto"].map(h => <th key={h} className={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={8} className="px-6 py-12 text-center text-soft">No hay cierres en este rango.</td></tr>
            )}
            {rows.map(r => (
              <tr key={r.id} className="border-t border-line first:border-0">
                <td className={cn(td, "font-semibold")}>{r.date}</td>
                <td className={td}>{r.ordenes}</td>
                <td className={td}>{cop(r.ingresos)}</td>
                <td className={td}>{cop(r.baseCaja)}</td>
                <td className={td}>{copMinus(r.compras)}</td>
                <td className={td}>{copMinus(r.gastos)}</td>
                <td className={td}>{copMinus(r.sueldos)}</td>
                <td className={cn(td, "font-semibold")}>{cop(r.neto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}

export function TipsView({ report }: { report: TipsReport }) {
  const { rows, totals } = report
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Cobradas" value={cop(totals.cobradas)} />
        <Stat label="Entregadas" value={cop(totals.entregadas)} />
        <Stat label="Pendientes del rango" value={cop(totals.pendientes)} />
        <Stat label="Saldo total por entregar" value={cop(totals.saldo)} />
      </div>

      <section className="overflow-x-auto rounded-lg bg-surface">
        <table className="w-full min-w-[620px]">
          <thead>
            <tr className="border-b border-line">
              {["Empleado", "Cobradas", "Entregadas", "Pendientes", "Saldo total"].map(h => <th key={h} className={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={5} className="px-6 py-12 text-center text-soft">No hay propinas registradas.</td></tr>
            )}
            {rows.map(r => (
              <tr key={r.userId} className="border-t border-line first:border-0">
                <td className={cn(td, "font-semibold")}>{r.name}</td>
                <td className={td}>{cop(r.cobradas)}</td>
                <td className={td}>{cop(r.entregadas)}</td>
                <td className={td}>{cop(r.pendientes)}</td>
                <td className={cn(td, "font-semibold")}>{cop(r.saldo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="mt-2 text-sm text-soft">
        Un valor negativo significa que se entregó más propina de la que esa persona cobró.
      </p>
    </>
  )
}
