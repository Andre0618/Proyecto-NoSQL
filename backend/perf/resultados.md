# Comparación de rendimiento

Tiempos en milisegundos, **p50 / p95** de 200 ejecuciones tras 60 de calentamiento, con 5000 órdenes en 30 días.
Ejecutado el 2026-12-14. MongoDB en `mongodb.net`, PostgreSQL en `neon.tech`, Redis en `redis.io`.

| Caso | PostgreSQL | MongoDB | MongoDB + Redis |
|---|---|---|---|
| Consultar una cuenta completa | 425.43 / 431.21 | 406.03 / 420.38 | 160.84 / 162.99 |
| Listar órdenes de 7 días | 196.12 / 199.78 | 1062.34 / 1108.03 | 161.06 / 164.42 |
| Calcular un cierre de caja | 347.05 / 352.83 | 515.52 / 532.59 | 159.88 / 162.85 |
| Consultar el dashboard | 436.70 / 504.40 | 600.71 / 616.32 | 160.57 / 162.88 |

- Ida y vuelta mínima a cada servidor desde el equipo que midió (p50): PostgreSQL 85 ms, MongoDB 81 ms, Redis 80 ms.
- El cierre se **calcula** sin guardarlo, para poder repetirlo.
- La aplicación solo guarda en caché las cifras financieras (casos 3 y 4). En los casos 1 y 2 la caché de Redis existe solo en esta prueba.
- La columna con Redis mide la lectura con la caché llena; tras cada cambio de dinero la primera consulta cuesta lo mismo que sin Redis.
- El caso del dashboard mide los totales y el historial de cierres. La pantalla también calcula la gráfica y las propinas pendientes, así que en la aplicación tarda algo más sin caché.
- Los tiempos dependen de la red: solo son comparables si las tres bases están en el mismo lugar.
