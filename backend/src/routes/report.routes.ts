import { Router } from "express"
import {
  getProductsSold,
  getSalesByPaymentMethod,
  getSalesByEmployee,
  getSalesByTable,
  getInventoryReport,
  getInventoryCostReport,
  getExpirationAndWriteOffReport,
} from "../controllers/report.controller"
import { authMiddleware, adminOnly } from "../middlewares/auth.middleware"
import { sameRestaurant } from "../middlewares/tenant.middleware"
import { getInventoryAlertsController } from "../controllers/inventoryAlerts.controller"
import { getCashCloseReport, getTipsReport } from "../controllers/financeReport.controller"

const router = Router()

// Reportes de ventas: solo administrador, y cada restaurante ve únicamente lo suyo.
// Query opcional: ?from=AAAA-MM-DD&to=AAAA-MM-DD (por defecto, últimos 7 días) y, en productos, &categoryId=
router.get("/products-sold/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getProductsSold)
router.get("/payment-methods/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getSalesByPaymentMethod)
router.get("/by-employee/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getSalesByEmployee)
router.get("/by-table/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getSalesByTable)


// Reportes financieros: cierres de caja y propinas por empleado
router.get("/cash-close/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getCashCloseReport)
router.get("/tips/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getTipsReport)

// Reportes de inventario
router.get("/inventory/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getInventoryReport)

router.get("/inventory-cost/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getInventoryCostReport)

router.get("/expiration-writeoffs/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getExpirationAndWriteOffReport)
// Alertas temporales de inventario mediante Redis
router.get(
  "/inventory-alerts/:restaurantId",
  authMiddleware,
  adminOnly,
  sameRestaurant,
  getInventoryAlertsController
)

export default router