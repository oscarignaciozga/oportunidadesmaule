"use strict";

const $ = (id) => document.getElementById(id);
const IVA = 1.19;
const POR_PAGINA = 40;
let compras = [];
let visibles = POR_PAGINA;

const pesos = (v) => v == null ? "s/d" : "$" + Math.round(v).toLocaleString("es-CL");
// La API entrega la hora de Chile como "AAAA-MM-DD HH:MM", sin zona
const momento = (iso) => new Date(String(iso).replace(" ", "T"));
const fecha = (iso) => iso ? momento(iso).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" }) : "s/d";
const normal = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Crea elementos con textContent: el texto de la API nunca se interpreta como HTML
function el(etiqueta, atributos = {}, ...hijos) {
  const nodo = Object.assign(document.createElement(etiqueta), atributos);
  nodo.append(...hijos.filter((h) => h != null && h !== false));
  return nodo;
}

const leer = (clave) => { try { return JSON.parse(localStorage.getItem(clave)) || {}; } catch { return {}; } };
const guardar = (clave, valor) => { try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ } };

const enlaceML = (texto) =>
  "https://listado.mercadolibre.cl/" + encodeURIComponent(normal(texto).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80));

// Precios de referencia con IVA, vistos en buscadores el 12-12-2026. Son aproximados: confírmalos antes de cotizar.
// "si": todas deben calzar; "no": descarta. Se compara contra nombre + descripción sin tildes.
const ML = "https://listado.mercadolibre.cl/";
const OTRO_COLOR = /colores|color(?! blanco)|termo|lamina|archivador|sobre|carpeta|esteril|opalina|cartulina|adhesiv|fotograf|(1[2-9]|[2-9])\d0 ?g/;
const REFERENCIAS = [
  { si: [/10 colores/, /250/], precio: 5698, fuente: "https://diazol.cl/papeles-spectra-mix/346-papel-spectra-mix-75-y-80-g-carta-resma-250-uds.html" },
  { si: [/resma|fotocopia|impresion/, /oficio/], no: OTRO_COLOR, precio: 5500, fuente: "https://www.mercadolibre.cl/resma-oficio-equalit-500-hojas-color-blanco/p/MLC21674138" },
  { si: [/resma|fotocopia|impresion/, /\bcarta\b/], no: OTRO_COLOR, precio: 4550, fuente: "https://ekolin.cl/producto/resma-carta-500-hojas-75-gr-epaper/" },
  { si: [/higienico/, /40 ?m/], precio: 780, fuente: "https://www.lider.cl/supermercado/product/sku/1340555/elite-papel-higienico-doble-hoja-ultra-40-mt" },
  { si: [/corchetera/, /metalica/, /20 hojas/], precio: 2790, fuente: "https://www.dimeiggs.cl/escolar/complementos-escolares/corchetes-corcheteras-y-perforadoras.html" },
  { si: [/corchete/, /5\.?000/], no: /corchetera/, precio: 1290, fuente: "https://www.dimeiggs.cl/corchete-estandar-26-06-5000-unidades-rhein/p" },
  { si: [/archivador/, /oficio/], no: /carpeta|caja/, precio: 3450, fuente: "https://libreriabulnes.cl/tienda/archivador-lomo-ancho-oficio-burdeo-torre/" },
  { si: [/caja/, /archivo/, /americana/], precio: 3640, fuente: "https://vieri.cl/42195-caja-archivo-americana-nuovo-25.html" },
  { si: [/pila/, /\baaa\b/], no: /pack|blister|caja de|recargable|puntero/, precio: 285, fuente: "https://www.meiggsstore.cl/product?id=1286&k=pilas" },
  { si: [/pila/, /\baa\b/], no: /pack|blister|caja de|recargable|puntero/, precio: 325, fuente: "https://www.meiggsstore.cl/product?id=1286&k=pilas" },
  { si: [/cr ?2032/], no: /pack|blister|caja de/, precio: 1000, fuente: "https://www.todopilas.cl/categoria-producto/pilas-de-reloj/pilas-cr/" },
  { si: [/t664/, /negr/], precio: 11990, fuente: "https://www.paris.cl/botella-de-tinta-epson-t664-negro-t664120-MK4TGH9ZGW.html" },
  { si: [/lapiz pasta|boligrafo/, /azul/, /1[.,]0+ ?mm/], no: /caja|pack|set|paquete/, precio: 160, fuente: "https://www.libreriagiorgio.cl/index.php/ProductoDatos/Detalles?codigo=02041351" },
  { si: [/termolamina/, /oficio/, /100/], precio: 11550, fuente: ML + "laminas-termolaminar-oficio-125-mic" },
  { si: [/termic/, /80 ?(mm )?x ?80/], precio: 1250, fuente: "https://www.dipy.cl/collections/papel-termico" },
  { si: [/libro/, /acta/, /400/], precio: 11529, fuente: "https://www.dipy.cl/products/libro-adm-acta-400hj-lin-l33c-a21-8-al3-5-rem" },
];

function referencia(p) {
  const t = normal(p.nombre + " " + p.descripcion);
  return REFERENCIAS.find((r) => r.si.every((x) => x.test(t)) && !(r.no && r.no.test(t)));
}

// Solo distribución de bienes: se descartan los servicios
function esServicio(c) {
  const n = normal(c.nombre);
  if (/^\W*(ag:? *)?(serv\.|(servicios?|mantencion|mantenimiento|reparacion|instalacion|arriendo|capacitacion|examen|inspeccion|certificacion|traslado|movilizacion|produccion|coff?ee?|catering|visita|confeccion)\b)/.test(n)) return true;
  if (/\bservicios? (de|integral)(?! (salud|urgencia|pediatr|medicina|farmacia))|(\by|\be|\bcon|\bmas) instalacion|instalacion (y|e) provision|mantencion (preventiva|correctiva|por)|instalacion y habilitacion/.test(n)) return true;
  const productos = c.productos || [];
  return productos.filter((p) => /^(servicios?\b|produccion de eventos|examenes|arriendo|alquiler)/.test(normal(p.nombre))).length * 2 > productos.length;
}

const clave = (c) => "cotizacion:" + c.codigo;

function evaluar(c) {
  const datos = leer(clave(c));
  const productos = c.productos || [];
  const precios = productos.map((p, i) => datos.precios?.[i] > 0 ? datos.precios[i] : referencia(p)?.precio);
  const con = precios.filter((v) => v > 0).length;
  const costo = productos.reduce((s, p, i) => s + (precios[i] || 0) * (p.cantidad || 0), 0) + (datos.despacho || 0);
  const r = { precios, con, total: productos.length, costo, estado: "sin", margen: null, ganancia: null };
  if (!con || !c.monto) return r;
  if (costo >= c.monto) r.estado = "no";
  else if (con < productos.length) r.estado = con * 2 >= productos.length ? "completar" : "sin";
  else {
    r.margen = Math.round((c.monto / costo - 1) * 100);
    r.ganancia = (c.monto - costo) / IVA;
    r.estado = r.margen > 150 ? "revisar" : r.margen >= 15 ? "conviene" : "bajo";
  }
  return r;
}

const ETIQUETAS = {
  conviene: (r) => `Conviene · hasta ${r.margen} %`,
  completar: (r) => `Prometedora · faltan ${r.total - r.con} precio(s)`,
  revisar: () => "Revisar precios y cantidades",
  bajo: (r) => `Margen bajo · ${r.margen} %`,
  no: () => "No conviene",
  sin: () => "Sin evaluar",
};
const PESO = { conviene: 0, completar: 1, revisar: 2, bajo: 3, sin: 4, no: 5 };

function calculadora(c, alEvaluar) {
  const datos = leer(clave(c));
  datos.precios = datos.precios || {};
  const productos = c.productos || [];
  const resultado = el("div", { className: "resultado" });

  function calcular() {
    const precio = evaluar(c).precios;
    const faltan = precio.filter((v) => !(v > 0)).length;
    resultado.className = "resultado";
    if (!productos.length || faltan) {
      resultado.textContent = productos.length ? `Ingresa el precio de ${faltan} producto(s) para calcular.` : "Sin detalle de productos todavía.";
      return;
    }
    const costo = productos.reduce((s, p, i) => s + precio[i] * (p.cantidad || 0), 0) + (datos.despacho || 0);
    const margen = datos.margen ?? 25;
    const oferta = costo * (1 + margen / 100);
    const ganancia = (oferta - costo) / IVA;
    const cabe = c.monto == null ? null : oferta <= c.monto;
    resultado.classList.add(cabe === false ? "no" : "ok");
    resultado.replaceChildren(
      el("div", {}, `Costo total (IVA incluido): ${pesos(costo)}`),
      el("div", {}, el("b", {}, `Cotizar: ${pesos(oferta)} con IVA (${pesos(oferta / IVA)} neto)`)),
      el("div", {}, `Ganancia neta estimada: ${pesos(ganancia)}`),
      el("div", {}, cabe == null ? "El comprador no informa monto disponible." :
        cabe ? `Cabe en el monto disponible (${pesos(c.monto)}).` :
          `Supera el monto disponible (${pesos(c.monto)}). Margen máximo posible: ${Math.round((c.monto / costo - 1) * 100)} %.`));
  }

  const numero = (valor, alCambiar) => el("input", {
    type: "number", min: "0", value: valor ?? "",
    oninput: (e) => { alCambiar(e.target.value === "" ? undefined : Number(e.target.value)); guardar(clave(c), datos); calcular(); alEvaluar(); },
  });

  const filas = productos.map((p, i) => {
    const enlace = el("a", { href: enlaceML(p.nombre), target: "_blank", rel: "noopener noreferrer", textContent: "Buscar en Mercado Libre ↗" });
    const busqueda = el("input", { type: "text", value: p.nombre, oninput: (e) => { enlace.href = enlaceML(e.target.value); } });
    return el("div", { className: "producto" },
      el("b", {}, `${p.cantidad ?? "s/d"} ${p.unidad} · ${p.nombre}`),
      p.descripcion && el("div", { className: "nota" }, p.descripcion),
      el("div", { className: "fila" },
        el("label", { className: "ancho" }, "Texto a buscar", busqueda),
        el("label", {}, "Precio unitario con IVA", numero(datos.precios[i] ?? referencia(p)?.precio, (v) => { datos.precios[i] = v; }))),
      el("div", { className: "fila enlaces" }, enlace,
        referencia(p) && el("a", { href: referencia(p).fuente, target: "_blank", rel: "noopener noreferrer", textContent: `Precio de referencia: ${pesos(referencia(p).precio)} ↗` })));
  });

  calcular();
  return el("div", {}, ...filas,
    productos.length ? el("div", { className: "totales" },
      el("label", {}, "Despacho total con IVA", numero(datos.despacho, (v) => { datos.despacho = v; })),
      el("label", {}, "Margen sobre el costo %", numero(datos.margen ?? 25, (v) => { datos.margen = v; }))) : null,
    resultado);
}

function tarjeta(c) {
  const horas = (momento(c.cierre) - Date.now()) / 36e5;
  const nueva = Date.now() - momento(c.publicado) < 864e5;
  const insignia = el("span", {});
  const actualizar = () => {
    const r = evaluar(c);
    insignia.className = "insignia " + r.estado;
    insignia.textContent = ETIQUETAS[r.estado](r);
  };
  actualizar();
  const detalle = el("details", {},
    el("summary", {},
      el("div", { className: "principal" },
        el("b", {}, c.nombre,
          nueva && el("span", { className: "etiqueta" }, "Nueva"),
          horas < 24 && el("span", { className: "etiqueta urgente" }, "Cierra pronto")),
        el("div", { className: "datos" },
          el("span", {}, c.organismo), el("span", {}, "Cierra: " + fecha(c.cierre)),
          el("span", {}, `${(c.productos || []).length} producto(s)`), el("span", {}, `Ofertas: ${c.ofertas ?? "s/d"}`))),
      el("div", { className: "lado" }, el("b", { className: "monto" }, pesos(c.monto)), insignia)));
  // Con el mismo "name", el navegador deja abierta solo una a la vez
  detalle.setAttribute("name", "compra");
  // El cuerpo se construye al abrir, para que la lista cargue rápido
  detalle.addEventListener("toggle", () => {
    if (!detalle.open) return;
    if (!detalle.querySelector(".cuerpo")) {
      detalle.append(el("div", { className: "cuerpo" },
        el("div", {}, "Código: ", el("b", {}, c.codigo), c.unidad ? " · " + c.unidad : "", c.llamado === 2 ? " · Segundo llamado" : ""),
        c.descripcion && el("p", {}, c.descripcion),
        el("div", { className: "nota" }, `Entrega: ${c.direccion || "s/d"} · Plazo: ${c.plazo_dias ?? "s/d"} días · Adjuntos: ${c.adjuntos ?? "s/d"}`),
        calculadora(c, actualizar)));
    }
    detalle.scrollIntoView({ block: "nearest" });
  });
  return detalle;
}

let vista = "recomendadas";

function filtrar() {
  const palabras = $("buscar").value.split(",").map((p) => normal(p.trim())).filter(Boolean);
  const orden = {
    atractivo: (a, b) => PESO[a.ev.estado] - PESO[b.ev.estado] || (b.ev.ganancia || 0) - (a.ev.ganancia || 0) ||
      b.ev.con / (b.ev.total || 1) - a.ev.con / (a.ev.total || 1) || momento(a.cierre) - momento(b.cierre),
    cierre: (a, b) => momento(a.cierre) - momento(b.cierre),
    nuevas: (a, b) => momento(b.publicado) - momento(a.publicado),
    monto: (a, b) => (b.monto || 0) - (a.monto || 0),
    ofertas: (a, b) => (a.ofertas ?? 999) - (b.ofertas ?? 999),
  }[$("orden").value];
  const abiertas = compras
    .filter((c) => momento(c.cierre) > Date.now())
    .map((c) => ({ ...c, ev: evaluar(c) }));
  const recomendada = (c) => c.ev.estado === "conviene" || c.ev.estado === "completar";
  $("n-recomendadas").textContent = abiertas.filter(recomendada).length;
  $("n-todas").textContent = abiertas.length;
  return abiertas
    .filter((c) => (vista === "todas" || recomendada(c)) && (!palabras.length || palabras.some((p) => c.texto.includes(p))))
    .sort(orden);
}

let actualizado = null;
let descartadas = 0;
function pintar() {
  const lista = filtrar();
  $("lista").replaceChildren(...lista.slice(0, visibles).map(tarjeta));
  $("mas").hidden = lista.length <= visibles;
  $("estado").textContent = `${lista.length} compra(s) · ${descartadas} servicios descartados · datos del ${fecha(actualizado)}` +
    (lista.length ? "" : vista === "recomendadas" ? ". No hay recomendadas con este filtro: revisa la pestaña Todas." : "");
}

async function iniciar() {
  try {
    const r = await fetch("data/compras.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const datos = await r.json();
    actualizado = datos.actualizado;
    const bienes = datos.compras.filter((c) => !esServicio(c));
    descartadas = datos.compras.length - bienes.length;
    compras = bienes.map((c) => ({
      ...c,
      texto: normal([c.codigo, c.nombre, c.organismo, c.descripcion, ...(c.productos || []).map((p) => p.nombre + " " + p.descripcion)].join(" ")),
    }));
    pintar();
  } catch (e) {
    $("estado").className = "nota error";
    $("estado").textContent = "Todavía no hay datos o no se pudieron cargar (" + e.message + ").";
  }
}

const reiniciar = () => { visibles = POR_PAGINA; pintar(); };
$("buscar").addEventListener("input", reiniciar);
$("orden").addEventListener("change", reiniciar);
$("mas").addEventListener("click", () => { visibles += POR_PAGINA; pintar(); });
for (const boton of document.querySelectorAll("[data-vista]")) {
  boton.addEventListener("click", () => {
    vista = boton.dataset.vista;
    for (const b of document.querySelectorAll("[data-vista]")) b.setAttribute("aria-pressed", b === boton);
    reiniciar();
  });
}
iniciar();
