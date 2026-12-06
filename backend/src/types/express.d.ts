import "express"

declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string
        role: "ADMIN" | "EMPLOYEE"
        restaurantId?: string
        // id y vencimiento (segundos) del token de esta petición; sirven para cerrar la sesión
        jti?: string
        exp?: number
      }
    }
  }
}

export {}
