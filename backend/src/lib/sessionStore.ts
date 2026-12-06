import type { Request } from "express"
import { randomUUID } from "crypto"
import { redis, failOpen } from "./redis"
import { signToken } from "./session"

// Sesiones y tokens revocados en Redis. El JWT sigue siendo la credencial; Redis agrega lo que el JWT no puede:
//   session:{jti}            datos de la sesión (equipo, IP, hora). Vence junto con el token.
//   user-sessions:{userId}   conjunto de jti activos de la persona (para listarlos y cerrarlos todos).
//   revoked:{jti}            token cerrado con logout. Vence cuando el token habría vencido.
//   revoked-before:{userId}  marca de tiempo: todo token emitido antes de ella deja de servir (cerrar todas).
const TOKEN_TTL_S = 12 * 60 * 60

export type SessionInfo = {
  jti: string
  userId: string
  restaurantId: string
  ip: string | null
  userAgent: string | null
  createdAt: string
}

const sessionKey = (jti: string) => `session:${jti}`
const userSessionsKey = (userId: string) => `user-sessions:${userId}`
const revokedKey = (jti: string) => `revoked:${jti}`
const revokedBeforeKey = (userId: string) => `revoked-before:${userId}`

// Crea el token y registra la sesión en Redis
export const startSession = async (
  user: { id: string; role: "ADMIN" | "EMPLOYEE"; restaurantId: string; password: string },
  req: Pick<Request, "ip" | "headers">
): Promise<string> => {
  const jti = randomUUID()
  const token = signToken(user, jti)
  const info: SessionInfo = {
    jti,
    userId: user.id,
    restaurantId: user.restaurantId,
    ip: req.ip ?? null,
    userAgent: (req.headers["user-agent"] as string | undefined)?.slice(0, 200) ?? null,
    createdAt: new Date().toISOString(),
  }
  await failOpen("startSession", async () => {
    await redis
      .multi()
      .set(sessionKey(jti), JSON.stringify(info), "EX", TOKEN_TTL_S)
      .sadd(userSessionsKey(user.id), jti)
      .expire(userSessionsKey(user.id), TOKEN_TTL_S)
      .exec()
  }, undefined)
  return token
}

// ¿Este token fue revocado? iat viene en segundos (campo estándar del JWT)
export const isTokenRevoked = async (jti: string | undefined, userId: string, iat: number | undefined): Promise<boolean> =>
  failOpen("isTokenRevoked", async () => {
    const pipeline = redis.multi().get(revokedBeforeKey(userId))
    if (jti) pipeline.exists(revokedKey(jti))
    const res = await pipeline.exec()
    const before = Number(res?.[0]?.[1] ?? 0)
    // estrictamente menor: quien inicia sesión justo después de "cerrar todas" conserva su sesión nueva
    if (before && (iat ?? 0) < before) return true
    return jti ? Number(res?.[1]?.[1] ?? 0) === 1 : false
  }, false)

// Cierra una sola sesión (logout). exp en segundos: el registro de revocado dura lo que le queda al token.
export const revokeToken = async (jti: string, userId: string, exp?: number) => {
  const ttl = exp ? Math.max(1, exp - Math.floor(Date.now() / 1000)) : TOKEN_TTL_S
  await failOpen("revokeToken", async () => {
    await redis
      .multi()
      .set(revokedKey(jti), "1", "EX", ttl)
      .del(sessionKey(jti))
      .srem(userSessionsKey(userId), jti)
      .exec()
  }, undefined)
}

// Cierra todas las sesiones de una persona (otra pestaña, otro celular, un empleado desactivado, etc.)
export const revokeAllSessions = async (userId: string) => {
  await failOpen("revokeAllSessions", async () => {
    const jtis = await redis.smembers(userSessionsKey(userId))
    const multi = redis.multi().set(revokedBeforeKey(userId), String(Math.floor(Date.now() / 1000)), "EX", TOKEN_TTL_S)
    for (const jti of jtis) multi.del(sessionKey(jti))
    multi.del(userSessionsKey(userId))
    await multi.exec()
  }, undefined)
}

export const listSessions = async (userId: string): Promise<SessionInfo[]> =>
  failOpen("listSessions", async () => {
    const jtis = await redis.smembers(userSessionsKey(userId))
    if (jtis.length === 0) return []
    const raw = await redis.mget(jtis.map(sessionKey))
    const alive: SessionInfo[] = []
    const dead: string[] = []
    raw.forEach((value, i) => {
      if (value) alive.push(JSON.parse(value) as SessionInfo)
      else dead.push(jtis[i])
    })
    // limpia del conjunto las sesiones que ya vencieron
    if (dead.length) await redis.srem(userSessionsKey(userId), ...dead)
    return alive.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [])
