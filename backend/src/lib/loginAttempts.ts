import { redis, failOpen } from "./redis"

// Control de intentos fallidos de inicio de sesión, por correo (complementa el tope por IP de express-rate-limit).
// Tras MAX_FAILS fallos dentro de la ventana, la cuenta queda bloqueada LOCK_SECONDS. Un ingreso correcto
// reinicia el contador. Se cuenta por correo aunque no exista, para no revelar cuáles están registrados.
export const MAX_FAILS = 5
export const WINDOW_SECONDS = 15 * 60
export const LOCK_SECONDS = 15 * 60

const failKey = (email: string) => `login:fail:${email}`
const lockKey = (email: string) => `login:lock:${email}`
const norm = (email: string) => email.trim().toLowerCase()

// INCR + vencimiento en un solo paso (atómico); al llegar al tope crea el bloqueo y reinicia el contador
const RECORD_FAILURE = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
if n >= tonumber(ARGV[3]) then
  redis.call('SET', KEYS[2], '1', 'EX', ARGV[2])
  redis.call('DEL', KEYS[1])
  return -1
end
return n
`

// Segundos que faltan para poder intentar de nuevo; 0 si no está bloqueado
export const lockedFor = async (email: string): Promise<number> =>
  failOpen("lockedFor", async () => {
    const ttl = await redis.ttl(lockKey(norm(email)))
    return ttl > 0 ? ttl : 0
  }, 0)

// Registra un fallo; devuelve cuántos intentos le quedan (0 = quedó bloqueado)
export const recordFailure = async (email: string): Promise<number> =>
  failOpen("recordFailure", async () => {
    const n = Number(await redis.eval(RECORD_FAILURE, 2, failKey(norm(email)), lockKey(norm(email)), WINDOW_SECONDS, LOCK_SECONDS, MAX_FAILS))
    return n === -1 ? 0 : MAX_FAILS - n
  }, MAX_FAILS)

export const recordSuccess = async (email: string) => {
  await failOpen("recordSuccess", () => redis.del(failKey(norm(email))), 0)
}
