import { prisma } from "../lib/prisma"
import { computeTotals, type PeriodTotals } from "../lib/cashClose"
import { getOpenPeriod } from "../lib/period"
import { getColombiaDayRange } from "../lib/date"
import { dayKey } from "../lib/reports"
import { cached, DASHBOARD_TTL_SECONDS, TOTALS_TTL_SECONDS, type CacheStatus } from "../lib/financeCache"
import { loadPeriodData } from "./periodData.service"
import { getTipsByEmployee } from "./tips.service"

export type OpenTotals = PeriodTotals & { periodStart: string; lastCloseAt: string | null }

// Totales del periodo abierto (desde el último cierre), calculados en la base
export const computeOpenTotals = async (restaurantId: string): Promise<OpenTotals> => {
  const { from, lastCloseAt } = await getOpenPeriod(restaurantId)
  const data = await loadPeriodData(prisma, restaurantId, from, new Date())
  return {
    ...computeTotals(data),
    periodStart: from.toISOString(),
    lastCloseAt: lastCloseAt?.toISOString() ?? null,
  }
}

export const getOpenTotals = (restaurantId: string) =>
  cached(restaurantId, "totals", TOTALS_TTL_SECONDS, () => computeOpenTotals(restaurantId))

export type ChartPeriod = "week" | "month"

export const getChartData = async (restaurantId: string, period: ChartPeriod) => {
  const { today, tomorrow } = getColombiaDayRange()

  const startDate = new Date(today)
  startDate.setUTCDate(startDate.getUTCDate() - (period === "month" ? 29 : 6))

  const summaries = await prisma.dailySummary.findMany({
    where: { restaurantId, date: { gte: startDate, lt: tomorrow } },
    orderBy: { date: "asc" },
  })

  return summaries.map((item) => {
    const slice = dayKey(item.date)
    const [, month, day] = slice.split("-")
    return {
      date:      slice,
      day:       `${day}/${month}`,
      pedidos:   item.totalOrdenes,
      ingresos:  item.totalIngresos,
      platos:    item.totalPlatos,
      propinas:  item.totalPropinas ?? 0,
      baseCaja:  item.baseCaja ?? 0,
      efectivo:  item.efectivo,
      bancolombia: item.bancolombia,
      nequi:     item.nequi,
    }
  })
}

const buildDashboard = async (restaurantId: string, period: ChartPeriod, totals: OpenTotals) => ({
  totals,
  // acumulado y no solo del periodo: hoy se pueden entregar propinas cobradas antes del último cierre
  propinasPorEntregar: Math.max((await getTipsByEmployee(restaurantId, new Date(0), new Date())).totals.saldo, 0),
  chart: await getChartData(restaurantId, period),
  summaries: await prisma.dailySummary.findMany({ where: { restaurantId }, orderBy: { date: "desc" } }),
})

// useCache = false sirve para medir cuánto cuesta el dashboard sin Redis
export const getFinanceDashboard = async (
  restaurantId: string,
  period: ChartPeriod,
  useCache = true
) => {
  if (!useCache) {
    const value = await buildDashboard(restaurantId, period, await computeOpenTotals(restaurantId))
    return { value, status: "OFF" as CacheStatus }
  }
  return cached(restaurantId, `dashboard:${period}`, DASHBOARD_TTL_SECONDS, async () =>
    buildDashboard(restaurantId, period, (await getOpenTotals(restaurantId)).value)
  )
}
