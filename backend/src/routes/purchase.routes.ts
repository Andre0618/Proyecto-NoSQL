
import { Router } from "express"
import {
  getPurchases,
  createPurchase,
} from "../controllers/purchase.controller"
import {
  authMiddleware,
  adminOnly,
} from "../middlewares/auth.middleware"

const router = Router()

router.get(
  "/",
  authMiddleware,
  adminOnly,
  getPurchases
)

router.post(
  "/",
  authMiddleware,
  adminOnly,
  createPurchase
)

export default router
