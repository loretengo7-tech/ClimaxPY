// Convierte el extracto de OpenStreetMap de Paraguay (Geofabrik, filtrado con osmium) en un archivo
// liviano de lugares útiles por categoría. Corre semanalmente en GitHub Actions.
// Datos © colaboradores de OpenStreetMap, licencia ODbL. No se agrega ni inventa nada: solo lo que está en OSM.
import fs from "node:fs";
import readline from "node:readline";

const [, , input, output] = process.argv;
const CATS = {
  hospital: t => t.amenity === "hospital" || t.healthcare === "hospital",
  clinic: t => /^(clinic|doctors)$/.test(t.amenity || "") || /^(clinic|centre|doctor)$/.test(t.healthcare || ""),
  pharmacy: t => t.amenity === "pharmacy" || t.healthcare === "pharmacy",
  fire: t => t.amenity === "fire_station",
  police: t => t.amenity === "police",
  shelter: t => /shelter/.test(t.social_facility || "") || t.emergency === "assembly_point",
  water: t => t.amenity === "drinking_water",
  vet: t => t.amenity === "veterinary"
};
const out = Object.fromEntries(Object.keys(CATS).map(k => [k, []]));
const seen = new Set();

function centroid(g) {
  let sx = 0, sy = 0, n = 0;
  const walk = c => { if (typeof c[0] === "number") { sx += c[0]; sy += c[1]; n++; } else c.forEach(walk); };
  walk(g.coordinates);
  return n ? [sy / n, sx / n] : null;
}
const r6 = x => Math.round(x * 1e5) / 1e5;
const cut = (s, n = 80) => (s ? String(s).slice(0, n) : "");

const rl = readline.createInterface({ input: fs.createReadStream(input) });
for await (let line of rl) {
  line = line.replace(/^\x1e/, "").trim();
  if (!line) continue;
  let f; try { f = JSON.parse(line); } catch { continue; }
  const t = f.properties || {};
  const id = (t["@type"] || "") + "/" + (t["@id"] || "");
  if (seen.has(id)) continue;
  const c = f.geometry && centroid(f.geometry);
  if (!c) continue;
  for (const [k, test] of Object.entries(CATS)) {
    if (!test(t)) continue;
    seen.add(id);
    out[k].push([r6(c[0]), r6(c[1]), cut(t.name), cut(t.phone || t["contact:phone"] || t["emergency:phone"], 40),
      cut([t["addr:street"], t["addr:housenumber"], t["addr:city"]].filter(Boolean).join(" ")), cut(t.opening_hours, 60),
      t.emergency === "yes" ? 1 : 0, cut(t["contact:whatsapp"] || t.whatsapp, 30), t["@timestamp"] ? new Date(/^\d+$/.test(String(t["@timestamp"])) ? t["@timestamp"] * 1000 : t["@timestamp"]).toISOString().slice(0, 10) : "", id]);
    break;
  }
}
const res = { updated: new Date().toISOString(), source: "OpenStreetMap (Geofabrik, extracto Paraguay) · ODbL",
  fields: ["lat", "lon", "name", "phone", "addr", "hours", "emergency", "whatsapp", "edited", "id"], cats: out };
fs.writeFileSync(output, JSON.stringify(res));
console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])), (fs.statSync(output).size / 1024).toFixed(0) + " KB");
