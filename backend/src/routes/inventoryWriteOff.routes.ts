
import { Router } from "express"
import {
  createWriteOff,
  getWriteOffs,
} from "../controllers/inventoryWriteOff.controller"
import { authMiddleware, adminOnly } from "../middlewares/auth.middleware"
import { sameRestaurant } from "../middlewares/tenant.middleware"

const router = Router()

router.get(
  "/:restaurantId",
  authMiddleware,
  adminOnly,
  sameRestaurant,
  getWriteOffs
)

router.post(
  "/",
  authMiddleware,
  adminOnly,
  createWriteOff
)

export default router
