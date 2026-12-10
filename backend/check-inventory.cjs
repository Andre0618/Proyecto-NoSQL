require("dotenv").config()

const { PrismaClient } = require("@prisma/client")
const prisma = new PrismaClient()

async function main() {
  const products = await prisma.product.findMany({
    where: { stock: { gt: 0 } },
    select: {
      id: true,
      name: true,
      stock: true,
      inventoryLots: {
        select: {
          id: true,
          quantity: true,
          expirationDate: true,
        },
      },
    },
  })

  console.log(JSON.stringify(products, null, 2))
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
