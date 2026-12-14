import { z } from "zod"

// Id de MongoDB: 24 caracteres hexadecimales
export const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, "Id inválido")

export const LoginSchema = z.object({
  email: z.string().email().toLowerCase().max(120),
  password: z.string().min(1).max(120),
})

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(120),
  newPassword: z.string().min(8).max(72),
})

export const ResetPasswordSchema = z.object({
  password: z.string().min(8).max(72),
})

export const CreateEmployeeSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().toLowerCase().max(120),
  password: z.string().min(8).max(72),
})

// Un medio mal escrito ("efectivo", "Caja") quedaría fuera del efectivo en caja: solo se aceptan estos
const cashMethod = z.enum(["Efectivo", "Nequi", "Bancolombia"])

export const CashMovementSchema = z.object({
  type: z.enum(["COMPRA", "GASTO", "BASE_CAJA"]),
  concept: z.string().min(1).max(160),
  amount: z.number().positive().max(1_000_000_000),
  paymentMethod: cashMethod.optional().nullable(),
  notes: z.string().max(400).optional().nullable(),
  restaurantId: objectId,
})

export const EmployeePaymentSchema = z.object({
  userId: objectId,
  restaurantId: objectId,
  salary: z.number().min(0).max(1_000_000_000),
  tip: z.number().min(0).max(1_000_000_000).optional(),
  // con qué se le pagó: el efectivo sale de la caja y se descuenta en el cierre de caja
  paymentMethod: cashMethod.default("Efectivo"),
  notes: z.string().max(400).optional().nullable(),
}).refine(p => p.salary > 0 || (p.tip ?? 0) > 0, { message: "Indica un sueldo o una propina mayor que cero." })

export const ProductSchema = z.object({
  name: z.string().min(1).max(120),
  price: z.number().min(0).max(1_000_000_000),
  unit: z.string().max(40).optional(),
  stock: z.number().int().min(0).max(1_000_000).optional(),
  minStock: z.number().int().min(0).max(1_000_000).optional(),
  categoryId: objectId,
  restaurantId: objectId,
})

export const ProductUpdateSchema = ProductSchema.partial().omit({ restaurantId: true })

export const CategorySchema = z.object({
  name: z.string().min(1).max(80),
  restaurantId: objectId,
})

export const TableSchema = z.object({
  number: z.number().int().min(1).max(10000),
  restaurantId: objectId,
})

export const CreateOrderSchema = z.object({
  tableId: objectId.optional().nullable(),
  restaurantId: objectId,
})

export const AddItemSchema = z.object({
  productId: objectId,
  quantity: z.number().int().min(1).max(1000),
})

export const CloseOrderSchema = z.object({
  paymentMethod: z.enum(["Efectivo", "Nequi", "Bancolombia", "Mixto"]),
  tip: z.number().min(0).max(1_000_000_000).optional(),
  // solo en pago mixto: lo que se pagó en efectivo y por dónde se pagó el resto
  cashAmount: z.number().min(0).max(1_000_000_000).optional(),
  transferMethod: z.enum(["Nequi", "Bancolombia"]).optional(),
})

export const CloseDaySchema = z.object({
  restaurantId: objectId,
})

// Comanda en curso (borrador en Redis): hasta 60 renglones; los repetidos se juntan al guardar
export const ComandaSchema = z.object({
  items: z.array(z.object({
    productId: objectId,
    quantity: z.number().int().min(1).max(1000),
  })).max(60),
})

// Rango de fechas de los reportes: días calendario de Colombia, AAAA-MM-DD, ambos extremos incluidos
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida (AAAA-MM-DD)")
export const ReportQuerySchema = z.object({
  from: day.optional(),
  to: day.optional(),
  categoryId: objectId.optional(),
})

export const SupplierSchema = z.object({
  name: z.string().min(2).max(120),
  contactName: z.string().max(100).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().email().optional().nullable(),
  address: z.string().max(200).optional().nullable(),
})

export const PurchaseSchema = z.object({
  supplierId: objectId,
  items: z.array(z.object({
    productId: objectId,
    quantity: z.number().int().min(1).max(100000),
    unitCost: z.number().positive().max(1000000000),
    expirationDate: z.string().datetime().optional().nullable(),
  })).min(1).refine(
    (items) => new Set(items.map(item => item.productId)).size === items.length,
    { message: "No puedes agregar el mismo producto dos veces en una compra" }
  ),
  paymentMethod: cashMethod.optional().nullable(),
  notes: z.string().max(400).optional().nullable(),
})

export const InventoryWriteOffSchema = z.object({
  productId: objectId,
  lotId: objectId.optional().nullable(),
  quantity: z.number().int().min(1).max(100000),
  reason: z.enum([
    "VENCIMIENTO",
    "DAÑO",
    "PERDIDA",
    "OTRO",
  ]),
  notes: z.string().max(400).optional().nullable(),
})

