import Redis from "ioredis"
import { env } from "./env"

// Un solo cliente para todo el servidor (en desarrollo se reutiliza entre recargas de tsx watch).
// Sin cola offline: si Redis se cae, los comandos fallan de inmediato en vez de dejar las peticiones colgadas.
const globalForRedis = globalThis as unknown as { redis?: Redis }

export const redis: Redis =
  globalForRedis.redis ??
  new Redis(env.redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 5_000,
    retryStrategy: (times) => Math.min(times * 200, 3_000),
  })

if (!env.isProd) globalForRedis.redis = redis

// el log de errores de conexión se limita a uno por minuto para no inundar la consola
let lastLog = 0
redis.on("error", (err) => {
  if (Date.now() - lastLog > 60_000) {
    lastLog = Date.now()
    console.error("[redis] error de conexión:", err.message)
  }
})

// Política cuando Redis no responde: las protecciones extra (sesiones, intentos de login, bloqueos de mesa) se
// dejan pasar en vez de tumbar el restaurante, porque la base de datos sigue siendo la fuente de verdad
// (transacciones, contraseña, rol activo). Se deja un aviso en los logs para saber que pasó.
export const failOpen = async <T>(label: string, op: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await op()
  } catch (err) {
    console.error(`[redis] ${label} no disponible, se continúa sin esta protección:`, (err as Error).message)
    return fallback
  }
}

// Espera a que Redis esté listo (el servidor la llama antes de abrir el puerto). Sin esto, las primeras
// peticiones tras arrancar llegarían antes de la conexión y se saltarían las protecciones.
// Si no responde en el plazo, el servidor arranca igual y las protecciones se reanudan solas al conectar.
export const waitForRedis = (timeoutMs = 5_000): Promise<boolean> =>
  new Promise((resolve) => {
    if (redis.status === "ready") return resolve(true)
    const timer = setTimeout(() => { redis.off("ready", onReady); resolve(false) }, timeoutMs)
    const onReady = () => { clearTimeout(timer); resolve(true) }
    redis.once("ready", onReady)
  })
