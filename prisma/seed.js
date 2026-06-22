/**
 * Seed script — inserts 200,000 realistic product records in batches.
 *
 * Run with: npm run seed
 *
 * Strategy:
 *   - Generate data in JavaScript arrays (fast, no I/O per row)
 *   - Insert using prisma.product.createMany() in batches of 5,000
 *   - 200,000 rows ÷ 5,000 per batch = 40 network round trips
 *   - Each batch is a single multi-row INSERT — very efficient
 */

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// ── Realistic product data ────────────────────────────────────────────────────

const CATEGORIES = [
  "Electronics",
  "Clothing",
  "Books",
  "Home & Garden",
  "Sports",
  "Toys",
  "Beauty",
  "Automotive",
  "Food & Grocery",
  "Health",
];

// Adjectives and nouns used to generate realistic-sounding product names
const ADJECTIVES = [
  "Premium", "Ultra", "Pro", "Smart", "Wireless", "Portable", "Compact",
  "Deluxe", "Advanced", "Essential", "Classic", "Modern", "Slim", "Heavy-Duty",
  "Eco-Friendly", "High-Performance", "Lightweight", "Durable", "Ergonomic",
  "Budget-Friendly",
];

const PRODUCT_NAMES_BY_CATEGORY = {
  Electronics: [
    "Bluetooth Speaker", "Noise-Cancelling Headphones", "USB-C Hub", "4K Monitor",
    "Mechanical Keyboard", "Webcam", "Laptop Stand", "Power Bank", "Smart Watch",
    "Wireless Charger", "LED Desk Lamp", "Graphics Card", "SSD Drive", "RAM Module",
    "Gaming Mouse", "VR Headset", "Action Camera", "Drone", "Smart Thermostat",
  ],
  Clothing: [
    "Running Shoes", "Denim Jacket", "Yoga Pants", "Graphic T-Shirt", "Hoodie",
    "Formal Shirt", "Sneakers", "Chino Trousers", "Windbreaker", "Polo Shirt",
    "Leather Belt", "Wool Sweater", "Summer Dress", "Cargo Shorts", "Raincoat",
  ],
  Books: [
    "Design Patterns", "Clean Code", "Atomic Habits", "The Pragmatic Programmer",
    "System Design Interview", "You Don't Know JS", "Deep Work", "The Lean Startup",
    "Eloquent JavaScript", "Database Internals", "The Phoenix Project",
    "Introduction to Algorithms", "Refactoring", "Domain-Driven Design",
  ],
  "Home & Garden": [
    "Air Purifier", "Robot Vacuum", "Coffee Maker", "Blender", "Instant Pot",
    "Stand Mixer", "Knife Set", "Cast Iron Skillet", "Cutting Board",
    "Garden Hose", "Succulent Planter", "Storage Rack", "Wall Clock",
    "Throw Pillow", "Candle Set",
  ],
  Sports: [
    "Yoga Mat", "Resistance Bands", "Dumbbell Set", "Jump Rope", "Pull-Up Bar",
    "Foam Roller", "Water Bottle", "Running Belt", "Gym Gloves", "Treadmill",
    "Cycling Helmet", "Tennis Racket", "Basketball", "Swimming Goggles",
  ],
  Toys: [
    "LEGO Building Set", "Remote Control Car", "Board Game", "Puzzle",
    "Stuffed Animal", "Action Figure", "Play-Doh Set", "Slime Kit",
    "Magnetic Tiles", "Science Experiment Kit", "Card Game", "Telescope",
  ],
  Beauty: [
    "Facial Serum", "Moisturizer", "Sunscreen SPF 50", "Eye Cream",
    "Lip Balm", "Sheet Mask", "Face Wash", "Toner", "Exfoliating Scrub",
    "Hair Oil", "Shampoo", "Conditioner", "Nail Polish", "Foundation",
  ],
  Automotive: [
    "Car Phone Mount", "Dash Cam", "Jump Starter", "Tire Inflator",
    "Car Vacuum", "Seat Covers", "Steering Wheel Cover", "Floor Mats",
    "Car Wax", "Windshield Wipers", "OBD2 Scanner", "USB Car Charger",
  ],
  "Food & Grocery": [
    "Organic Coffee Beans", "Green Tea", "Protein Powder", "Granola Bar",
    "Olive Oil", "Almond Butter", "Mixed Nuts", "Dark Chocolate",
    "Honey", "Apple Cider Vinegar", "Oat Milk", "Sparkling Water",
  ],
  Health: [
    "Vitamin D3", "Omega-3 Fish Oil", "Multivitamin", "Probiotic Supplement",
    "Melatonin", "Zinc Tablets", "Magnesium Glycinate", "Collagen Peptides",
    "Blood Pressure Monitor", "Pulse Oximeter", "Digital Thermometer",
    "First Aid Kit", "Heating Pad",
  ],
};

// ── Utility helpers ───────────────────────────────────────────────────────────

/** Pick a random element from an array */
function randomFrom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Generate a random decimal price between min and max (2 decimal places) */
function randomPrice(min = 1.0, max = 999.99) {
  return parseFloat((Math.random() * (max - min) + min).toFixed(2));
}

/**
 * Generate a random timestamp within the last N days.
 * Using a 2-year window ensures meaningful ordering spread across the dataset.
 */
function randomTimestamp(daysBack = 730) {
  const now = Date.now();
  const msBack = daysBack * 24 * 60 * 60 * 1000;
  return new Date(now - Math.floor(Math.random() * msBack));
}

/** Generate a realistic product name by combining adjective + base name */
function randomProductName(category) {
  const base = randomFrom(PRODUCT_NAMES_BY_CATEGORY[category]);
  // 60% chance of prepending an adjective for variety
  if (Math.random() < 0.6) {
    return `${randomFrom(ADJECTIVES)} ${base}`;
  }
  return base;
}

// ── Seed logic ────────────────────────────────────────────────────────────────

const TOTAL_RECORDS = 200_000;
const BATCH_SIZE = 5_000;

async function seed() {
  console.log(`Starting seed: ${TOTAL_RECORDS.toLocaleString()} products in batches of ${BATCH_SIZE.toLocaleString()}...`);
  const seedStart = Date.now();

  let totalInserted = 0;
  const batches = Math.ceil(TOTAL_RECORDS / BATCH_SIZE);

  for (let batchIndex = 0; batchIndex < batches; batchIndex++) {
    const batchSize = Math.min(BATCH_SIZE, TOTAL_RECORDS - totalInserted);

    // Build the batch in memory — much faster than one-by-one inserts
    const batch = [];
    for (let i = 0; i < batchSize; i++) {
      const category = randomFrom(CATEGORIES);
      const timestamp = randomTimestamp();

      batch.push({
        name: randomProductName(category),
        category,
        price: randomPrice(),
        // Explicitly set both timestamps so ordering is spread realistically.
        // Without this, all rows would share the same created_at/updated_at
        // which makes pagination testing meaningless.
        created_at: timestamp,
        updated_at: timestamp,
      });
    }

    await prisma.product.createMany({ data: batch });

    totalInserted += batchSize;
    const elapsed = ((Date.now() - seedStart) / 1000).toFixed(1);
    console.log(
      `  Batch ${batchIndex + 1}/${batches} — inserted ${totalInserted.toLocaleString()} / ${TOTAL_RECORDS.toLocaleString()} (${elapsed}s elapsed)`
    );
  }

  const totalElapsed = ((Date.now() - seedStart) / 1000).toFixed(1);
  console.log(`\nSeed complete. ${TOTAL_RECORDS.toLocaleString()} products inserted in ${totalElapsed}s.`);
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
