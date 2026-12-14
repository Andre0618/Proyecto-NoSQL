import { Router } from "express"
import { getDashboard } from "../controllers/dashboard.controller"
import { authMiddleware, adminOnly } from "../middlewares/auth.middleware"
import { sameRestaurant } from "../middlewares/tenant.middleware"

const router = Router()

// ?period=week|month  &cache=off (para medir sin Redis)
router.get("/:restaurantId", authMiddleware, adminOnly, sameRestaurant, getDashboard)

export default router
