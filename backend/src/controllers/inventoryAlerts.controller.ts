
import { Request, Response } from "express"
import { asyncHandler } from "../lib/asyncHandler"
import { BusinessError } from "../lib/errors"
import { refreshInventoryAlerts } from "../services/inventoryAlerts.service"

export const getInventoryAlertsController = asyncHandler(
  async (req: Request, res: Response) => {
    const restaurantId = req.user?.restaurantId

    if (!restaurantId) {
      throw new BusinessError("UNAUTHENTICATED")
    }

    const alerts = await refreshInventoryAlerts(restaurantId)

    return res.json(alerts)
  }
)
