require("dotenv/config");
const prisma = require("./client");
const dummyRoutes = require("../data/routes");

async function main() {
  const hubNames = new Set();
  dummyRoutes.forEach((r) => {
    hubNames.add(r.from);
    hubNames.add(r.to);
  });

  const hubIdByName = new Map();
  for (const name of hubNames) {
    const hub = await prisma.hub.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    hubIdByName.set(name, hub.id);
  }

  await prisma.routeLeg.deleteMany({});

  await prisma.routeLeg.createMany({
    data: dummyRoutes.map((r) => ({
      fromId: hubIdByName.get(r.from),
      toId: hubIdByName.get(r.to),
      fare: r.fare,
      line: r.line,
      status: "approved",
    })),
  });

  console.log(`Seeded ${hubNames.size} hubs and ${dummyRoutes.length} route legs.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
