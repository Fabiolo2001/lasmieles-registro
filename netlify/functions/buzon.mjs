// Buzón de picks desde GitHub.
// Claude (o cualquiera con permiso de subida al repositorio) deja archivos JSON en la carpeta
// buzon/ del repositorio. Cada 10 minutos esta función mira si hay commits nuevos y mete en la
// base de datos los picks que aún no estén. No hace falta publicar la web ni tener ningún PC encendido.
//
// Formato de cada archivo (buzon/AAAA-MM-DD-algo.json):
// { "picks": [ { "date": "2026-12-27", "package": "soccer", "section": "vip", "sport": "SOCCER",
//                "event": "Equipo A vs Equipo B", "pick": "Equipo A ML", "betType": "Moneyline",
//                "units": 10, "odds": -110 } ] }
// Cada pick recibe un id fijo (archivo + posición), así que repetir un archivo no duplica nada
// y un pick ya guardado nunca se pisa (si el equipo lo editó o se calificó, se respeta).
import { getStore } from "@netlify/blobs";
import { getDatabase } from "@netlify/database";
import { guardarEstado } from "../lib/estado.mjs";

const REPO = "Fabiolo2001/lasmieles-registro";
const BRANCH = "main";
const PKGS = {
  soccer: ["vip", "pick5"], exclusiva: ["principal", "extra5"], asegurada: ["principal"],
  props: ["mvp", "principal"], free: ["principal"], instagram: ["principal"],
};
const SPORTS = ["MLB", "NHL", "SOCCER", "NBA", "UFC", "NCAAF", "NCAAB", "NFL", "Otro"];
const TYPES = ["Moneyline", "Spread", "Over/Under", "BTTS", "Winner push if tied", "Player prop", "Combinada", "Otro"];

const st = () => getStore({ name: "buzon", consistency: "strong" });

async function gh(path, accept = "application/vnd.github+json") {
  const headers = { accept, "user-agent": "lasmieles-registro", "x-github-api-version": "2022-11-28" };
  const tok = Netlify.env.get("GITHUB_TOKEN");
  if (tok) headers.authorization = "Bearer " + tok;
  const r = await fetch("https://api.github.com/repos/" + REPO + path, { headers });
  if (!r.ok) throw new Error("GitHub " + r.status + " en " + path);
  return accept.includes("raw") || accept.includes("sha") ? r.text() : r.json();
}

function limpiar(p, i, file) {
  const date = String(p.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${file} #${i}: fecha no válida`);
  const pkg = String(p.package || "");
  if (!PKGS[pkg]) throw new Error(`${file} #${i}: paquete no válido (${pkg})`);
  const sec = String(p.section || PKGS[pkg][0]);
  if (!PKGS[pkg].includes(sec)) throw new Error(`${file} #${i}: sección no válida (${sec})`);
  const pick = String(p.pick || "").trim();
  if (!pick) throw new Error(`${file} #${i}: falta la jugada`);
  const odds = p.odds === null || p.odds === undefined || p.odds === "" ? null : Number(p.odds);
  return {
    date, month: date.slice(0, 7), package: pkg, section: sec,
    sport: SPORTS.includes(p.sport) ? p.sport : "Otro",
    event: String(p.event || "").trim(), pick,
    betType: TYPES.includes(p.betType) ? p.betType : "Otro",
    units: Number(p.units) || 0, odds: Number.isFinite(odds) ? odds : null,
    result: "pendiente", photos: [], by: "Claude (buzón)", createdAt: p.createdAt || new Date().toISOString(), ord: i,
  };
}

export default async () => {
  const store = st();
  const last = (await store.get("estado", { type: "json" }).catch(() => null)) || {};
  // Una sola consulta ligera: ¿hay commits nuevos?
  const sha = (await gh("/commits/" + BRANCH, "application/vnd.github.sha")).trim();
  if (sha && sha === last.sha) { console.log("buzón sin cambios"); return; }

  let files = [];
  try { files = (await gh("/contents/buzon?ref=" + BRANCH)).filter((f) => f.type === "file" && f.name.endsWith(".json")); }
  catch (e) { if (!String(e.message).includes("404")) throw e; }

  const hechos = last.files || {};
  const sql = getDatabase().sql;
  let nuevos = 0;
  const errores = [];
  for (const f of files) {
    if (hechos[f.name] === f.sha) continue;
    try {
      const doc = JSON.parse(await gh("/contents/buzon/" + encodeURIComponent(f.name) + "?ref=" + BRANCH, "application/vnd.github.raw+json"));
      const lista = Array.isArray(doc) ? doc : doc.picks;
      if (!Array.isArray(lista)) throw new Error(f.name + ": falta la lista de picks");
      const base = f.name.replace(/\.json$/, "").replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 60);
      const limpios = lista.map((p, i) => limpiar(p, i, f.name)); // si uno falla, no entra ninguno del archivo
      for (let i = 0; i < limpios.length; i++) {
        const d = limpios[i];
        const id = "bz-" + base + "-" + i;
        const r = await sql`INSERT INTO picks (id, month, date, data, updated_at)
          VALUES (${id}, ${d.month}, ${d.date}, ${JSON.stringify(d)}::jsonb, now())
          ON CONFLICT (id) DO NOTHING RETURNING id`;
        if (r.length) nuevos++;
      }
      hechos[f.name] = f.sha;
    } catch (e) {
      errores.push(e.message);
      console.error("buzón", e.message);
    }
  }
  await store.setJSON("estado", { sha, files: hechos, at: Date.now(), errores });
  if (nuevos) await guardarEstado({ cambio: Date.now(), nextAt: 0 }); // la revisión de resultados los vincula a su partido
  console.log("buzón", JSON.stringify({ nuevos, errores }));
};

export const config = { schedule: "*/10 * * * *" };
