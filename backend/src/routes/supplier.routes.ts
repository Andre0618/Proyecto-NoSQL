
import { Router } from "express"
import {
  getSuppliers,
  createSupplier,
} from "../controllers/supplier.controller"
import {
  authMiddleware,
  adminOnly,
} from "../middlewares/auth.middleware"

const router = Router()

router.get(
  "/",
  authMiddleware,
  adminOnly,
  getSuppliers
)

router.post(
  "/",
  authMiddleware,
  adminOnly,
  createSupplier
)

export default router
