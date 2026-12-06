// Pruebas contra un Redis real. Se omiten si no hay uno disponible:
//   REDIS_TEST_URL=redis://localhost:6379 npm test
import { test, after } from "node:test"
import assert from "node:assert/strict"

const URL = process.env.REDIS_TEST_URL
process.env.JWT_SECRET ??= "una-clave-de-prueba-de-al-menos-32-caracteres"
process.env.MONGODB_URL ??= "mongodb://prueba:prueba@localhost:27017/prueba"
if (URL) process.env.REDIS_URL = URL

// las pruebas esperan a que la conexión esté lista, igual que el servidor al arrancar
const ready = async () => { const { waitForRedis } = await import("./redis"); assert.equal(await waitForRedis(), true) }

const skip = URL ? false : "define REDIS_TEST_URL para correr las pruebas de Redis"

test("Redis: intentos fallidos de login, bloqueo y reinicio", { skip }, async () => {
  await ready()
  const { lockedFor, recordFailure, recordSuccess, MAX_FAILS } = await import("./loginAttempts")
  const email = `prueba-${Date.now()}@correo.com`

  assert.equal(await lockedFor(email), 0)
  for (let i = 1; i < MAX_FAILS; i++) assert.equal(await recordFailure(email), MAX_FAILS - i)
  assert.equal(await lockedFor(email), 0)
  assert.equal(await recordFailure(email), 0, "el último fallo deja la cuenta bloqueada")
  assert.ok((await lockedFor(email)) > 0)
  // el correo se compara sin importar mayúsculas
  assert.ok((await lockedFor(email.toUpperCase())) > 0)

  const other = `otro-${Date.now()}@correo.com`
  await recordFailure(other)
  await recordSuccess(other)
  assert.equal(await recordFailure(other), MAX_FAILS - 1, "un ingreso correcto reinicia el contador")
})

test("Redis: bloqueo de mesa — solo uno entra a la vez y el segundo recibe TABLE_LOCKED", { skip }, async () => {
  await ready()
  const { withTableLock } = await import("./resourceLock")
  const { BusinessError } = await import("./errors")
  const table = `mesa-${Date.now()}`

  let inside = 0
  let maxInside = 0
  const work = () => withTableLock("r1", { tableId: table }, async () => {
    inside++; maxInside = Math.max(maxInside, inside)
    await new Promise(r => setTimeout(r, 120))
    inside--
    return "ok"
  }, { waitMs: 2_000 })
  assert.deepEqual(await Promise.all([work(), work(), work()]), ["ok", "ok", "ok"])
  assert.equal(maxInside, 1, "nunca dos operaciones dentro a la vez")

  // si quien tiene el bloqueo tarda más de lo que el otro espera, el otro recibe 409
  const slow = withTableLock("r1", { tableId: table }, () => new Promise(r => setTimeout(() => r("lento"), 400)))
  await new Promise(r => setTimeout(r, 30))
  await assert.rejects(
    withTableLock("r1", { tableId: table }, async () => "no debería entrar", { waitMs: 100 }),
    (e: unknown) => e instanceof BusinessError && e.code === "TABLE_LOCKED"
  )
  assert.equal(await slow, "lento")

  // el bloqueo se libera aunque la operación falle
  await assert.rejects(withTableLock("r1", { tableId: table }, async () => { throw new Error("falló") }))
  assert.equal(await withTableLock("r1", { tableId: table }, async () => "libre"), "libre")
})

test("Redis: mesas de restaurantes distintos no se bloquean entre sí", { skip }, async () => {
  await ready()
  const { withTableLock } = await import("./resourceLock")
  const t = `mesa-${Date.now()}`
  const both = await Promise.all([
    withTableLock("restA", { tableId: t }, async () => { await new Promise(r => setTimeout(r, 100)); return "A" }, { waitMs: 0 }),
    withTableLock("restB", { tableId: t }, async () => "B", { waitMs: 0 }),
  ])
  assert.deepEqual(both, ["A", "B"])
})

test("Redis: sesiones — logout revoca un token y 'cerrar todas' revoca los anteriores", { skip }, async () => {
  await ready()
  const { startSession, isTokenRevoked, revokeToken, revokeAllSessions, listSessions } = await import("./sessionStore")
  const jwt = (await import("jsonwebtoken")).default
  const user = { id: `user-${Date.now()}`, role: "EMPLOYEE" as const, restaurantId: "r1", password: "hash" }
  const req = { ip: "127.0.0.1", headers: { "user-agent": "prueba" } }
  const decode = (t: string) => jwt.decode(t) as { jti: string; iat: number; exp: number }

  const a = decode(await startSession(user, req))
  const b = decode(await startSession(user, req))
  assert.equal((await listSessions(user.id)).length, 2)
  assert.equal(await isTokenRevoked(a.jti, user.id, a.iat), false)

  await revokeToken(a.jti, user.id, a.exp)
  assert.equal(await isTokenRevoked(a.jti, user.id, a.iat), true)
  assert.equal(await isTokenRevoked(b.jti, user.id, b.iat), false, "la otra sesión sigue activa")
  assert.equal((await listSessions(user.id)).length, 1)

  // "cerrar todas" invalida lo emitido antes; esperamos a que cambie el segundo para emitir uno posterior
  await new Promise(r => setTimeout(r, 1_100))
  await revokeAllSessions(user.id)
  assert.equal(await isTokenRevoked(b.jti, user.id, b.iat), true)
  await new Promise(r => setTimeout(r, 1_100))
  const c = decode(await startSession(user, req))
  assert.equal(await isTokenRevoked(c.jti, user.id, c.iat), false, "un login posterior sí vale")
})

test("Redis: comanda en curso — guardar, leer, juntar repetidos y descartar", { skip }, async () => {
  await ready()
  const { saveDraft, getDraft, clearDraft, mergeItems } = await import("./comandaDraft")
  const table = `mesa-${Date.now()}`
  assert.equal(await getDraft("r1", table), null)

  const items = mergeItems([{ productId: "p1", quantity: 1 }, { productId: "p2", quantity: 2 }, { productId: "p1", quantity: 2 }])
  assert.deepEqual(items, [{ productId: "p1", quantity: 3 }, { productId: "p2", quantity: 2 }])

  await saveDraft("r1", { tableId: table, userId: "u1", items, updatedAt: new Date().toISOString() })
  assert.deepEqual((await getDraft("r1", table))?.items, items)
  assert.equal(await getDraft("r2", table), null, "otro restaurante no ve la comanda")

  await clearDraft("r1", table)
  assert.equal(await getDraft("r1", table), null)
})

after(async () => {
  if (!URL) return
  const { redis } = await import("./redis")
  redis.disconnect()
})
