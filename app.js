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

function calculadora(c) {
  const clave = "cotizacion:" + c.codigo;
  const datos = leer(clave);
  datos.precios = datos.precios || {};
  const productos = c.productos || [];
  const resultado = el("div", { className: "resultado" });

  function calcular() {
    const faltan = productos.filter((_, i) => !(datos.precios[i] > 0)).length;
    resultado.className = "resultado";
    if (!productos.length || faltan) {
      resultado.textContent = productos.length ? `Ingresa el precio de ${faltan} producto(s) para calcular.` : "Sin detalle de productos todavía.";
      return;
    }
    const costo = productos.reduce((s, p, i) => s + datos.precios[i] * (p.cantidad || 0), 0) + (datos.despacho || 0);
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
    oninput: (e) => { alCambiar(e.target.value === "" ? undefined : Number(e.target.value)); guardar(clave, datos); calcular(); },
  });

  const filas = productos.map((p, i) => {
    const enlace = el("a", { href: enlaceML(p.nombre), target: "_blank", rel: "noopener noreferrer", textContent: "Buscar en Mercado Libre ↗" });
    const busqueda = el("input", { type: "text", value: p.nombre, oninput: (e) => { enlace.href = enlaceML(e.target.value); } });
    return el("div", { className: "producto" },
      el("b", {}, `${p.cantidad ?? "s/d"} ${p.unidad} · ${p.nombre}`),
      p.descripcion && el("div", { className: "nota" }, p.descripcion),
      el("div", { className: "fila" },
        el("label", { className: "ancho" }, "Texto a buscar", busqueda),
        el("label", {}, "Precio unitario con IVA", numero(datos.precios[i], (v) => { datos.precios[i] = v; }))),
      el("div", { className: "fila" }, enlace));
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
  const detalle = el("details", {},
    el("summary", {},
      el("b", {}, c.nombre,
        nueva && el("span", { className: "etiqueta" }, "Nueva"),
        horas < 24 && el("span", { className: "etiqueta urgente" }, "Cierra pronto")),
      el("div", { className: "datos" },
        el("span", {}, c.organismo), el("span", {}, "Cierra: " + fecha(c.cierre)),
        el("span", {}, "Monto: " + pesos(c.monto)), el("span", {}, `Ofertas: ${c.ofertas ?? "s/d"}`),
        el("span", {}, c.llamado === 2 ? "Segundo llamado" : "Primer llamado"))));
  // El cuerpo se construye al abrir, para que la lista cargue rápido
  detalle.addEventListener("toggle", () => {
    if (!detalle.open || detalle.querySelector(".cuerpo")) return;
    detalle.append(el("div", { className: "cuerpo" },
      el("div", {}, "Código: ", el("b", {}, c.codigo), c.unidad ? " · " + c.unidad : ""),
      c.descripcion && el("p", {}, c.descripcion),
      el("div", { className: "nota" }, `Entrega: ${c.direccion || "s/d"} · Plazo: ${c.plazo_dias ?? "s/d"} días · Adjuntos: ${c.adjuntos ?? "s/d"}`),
      calculadora(c)));
  });
  return detalle;
}

function filtrar() {
  const palabras = $("buscar").value.split(",").map((p) => normal(p.trim())).filter(Boolean);
  const orden = {
    cierre: (a, b) => momento(a.cierre) - momento(b.cierre),
    nuevas: (a, b) => momento(b.publicado) - momento(a.publicado),
    monto: (a, b) => (b.monto || 0) - (a.monto || 0),
    ofertas: (a, b) => (a.ofertas ?? 999) - (b.ofertas ?? 999),
  }[$("orden").value];
  return compras
    .filter((c) => momento(c.cierre) > Date.now() && (!palabras.length || palabras.some((p) => c.texto.includes(p))))
    .sort(orden);
}

let actualizado = null;
function pintar() {
  const lista = filtrar();
  $("lista").replaceChildren(...lista.slice(0, visibles).map(tarjeta));
  $("mas").hidden = lista.length <= visibles;
  $("estado").textContent = `${lista.length} oportunidades abiertas · datos actualizados el ${fecha(actualizado)}`;
}

async function iniciar() {
  try {
    const r = await fetch("data/compras.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const datos = await r.json();
    actualizado = datos.actualizado;
    compras = datos.compras.map((c) => ({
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
iniciar();
