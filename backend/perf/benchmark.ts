// Compara PostgreSQL, MongoDB y MongoDB con Redis con los mismos datos y los mismos cuatro casos.
//
//   PERF_MONGODB_URL="mongodb+srv://.../restaurantos_perf"  (replica set: Atlas lo es)
//   PERF_POSTGRES_URL="postgresql://usuario:clave@host/restaurantos_perf"   (opcional: sin ella se omite esa columna)
//   PERF_REDIS_URL="redis://localhost:6379"
//   npm run perf
//
// Los nombres de las dos bases deben contener "perf": el script crea y borra datos, y así nunca toca las reales.
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { execSync } from "node:child_process"

const MONGO = process.env.PERF_MONGODB_URL
const PG = process.env.PERF_POSTGRES_URL
const REDIS = process.env.PERF_REDIS_URL ?? "redis://localhost:6379"
const ORDERS = Number(process.env.PERF_ORDERS ?? 5000)
const RUNS = Number(process.env.PERF_RUNS ?? 200)
// mayor que las 50 cuentas distintas que se consultan, para que la caché quede llena antes de medir
const WARMUP = 60

const dbName = (url: string) => new URL(url).pathname.slice(1)
if (!MONGO) throw new Error("Define PERF_MONGODB_URL")
for (const [label, url] of [["MongoDB", MONGO], ...(PG ? [["PostgreSQL", PG]] : [])]) {
  if (!dbName(url).includes("perf")) throw new Error(`La base de ${label} debe contener "perf" en su nombre`)
}

// antes de importar el código de la aplicación, que lee estas variables al cargarse
process.env.MONGODB_URL = MONGO
if (PG) process.env.DATABASE_URL = PG
process.env.REDIS_URL = REDIS
process.env.JWT_SECRET ??= "clave-solo-para-pruebas-de-rendimiento-123456"

const root = join(__dirname, "..")
const prismaCli = (args: string) => execSync(`npx prisma ${args}`, { cwd: root, stdio: "inherit" })

// datos deterministas: las dos bases reciben exactamente lo mismo
let seed = 42
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const int = (max: number) => Math.floor(random() * max)

const DAY = 24 * 60 * 60 * 1000
const METHODS = ["Efectivo", "Nequi", "Bancolombia"]

const buildDataset = () => {
  const now = Date.now()
  // los últimos 30 días están cerrados salvo las últimas 24 h, que son el periodo abierto del cierre y el dashboard
  const lastClose = new Date(now - DAY)
  const users = Array.from({ length: 6 }, (_, i) => ({ key: i, name: `Empleado ${i}`, role: i === 0 ? "ADMIN" as const : "EMPLOYEE" as const }))
  const categories = Array.from({ length: 8 }, (_, i) => ({ key: i, name: `Categoría ${i}` }))
  const products = Array.from({ length: 60 }, (_, i) => ({ key: i, name: `Producto ${i}`, price: 3000 + int(30) * 1000, category: i % 8 }))
  const tables = Array.from({ length: 20 }, (_, i) => ({ key: i, number: i + 1 }))
  const orders = Array.from({ length: ORDERS }, (_, i) => {
    const closedAt = new Date(now - Math.floor(random() * 30 * DAY))
    const items = Array.from({ length: 1 + int(5) }, () => {
      const product = int(products.length)
      return { product, quantity: 1 + int(3), unitPrice: products[product].price }
    })
    const total = items.reduce((s, it) => s + it.unitPrice * it.quantity, 0)
    return {
      key: i, items, total, tip: int(4) * 1000, paymentMethod: METHODS[int(3)], user: int(users.length), table: int(tables.length),
      createdAt: new Date(closedAt.getTime() - 45 * 60 * 1000), closedAt,
      status: closedAt > lastClose ? "CERRADA" as const : "ARCHIVADA" as const,
    }
  })
  const movements = Array.from({ length: 600 }, () => ({
    type: random() < 0.5 ? "COMPRA" as const : "GASTO" as const, concept: "Movimiento", amount: 5000 + int(100) * 1000,
    paymentMethod: METHODS[int(3)], createdAt: new Date(now - Math.floor(random() * 30 * DAY)),
  }))
  const payments = Array.from({ length: 180 }, () => ({
    user: int(users.length), salary: 30000 + int(40) * 1000, tip: int(20) * 1000, paymentMethod: METHODS[int(3)],
    createdAt: new Date(now - Math.floor(random() * 30 * DAY)),
  }))
  const summaries = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(now - (i + 2) * DAY)
    return { date, createdAt: new Date(now - (i + 1) * DAY), totalIngresos: 500000 + int(500) * 1000, totalOrdenes: 100, totalPlatos: 300 }
  })
  return { lastClose, users, categories, products, tables, orders, movements, payments, summaries }
}

type Dataset = ReturnType<typeof buildDataset>

// `db` es cualquiera de los dos clientes de Prisma: los modelos que se usan aquí se llaman igual
const insert = async (db: any, data: Dataset, extra: Record<string, unknown>) => {
  const restaurant = await db.restaurant.create({ data: { name: "Rendimiento", ...extra } })
  const restaurantId: string = restaurant.id
  const createAll = async <T>(rows: T[], create: (row: T) => Promise<{ id: string }>) => {
    const ids: string[] = []
    for (let i = 0; i < rows.length; i += 25) {
      ids.push(...(await Promise.all(rows.slice(i, i + 25).map(create))).map(r => r.id))
    }
    return ids
  }

  const users = await createAll(data.users, u => db.user.create({ data: { name: u.name, email: `perf-${restaurantId}-${u.key}@perf.test`, password: "x", role: u.role, restaurantId } }))
  const categories = await createAll(data.categories, c => db.category.create({ data: { name: c.name, restaurantId } }))
  const products = await createAll(data.products, p => db.product.create({ data: { name: p.name, price: p.price, stock: 1000, categoryId: categories[p.category], restaurantId } }))
  const tables = await createAll(data.tables, t => db.table.create({ data: { number: t.number, restaurantId } }))
  const orders = await createAll(data.orders, o => db.order.create({
    data: {
      total: o.total, tip: o.tip, status: o.status, paymentMethod: o.paymentMethod, createdAt: o.createdAt, closedAt: o.closedAt,
      restaurantId, userId: users[o.user], tableId: tables[o.table],
    },
  }))
  const items = data.orders.flatMap((o, i) => o.items.map(it => ({ orderId: orders[i], productId: products[it.product], quantity: it.quantity, unitPrice: it.unitPrice })))
  for (let i = 0; i < items.length; i += 1000) await db.orderItem.createMany({ data: items.slice(i, i + 1000) })
  await db.cashMovement.createMany({ data: data.movements.map(m => ({ ...m, restaurantId })) })
  await db.employeePayment.createMany({ data: data.payments.map(({ user, ...p }) => ({ ...p, userId: users[user], restaurantId })) })
  await db.dailySummary.createMany({ data: data.summaries.map(s => ({ ...s, restaurantId })) })
  return { restaurantId, orderIds: orders }
}

const remove = async (db: any, restaurantId: string) => {
  const where = { restaurantId }
  await db.orderItem.deleteMany({ where: { order: where } })
  for (const model of ["order", "cashMovement", "employeePayment", "dailySummary", "product", "category", "table", "user"]) {
    await db[model].deleteMany({ where })
  }
  await db.restaurant.delete({ where: { id: restaurantId } })
}

const measure = async (run: (i: number) => Promise<unknown>) => {
  for (let i = 0; i < WARMUP; i++) await run(i)
  const times: number[] = []
  for (let i = 0; i < RUNS; i++) {
    const start = process.hrtime.bigint()
    await run(i)
    times.push(Number(process.hrtime.bigint() - start) / 1e6)
  }
  times.sort((a, b) => a - b)
  const pct = (p: number) => times[Math.min(times.length - 1, Math.floor(times.length * p))]
  return { avg: times.reduce((s, t) => s + t, 0) / times.length, p50: pct(0.5), p95: pct(0.95) }
}

const main = async () => {
  prismaCli("generate")
  prismaCli("db push --skip-generate")
  if (PG) {
    prismaCli("generate --schema prisma/legacy-postgres.prisma")
    prismaCli("db push --schema prisma/legacy-postgres.prisma --skip-generate")
  }

  const { PrismaClient } = require("@prisma/client")
  const { computeTotals } = require("../src/lib/cashClose")
  const { loadPeriodData } = require("../src/services/periodData.service")
  const { cached, invalidateFinance } = require("../src/lib/financeCache")
  const { redis, waitForRedis } = require("../src/lib/redis")

  const mongo = new PrismaClient()
  const pg = PG ? new (require(join(root, "node_modules/.prisma/client-pg")).PrismaClient)() : null
  if (!(await waitForRedis())) throw new Error("Redis no responde")

  const data = buildDataset()
  console.log(`Sembrando ${ORDERS} órdenes en cada base...`)
  const inPg = pg ? await insert(pg, data, {}) : null
  const inMongo = await insert(mongo, data, { lastCloseAt: data.lastClose })

  const weekAgo = new Date(Date.now() - 7 * DAY)

  // Los cuatro casos, escritos una sola vez y ejecutados contra cualquiera de las dos bases
  const cases = (db: any, ids: { restaurantId: string; orderIds: string[] }) => {
    const { restaurantId, orderIds } = ids
    const closing = async () => computeTotals(await loadPeriodData(db, restaurantId, data.lastClose, new Date()))
    return [
      {
        name: "Consultar una cuenta completa",
        cacheName: (i: number) => `perf:order:${i % 50}`,
        run: (i: number) => db.order.findUnique({
          where: { id: orderIds[(i % 50) * 7 % orderIds.length] },
          include: { items: { include: { product: true } }, table: true, user: { select: { name: true } } },
        }),
      },
      {
        name: "Listar órdenes de 7 días",
        cacheName: () => "perf:orders-range",
        run: () => db.order.findMany({
          where: { restaurantId, status: { in: ["CERRADA", "ARCHIVADA"] }, closedAt: { gte: weekAgo } },
          orderBy: { closedAt: "desc" },
          select: { id: true, total: true, tip: true, paymentMethod: true, closedAt: true, items: { select: { quantity: true } } },
        }),
      },
      { name: "Calcular un cierre de caja", cacheName: () => "perf:close", run: closing },
      {
        name: "Consultar el dashboard",
        cacheName: () => "perf:dashboard",
        run: async () => ({
          totals: await closing(),
          summaries: await db.dailySummary.findMany({ where: { restaurantId }, orderBy: { date: "desc" } }),
        }),
      },
    ]
  }

  const pgCases = inPg ? cases(pg, inPg) : null
  const mongoCases = cases(mongo, inMongo)
  const results = []
  // ida y vuelta mínima a cada servidor: dice cuánto de cada tiempo es red
  let latency = ""
  try {
    const rtt = async (run: () => Promise<unknown>) => `${(await measure(run)).p50.toFixed(0)} ms`
    latency = [
      pg ? `PostgreSQL ${await rtt(() => pg.$queryRaw`SELECT 1`)}` : null,
      `MongoDB ${await rtt(() => mongo.$runCommandRaw({ ping: 1 }))}`,
      `Redis ${await rtt(() => redis.ping())}`,
    ].filter(Boolean).join(", ")
    await invalidateFinance(inMongo.restaurantId)
    for (let c = 0; c < mongoCases.length; c++) {
      const { name, cacheName } = mongoCases[c]
      console.log(`Midiendo: ${name}`)
      results.push({
        name,
        postgres: pgCases ? await measure(pgCases[c].run) : null,
        mongo: await measure(mongoCases[c].run),
        // el calentamiento deja la caché llena: se mide la lectura desde Redis
        redis: await measure(i => cached(inMongo.restaurantId, cacheName(i), 600, () => mongoCases[c].run(i))),
      })
    }
  } finally {
    await remove(mongo, inMongo.restaurantId)
    if (inPg) await remove(pg, inPg.restaurantId)
    const keys = await redis.keys(`finance:*${inMongo.restaurantId}*`)
    if (keys.length) await redis.del(...keys)
    await mongo.$disconnect()
    await pg?.$disconnect()
    redis.disconnect()
  }

  const ms = (v: { p50: number; p95: number } | null) => (v ? `${v.p50.toFixed(2)} / ${v.p95.toFixed(2)}` : "sin medir")
  const table = [
    "| Caso | PostgreSQL | MongoDB | MongoDB + Redis |",
    "|---|---|---|---|",
    ...results.map(r => `| ${r.name} | ${ms(r.postgres)} | ${ms(r.mongo)} | ${ms(r.redis)} |`),
  ].join("\n")
  // solo el dominio: la dirección exacta de los servidores no tiene por qué quedar en el repositorio
  const host = (url: string) => new URL(url).hostname.split(".").slice(-2).join(".")
  const report = `# Comparación de rendimiento

Tiempos en milisegundos, **p50 / p95** de ${RUNS} ejecuciones tras ${WARMUP} de calentamiento, con ${ORDERS} órdenes en 30 días.
Ejecutado el ${new Date().toISOString().slice(0, 10)}. MongoDB en \`${host(MONGO)}\`, PostgreSQL ${PG ? `en \`${host(PG)}\`` : "sin medir"}, Redis en \`${host(REDIS)}\`.

${table}

- Ida y vuelta mínima a cada servidor desde el equipo que midió (p50): ${latency}.
- El cierre se **calcula** sin guardarlo, para poder repetirlo.
- La aplicación solo guarda en caché las cifras financieras (casos 3 y 4). En los casos 1 y 2 la caché de Redis existe solo en esta prueba.
- La columna con Redis mide la lectura con la caché llena; tras cada cambio de dinero la primera consulta cuesta lo mismo que sin Redis.
- El caso del dashboard mide los totales y el historial de cierres. La pantalla también calcula la gráfica y las propinas pendientes, así que en la aplicación tarda algo más sin caché.
- Los tiempos dependen de la red: solo son comparables si las tres bases están en el mismo lugar.
`
  writeFileSync(join(root, "perf", "resultados.md"), report)
  console.log(report)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
