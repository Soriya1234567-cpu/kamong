#!/usr/bin/env node
/**
 * Kamong Menu Photo Fetcher (Wikipedia + Wikimedia Commons -> Local /uploads/menu/)
 *
 * Downloads real, dish-matched photos for all 32 dishes in kamong-menu-template-completed.xlsx,
 * saves them to public/uploads/menu/<slug>.jpg, and updates PostgreSQL menu_items.image_url.
 *
 * Usage on EC2:
 *   cd ~/kamong
 *   node fetch-menu-images.js
 */
const dns = require("dns");
if (typeof dns.setDefaultResultOrder === "function") dns.setDefaultResultOrder("ipv4first");

const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
require("dotenv").config();

let pool = null;
try {
  ({ pool } = require("./src/config/db"));
} catch (_) {
  console.warn("Note: ./src/config/db not found in current folder; will download images only.");
}

const OUT_DIR = path.join(process.cwd(), "public", "uploads", "menu");
fs.mkdirSync(OUT_DIR, { recursive: true });

const USER_AGENT = "KamongMenuPhotoFetcher/1.0 (https://kamong-app.duckdns.org; contact: admin@kamong-app.duckdns.org)";
const DISHES = [
  {
    "name": "Charcoal Pork Broken Rice",
    "slug": "charcoal-pork-broken-rice",
    "wiki": [
      "Bai sach chrouk",
      "Cơm tấm"
    ],
    "commons": [
      "Bai sach chrouk",
      "Cambodian grilled pork rice",
      "Com tam grilled pork"
    ]
  },
  {
    "name": "Iced Khmer Milk Coffee",
    "slug": "iced-khmer-milk-coffee",
    "wiki": [
      "Vietnamese iced coffee",
      "Iced coffee"
    ],
    "commons": [
      "Vietnamese iced coffee condensed milk",
      "Cambodian iced coffee",
      "Iced coffee condensed milk"
    ]
  },
  {
    "name": "Crispy Spring Rolls",
    "slug": "crispy-spring-rolls",
    "wiki": [
      "Chả giò",
      "Spring roll"
    ],
    "commons": [
      "Fried spring rolls",
      "Cha gio spring rolls",
      "Crispy spring rolls"
    ]
  },
  {
    "name": "Fish Amok",
    "slug": "fish-amok",
    "wiki": [
      "Fish amok"
    ],
    "commons": [
      "Fish amok",
      "Amok trey",
      "Cambodian fish amok"
    ]
  },
  {
    "name": "Beef Lok Lak",
    "slug": "beef-lok-lak",
    "wiki": [
      "Shaking beef"
    ],
    "commons": [
      "Beef lok lak",
      "Lok lak Cambodia",
      "Bo luc lac"
    ]
  },
  {
    "name": "Nom Banh Chok",
    "slug": "nom-banh-chok",
    "wiki": [
      "Num banhchok"
    ],
    "commons": [
      "Num banhchok",
      "Nom banh chok",
      "Khmer noodles"
    ]
  },
  {
    "name": "Kuy Teav",
    "slug": "kuy-teav",
    "wiki": [
      "Kuy teav"
    ],
    "commons": [
      "Kuy teav",
      "Kuyteav Phnom Penh",
      "Cambodian noodle soup"
    ]
  },
  {
    "name": "Samlor Korko",
    "slug": "samlor-korko",
    "wiki": [
      "Samlar kako"
    ],
    "commons": [
      "Samlar kako",
      "Samlor korko",
      "Cambodian vegetable soup"
    ]
  },
  {
    "name": "Samlor Machu",
    "slug": "samlor-machu",
    "wiki": [
      "Samlar machu",
      "Canh chua"
    ],
    "commons": [
      "Samlar machu",
      "Samlor machu",
      "Cambodian sour soup",
      "Canh chua"
    ]
  },
  {
    "name": "Chicken Khmer Curry",
    "slug": "chicken-khmer-curry",
    "wiki": [
      "Khmer red curry",
      "Red curry"
    ],
    "commons": [
      "Khmer chicken curry",
      "Cambodian chicken curry",
      "Chicken coconut curry"
    ]
  },
  {
    "name": "Kampot Pepper Crab",
    "slug": "kampot-pepper-crab",
    "wiki": [
      "Kampot pepper"
    ],
    "commons": [
      "Kampot pepper crab",
      "Kep crab pepper",
      "Fried crab green pepper"
    ]
  },
  {
    "name": "Bai Sach Chrouk",
    "slug": "bai-sach-chrouk",
    "wiki": [
      "Bai sach chrouk",
      "Cơm tấm"
    ],
    "commons": [
      "Bai sach chrouk",
      "Grilled pork rice Cambodia",
      "Pork broken rice"
    ]
  },
  {
    "name": "Bai Sach Moan",
    "slug": "bai-sach-moan",
    "wiki": [
      "Hainanese chicken rice"
    ],
    "commons": [
      "Bai sach moan",
      "Cambodian chicken rice",
      "Hainanese chicken rice"
    ]
  },
  {
    "name": "Cha Kroeung Sach Ko",
    "slug": "cha-kroeung-sach-ko",
    "wiki": [
      "Kroeung"
    ],
    "commons": [
      "Cha kroeung",
      "Lemongrass beef stir fry",
      "Cambodian beef stir fry"
    ]
  },
  {
    "name": "Cha Kdam",
    "slug": "cha-kdam",
    "wiki": [
      "Black pepper crab"
    ],
    "commons": [
      "Stir fried crab",
      "Garlic pepper crab",
      "Black pepper crab"
    ]
  },
  {
    "name": "Pleah Sach Ko",
    "slug": "pleah-sach-ko",
    "wiki": [
      "Plea sach ko",
      "Larb"
    ],
    "commons": [
      "Pleah sach ko",
      "Cambodian beef salad",
      "Thai beef salad lime"
    ]
  },
  {
    "name": "Nhoam Svay",
    "slug": "nhoam-svay",
    "wiki": [
      "Green mango salad",
      "Thai salads"
    ],
    "commons": [
      "Green mango salad",
      "Cambodian mango salad",
      "Mango salad Asian"
    ]
  },
  {
    "name": "Cha Mi Suor",
    "slug": "cha-mi-suor",
    "wiki": [
      "Pad woon sen",
      "Glass noodles"
    ],
    "commons": [
      "Pad woon sen",
      "Stir fried glass noodles",
      "Glass noodle stir fry"
    ]
  },
  {
    "name": "Num Pang Pate",
    "slug": "num-pang-pate",
    "wiki": [
      "Num pang",
      "Bánh mì"
    ],
    "commons": [
      "Num pang Cambodia",
      "Banh mi pate sandwich"
    ]
  },
  {
    "name": "Cha Kdam Pkar",
    "slug": "cha-kdam-pkar",
    "wiki": [
      "Crab in Padang sauce",
      "Chilli crab"
    ],
    "commons": [
      "Stir fried crab vegetables",
      "Asian crab stir fry",
      "Fried crab dish"
    ]
  },
  {
    "name": "Ang Dtray-Meuk",
    "slug": "ang-dtray-meuk",
    "wiki": [
      "Squid as food"
    ],
    "commons": [
      "Grilled squid",
      "Grilled squid skewers",
      "Barbecue squid"
    ]
  },
  {
    "name": "Trey Aing",
    "slug": "trey-aing",
    "wiki": [
      "Grilled fish"
    ],
    "commons": [
      "Grilled whole fish Asian",
      "Cambodian grilled fish",
      "Charcoal grilled fish"
    ]
  },
  {
    "name": "Prahok Ktis",
    "slug": "prahok-ktis",
    "wiki": [
      "Prahok"
    ],
    "commons": [
      "Prahok ktis",
      "Prahok Cambodia",
      "Cambodian pork dip vegetables"
    ]
  },
  {
    "name": "Lort Cha",
    "slug": "lort-cha",
    "wiki": [
      "Lort cha"
    ],
    "commons": [
      "Lort cha",
      "Cambodian stir fried noodles egg",
      "Short rice noodles stir fry"
    ]
  },
  {
    "name": "Num Krok",
    "slug": "num-krok",
    "wiki": [
      "Khanom khrok"
    ],
    "commons": [
      "Num krok",
      "Khanom khrok",
      "Coconut rice pancakes"
    ]
  },
  {
    "name": "Nom Plae Ai",
    "slug": "nom-plae-ai",
    "wiki": [
      "Klepon",
      "Onde-onde"
    ],
    "commons": [
      "Num plae ai",
      "Klepon coconut",
      "Glutinous rice balls coconut palm sugar"
    ]
  },
  {
    "name": "Num Ansom Chek",
    "slug": "num-ansom-chek",
    "wiki": [
      "Num ansom"
    ],
    "commons": [
      "Num ansom",
      "Ansom chek",
      "Sticky rice banana leaf Cambodia"
    ]
  },
  {
    "name": "Num Kom",
    "slug": "num-kom",
    "wiki": [
      "Num kom",
      "Bánh ít"
    ],
    "commons": [
      "Num kom",
      "Cambodian banana leaf dumpling",
      "Banh it"
    ]
  },
  {
    "name": "Bing Srong",
    "slug": "bing-srong",
    "wiki": [
      "Chả giò",
      "Lumpia"
    ],
    "commons": [
      "Cambodian fried spring rolls",
      "Vietnamese fried spring rolls",
      "Crispy fried spring rolls"
    ]
  },
  {
    "name": "Teuk Krolok",
    "slug": "teuk-krolok",
    "wiki": [
      "Smoothie",
      "Sinh tố"
    ],
    "commons": [
      "Tropical fruit smoothie",
      "Mango smoothie glass",
      "Cambodian fruit shake"
    ]
  },
  {
    "name": "Teuk Tnaot",
    "slug": "teuk-tnaot",
    "wiki": [
      "Palm wine",
      "Borassus flabellifer"
    ],
    "commons": [
      "Palm juice Cambodia",
      "Sugar palm juice",
      "Toddy palm drink"
    ]
  },
  {
    "name": "Iced Pandan Tea",
    "slug": "iced-pandan-tea",
    "wiki": [
      "Pandanus amaryllifolius",
      "Iced tea"
    ],
    "commons": [
      "Pandan iced tea",
      "Pandan tea glass",
      "Green herbal iced tea"
    ]
  }
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpGetBuffer(urlStr, redirectDepth = 0) {
  return new Promise((resolve, reject) => {
    if (redirectDepth > 5) return reject(new Error("Too many redirects"));
    const u = new URL(urlStr);
    const mod = u.protocol === "http:" ? http : https;
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === "http:" ? 80 : 443),
        path: u.pathname + u.search,
        method: "GET",
        family: 4,
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/json, image/*;q=0.9, */*;q=0.8"
        },
        timeout: 20000
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          res.resume();
          return resolve(httpGetBuffer(nextUrl, redirectDepth + 1));
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode,
            contentType: String(res.headers["content-type"] || ""),
            buffer: Buffer.concat(chunks)
          });
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Request timeout")));
    req.on("error", reject);
    req.end();
  });
}

async function fetchJson(urlStr) {
  const res = await httpGetBuffer(urlStr);
  if (res.status !== 200) return null;
  try {
    return JSON.parse(res.buffer.toString("utf8"));
  } catch {
    return null;
  }
}

function isUsablePhotoUrl(url, title = "") {
  const low = `${url} ${title}`.toLowerCase();
  if (!url || !url.startsWith("http")) return false;
  if (/\.(svg|pdf|tif|tiff|ogg|webm|mp4)\b/.test(low)) return false;
  if (/(flag|map|logo|icon|symbol|coat_of_arms|diagram|chart|portrait|person|people|sign)/.test(low)) return false;
  return true;
}

async function findWikipediaImage(titles) {
  for (const title of titles || []) {
    const apiUrl =
      `https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1` +
      `&prop=pageimages&piprop=thumbnail&pithumbsize=900&titles=${encodeURIComponent(title)}`;
    const data = await fetchJson(apiUrl);
    const pages = data?.query?.pages || {};
    for (const p of Object.values(pages)) {
      const src = p?.thumbnail?.source;
      if (src && isUsablePhotoUrl(src, p.title || "")) {
        return { url: src, source: `Wikipedia: ${p.title}` };
      }
    }
    await sleep(200);
  }
  return null;
}

async function findCommonsImage(queries) {
  for (const q of queries || []) {
    const apiUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&format=json` +
      `&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}` +
      `&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=900`;
    const data = await fetchJson(apiUrl);
    const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99));
    for (const p of pages) {
      const info = p?.imageinfo?.[0];
      const url = info?.thumburl || info?.url;
      const mime = String(info?.mime || "");
      if (url && /^image\/(jpeg|png|webp)$/.test(mime) && isUsablePhotoUrl(url, p.title || "")) {
        return { url, source: `Commons: ${p.title}` };
      }
    }
    await sleep(250);
  }
  return null;
}

async function main() {
  console.log(`Fetching matched food photos for ${DISHES.length} dishes into ${OUT_DIR}...\n`);
  const results = [];
  let updatedDb = 0;

  for (const dish of DISHES) {
    const localRel = `/uploads/menu/${dish.slug}.jpg`;
    const localAbs = path.join(OUT_DIR, `${dish.slug}.jpg`);

    let found = null;
    try {
      found = await findWikipediaImage(dish.wiki);
      if (!found) found = await findCommonsImage(dish.commons);
    } catch (err) {
      console.warn(`  [WARN] Lookup error for "${dish.name}": ${err.message}`);
    }

    if (!found) {
      console.log(`  [MISS] ${dish.name} -> No match found (upload manually via Edit modal)`);
      results.push({ name: dish.name, status: "MISS", file: "" });
      continue;
    }

    try {
      const img = await httpGetBuffer(found.url);
      if (img.status !== 200 || img.buffer.length < 5000 || !img.contentType.startsWith("image/")) {
        throw new Error(`Invalid image response (${img.status}, ${img.contentType}, ${img.buffer.length} bytes)`);
      }
      fs.writeFileSync(localAbs, img.buffer);
      console.log(`  [OK]   ${dish.name} -> ${localRel} (${Math.round(img.buffer.length / 1024)} KB | ${found.source})`);
      results.push({ name: dish.name, status: "OK", file: localRel, source: found.source });

      if (pool) {
        const res = await pool.query(
          `UPDATE menu_items SET image_url = $1, updated_at = NOW() WHERE LOWER(name) = LOWER($2)`,
          [localRel, dish.name]
        );
        updatedDb += res.rowCount || 0;
      }
    } catch (err) {
      console.warn(`  [FAIL] ${dish.name} -> Download failed: ${err.message}`);
      results.push({ name: dish.name, status: "FAIL", file: "" });
    }

    await sleep(300);
  }

  if (pool) await pool.end();

  const okCount = results.filter((r) => r.status === "OK").length;
  const failList = results.filter((r) => r.status !== "OK");
  console.log(`\nDone! Downloaded ${okCount}/${DISHES.length} real dish photos. Updated ${updatedDb} row(s) in PostgreSQL.`);
  if (failList.length > 0) {
    console.log("Dishes needing manual upload:", failList.map((f) => f.name).join(", "));
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
