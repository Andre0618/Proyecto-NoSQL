import { Router } from "express"
import { getProductsSold, getSalesByPaymentMethod, getSalesByEmployee, getSalesByTable } from "../controllers/report.controller"
import { authMiddleware, adminOnly } from "../middlewares/auth.middleware"
import { sameRestaurant } from "../middlewares/tenant.middleware"

const router = Router()

// Reportes de ventas: solo administrador, y cada restaurante ve únicamente lo suyo.
// Query opcional: ?from=AAAA-MM-DD&to=AAAA-MM-DD (por defecto, últimos 7 días) y, en productos, &categoryId=
router.get("/products-sold/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getProductsSold)
router.get("/payment-methods/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getSalesByPaymentMethod)
router.get("/by-employee/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getSalesByEmployee)
router.get("/by-table/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getSalesByTable)

export default router
