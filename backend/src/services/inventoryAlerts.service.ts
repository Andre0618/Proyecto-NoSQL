
import { prisma } from "../lib/prisma"
import { redis, failOpen } from "../lib/redis"

const ALERT_TTL = 60 * 60 * 24 // 24 horas
const EXPIRATION_DAYS = 7

const stockKey = (restaurantId: string) =>
  `inventory:alerts:stock:${restaurantId}`

const expirationKey = (restaurantId: string) =>
  `inventory:alerts:expiration:${restaurantId}`

// Consulta y actualiza las alertas temporales de inventario.
export const refreshInventoryAlerts = async (restaurantId: string) => {
  const now = new Date()
  const until = new Date(now)
  until.setDate(until.getDate() + EXPIRATION_DAYS)

  const [products, lots] = await Promise.all([
    prisma.product.findMany({
      where: {
        restaurantId,
    },
      select: {
        id: true,
        name: true,
        stock: true,
        minStock: true,
        unit: true,
      },
    }),

    prisma.inventoryLot.findMany({
      where: {
        restaurantId,
        quantity: { gt: 0 },
        expirationDate: {
          gte: now,
          lte: until,
        },
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            unit: true,
          },
        },
      },
      orderBy: { expirationDate: "asc" },
    }),
  ])

  const stockAlerts = products
    .filter(product => product.stock <= product.minStock)
    .map(product => ({
    productId: product.id,
    productName: product.name,
    stock: product.stock,
    minStock: product.minStock,
    unit: product.unit,
    status: product.stock <= 0 ? "AGOTADO" : "STOCK_BAJO",
  }))

  const expirationAlerts = lots.map(lot => ({
    lotId: lot.id,
    productId: lot.productId,
    productName: lot.product.name,
    quantity: lot.quantity,
    unit: lot.product.unit,
    expirationDate: lot.expirationDate,
    daysRemaining: Math.ceil(
      (lot.expirationDate!.getTime() - now.getTime()) /
        (1000 * 60 * 60 * 24)
    ),
  }))

  const saved = await failOpen(
    "actualización de alertas de inventario",
    async () => {
      const stockRedisKey = stockKey(restaurantId)
      const expirationRedisKey = expirationKey(restaurantId)

      await redis.del(stockRedisKey, expirationRedisKey)

      if (stockAlerts.length > 0) {
        const entries = stockAlerts.flatMap(alert => [
          alert.productId,
          JSON.stringify(alert),
        ])

        await redis.hset(stockRedisKey, ...entries)
        await redis.expire(stockRedisKey, ALERT_TTL)
      }

      if (expirationAlerts.length > 0) {
        const entries = expirationAlerts.flatMap(alert => [
          alert.lotId,
          JSON.stringify(alert),
        ])

        await redis.hset(expirationRedisKey, ...entries)
        await redis.expire(expirationRedisKey, ALERT_TTL)
      }

      return true
    },
    false
  )

  return {
    saved,
    stockAlerts,
    expirationAlerts,
  }
}

// Consulta las alertas almacenadas temporalmente en Redis.
export const getInventoryAlerts = async (restaurantId: string) => {
  return failOpen(
    "consulta de alertas de inventario",
    async () => {
      const [stock, expiration] = await Promise.all([
        redis.hgetall(stockKey(restaurantId)),
        redis.hgetall(expirationKey(restaurantId)),
      ])

      return {
        stockAlerts: Object.values(stock).map(value => JSON.parse(value)),
        expirationAlerts: Object.values(expiration).map(value => JSON.parse(value)),
      }
    },
    {
      stockAlerts: [],
      expirationAlerts: [],
    }
  )
}
