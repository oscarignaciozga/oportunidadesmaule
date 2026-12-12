"""Descarga las compras ágiles publicadas en la Región del Maule a data/compras.json.

El ticket se lee de la variable MP_TICKET o del archivo ~/.mp_ticket.
Nunca se escribe en los datos ni en el repositorio.
"""
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://api2.mercadopublico.cl/v2/compra-agil"
REGION = 7  # Maule
INTENTOS = 5
MAX_DETALLES = 300  # tope de consultas de detalle por ejecución, para cuidar la cuota
SALIDA = Path(__file__).resolve().parent / "data" / "compras.json"


class SinCuota(Exception):
    pass


def leer_ticket():
    ticket = os.environ.get("MP_TICKET", "").strip()
    archivo = Path.home() / ".mp_ticket"
    if not ticket and archivo.exists():
        ticket = archivo.read_text().strip()
    if not ticket:
        raise SystemExit("Falta el ticket: define MP_TICKET o crea ~/.mp_ticket")
    return ticket


def consultar(url, ticket):
    pedido = urllib.request.Request(url, headers={"ticket": ticket, "User-Agent": "buscador-compras-agiles/1.0"})
    for intento in range(1, INTENTOS + 1):
        try:
            with urllib.request.urlopen(pedido, timeout=40) as r:
                return json.load(r)["payload"]
        except urllib.error.HTTPError as e:
            if e.code == 429:
                # El límite se recarga solo: se respeta Retry-After si la espera es corta
                espera = int(e.headers.get("Retry-After") or 30)
                print(f"Límite de solicitudes: la API pide esperar {espera} s", flush=True)
                if espera > 120 or intento == INTENTOS:
                    raise SinCuota()
                time.sleep(espera)
                continue
            if e.code in (401, 403):
                raise SystemExit(f"La API rechazó el ticket (HTTP {e.code})")
            if e.code < 500 or intento == INTENTOS:
                raise
        except (OSError, ValueError):  # red, tiempo agotado o respuesta incompleta
            if intento == INTENTOS:
                raise
        time.sleep(5 * intento)


def listar(ticket):
    pagina, items = 1, []
    while True:
        consulta = urllib.parse.urlencode({"estado": "publicada", "region": REGION,
                                           "tamano_pagina": 50, "numero_pagina": pagina})
        datos = consultar(f"{BASE}?{consulta}", ticket)
        items += datos["items"]
        if pagina >= datos["paginacion"]["total_paginas"]:
            return items
        pagina += 1
        time.sleep(0.3)


def resumir(item):
    fechas, montos, inst = item.get("fechas") or {}, item.get("montos") or {}, item.get("institucion") or {}
    return {
        "codigo": item["codigo"],
        "nombre": item.get("nombre") or "",
        "organismo": inst.get("organismo_comprador") or "",
        "unidad": inst.get("unidad_compra") or "",
        "publicado": fechas.get("fecha_publicacion"),
        "cierre": fechas.get("fecha_cierre"),
        "cambio": fechas.get("fecha_ultimo_cambio"),
        "monto": montos.get("monto_disponible_clp"),
        "llamado": (item.get("convocatoria") or {}).get("estado_convocatoria"),
        "ofertas": (item.get("resumen") or {}).get("total_ofertas_recibidas"),
    }


def agregar_detalle(compra, ticket):
    d = consultar(f"{BASE}/{urllib.parse.quote(compra['codigo'])}", ticket)
    entrega = d.get("entrega") or {}
    compra["descripcion"] = d.get("descripcion") or ""
    compra["direccion"] = entrega.get("direccion_entrega") or ""
    compra["plazo_dias"] = entrega.get("plazo_entrega_dias")
    compra["adjuntos"] = len(d.get("documentos") or [])
    compra["productos"] = [{"nombre": p.get("nombre") or "", "descripcion": p.get("descripcion") or "",
                            "cantidad": p.get("cantidad"), "unidad": p.get("unidad_medida") or ""}
                           for p in d.get("productos_solicitados") or []]


def guardar(compras):
    SALIDA.parent.mkdir(exist_ok=True)
    salida = {"actualizado": datetime.now(timezone.utc).isoformat(timespec="seconds"), "region": "Maule", "compras": compras}
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False), encoding="utf-8")


def main():
    ticket = leer_ticket()
    previas = {}
    if SALIDA.exists():
        previas = {c["codigo"]: c for c in json.loads(SALIDA.read_text(encoding="utf-8"))["compras"]}

    compras, pedidos, sin_cuota = [], 0, False
    try:
        items = listar(ticket)
    except (OSError, ValueError, KeyError, SinCuota) as e:
        if not previas:
            raise
        print(f"::warning::No se pudo consultar la lista ({e!r}). Se mantienen los datos anteriores.")
        return
    for posicion, item in enumerate(items):
        compra = resumir(item)
        antes = previas.get(compra["codigo"])
        if antes and "productos" in antes and antes.get("cambio") == compra["cambio"]:
            compra.update({k: antes[k] for k in ("descripcion", "direccion", "plazo_dias", "adjuntos", "productos")})
        elif pedidos < MAX_DETALLES and not sin_cuota:
            try:
                agregar_detalle(compra, ticket)
                pedidos += 1
                time.sleep(1)
            except SinCuota:
                sin_cuota = True
            except (OSError, ValueError, KeyError) as e:
                print(f"Sin detalle para {compra['codigo']}: {e}")
        compras.append(compra)
        if pedidos and pedidos % 25 == 0:
            pendientes = [previas.get(i["codigo"]) or resumir(i) for i in items[posicion + 1:]]
            guardar(compras + pendientes)

    guardar(compras)
    print(f"{len(compras)} compras publicadas; {pedidos} detalles consultados; cuota agotada: {sin_cuota}")


if __name__ == "__main__":
    try:
        main()
    except SinCuota:
        raise SystemExit("Cuota diaria agotada: se intentará en la próxima ejecución")
