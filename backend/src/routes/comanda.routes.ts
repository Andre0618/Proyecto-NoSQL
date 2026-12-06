import { Router } from "express"
import { getComanda, saveComanda, discardComanda, confirmComanda } from "../controllers/comanda.controller"
import { authMiddleware } from "../middlewares/auth.middleware"

const router = Router()

// comanda en curso por mesa (borrador en Redis); la pueden usar administrador y empleados
router.get("/:tableId", authMiddleware, getComanda)
router.put("/:tableId", authMiddleware, saveComanda)
router.delete("/:tableId", authMiddleware, discardComanda)
router.post("/:tableId/confirm", authMiddleware, confirmComanda)

export default router
