require("dotenv").config()
const { PrismaClient } = require("@prisma/client")

const prisma = new PrismaClient()

async function main() {
  const products = await prisma.product.findMany({
    take: 1,
    select: {
      id: true,
      name: true,
      stock: true,
    },
  })

  console.log("MongoDB funciona correctamente.")
  console.log(products)
}

main()
  .catch((error) => {
    console.error("Error al consultar MongoDB:")
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })