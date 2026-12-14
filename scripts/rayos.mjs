// Rayos cerca de las ciudades (GOES-19 GLM) para las alarmas push. Corre cada ~10 min en GitHub Actions
// (lo lanza el Worker de Cloudflare). Escribe lightning.json en la rama "rayos"; el Worker lo lee y avisa.
// Demora real: el satélite publica cada imagen con ~20–25 min de retraso.
import fs from "node:fs";
import path from "node:path";
import { lightningNear } from "./glm.mjs";
import { CITIES } from "./cities.mjs";

const DIR = process.argv[2] || "rayos";
const RADIUS = 25;
const g = await lightningNear(CITIES.map(c => ({ id: c[0], lat: c[1], lon: c[2] })), { fromMin: 40, toMin: 18, radiusKm: RADIUS });
const out = { updated: new Date().toISOString(), frames: g.frames, radiusKm: RADIUS, cities: Object.fromEntries(Object.entries(g.hits).map(([c, hs]) => [c, Object.keys(hs).sort().pop()])) };
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, "lightning.json"), JSON.stringify(out));
console.log(JSON.stringify(out));
