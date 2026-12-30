"""Costos por región a partir del informe de márgenes de la Secretaría de Agricultura.

Se corre a mano cuando sale una edición nueva (marzo, junio, septiembre y diciembre), con los dos
PDF ya descargados de https://www.magyp.gob.ar/sitio/areas/analisis_economico/margenes/ :

    python -m providers.generar_costos --informe margenes.pdf --metodologia metodologia.pdf

Escribe ``data/costos_regionales.json`` y ``data/departamento_a_region_costos.json``. **No corre en
producción:** los JSON se versionan y se revisan en un PR antes de que los use la app.

Las tablas se leen por la posición de cada letra, porque algunas páginas traen las letras separadas.
Cada celda se controla con las cuentas del propio informe; lo que no cierra queda en
``observaciones`` para que lo mire una persona.
"""

from __future__ import annotations

import argparse
import json
import re
import unicodedata
from pathlib import Path
from typing import Any, NamedTuple

DATA = Path(__file__).resolve().parent / "data"
COSTOS_JSON = DATA / "costos_regionales.json"
REGIONES_JSON = DATA / "departamento_a_region_costos.json"
DEPARTAMENTOS_JSON = Path(__file__).resolve().parents[1] / "ml" / "data" / "departamentos_pampa.json"
URL_INFORMES = "https://www.magyp.gob.ar/sitio/areas/analisis_economico/margenes/"


class Region(NamedTuple):
    numero: int  # el de la metodología
    id: str
    nombre: str
    titulo: str  # como figura en el informe, normalizado


# Las regiones 13 a 17 (NEA, NOA y San Luis) no tienen departamentos de la zona de Ereia.
REGIONES = (
    Region(1, "nucleo_norte", "Núcleo Norte", "zona nucleo norte"),
    Region(2, "nucleo_sur", "Núcleo Sur", "zona nucleo sur"),
    Region(3, "oeste_ba_norte_lp", "Oeste de Buenos Aires y norte de La Pampa", "oeste de buenos aires norte de la pampa"),
    Region(4, "sudoeste_ba_sur_lp", "Sudoeste de Buenos Aires y sur de La Pampa", "sudoeste de buenos aires"),
    Region(5, "sudeste_ba", "Sudeste de Buenos Aires", "sudeste de buenos aires"),
    Region(6, "centro_ba", "Centro de Buenos Aires", "centro de buenos aires"),
    Region(7, "cuenca_salado", "Cuenca del Salado", "cuenca del salado"),
    Region(8, "sur_cordoba", "Sur de Córdoba", "sur de cordoba"),
    Region(9, "centro_norte_cordoba", "Centro norte de Córdoba", "centro norte de cordoba"),
    Region(10, "centro_santa_fe", "Centro de Santa Fe", "centro de santa fe"),
    Region(11, "norte_santa_fe", "Norte de Santa Fe", "norte de santa fe"),
    Region(12, "entre_rios", "Entre Ríos", "entre rios"),
)

# Columnas de la tabla. Las dos combinadas (trigo/soja y cebada/soja) no se usan.
COLUMNAS = ("trigo", "maiz", "soja_primera", "soja_segunda", "girasol", None, "cebada", "sorgo", None)

FILAS = {
    "precio": "precioacosecha",
    "rinde": "rendimiento",
    "ingreso_bruto": "ingresobruto",
    "comercializacion": "gastosdecomercializacionycosecha",
    "ingreso_neto": "ingresoneto",
    "gastos_directos": "totalgastosdirectos",
    "margen_bruto": "margenbruto",
    "alquiler": "costoarrendamiento",
}

# Mes de entrega de los precios a cosecha, según el Cuadro 1 de la edición de marzo de 2026.
# El año es el segundo de la campaña del informe (2026/27 → 2027).
MES_ENTREGA = {
    "trigo": 1, "cebada": 1, "girasol": 2, "maiz": 4, "sorgo": 4, "soja_primera": 5, "soja_segunda": 5,
}

MESES = {"marzo": 3, "junio": 6, "septiembre": 9, "diciembre": 12}
PROVINCIAS = {"buenos aires", "cordoba", "santa fe", "entre rios", "la pampa"}

# Nombres que la metodología abrevia o corta en dos renglones.
ALIAS = {
    ("buenos aires", "adolfo gonzales"): "adolfo gonzales chaves",
    ("buenos aires", "crnel de marina l"): "coronel de marina leonardo rosales",
    ("buenos aires", "general madariaga"): "general juan madariaga",
    ("cordoba", "pres roque saenz pena"): "presidente roque saenz pena",
}

_NUMERO = re.compile(r"-?\d[\d.]*,\d+|-?\d+")
_COMBINADO = re.compile(r"[\d.,]+/[\d.,]+")


def normalizar(texto: str) -> str:
    sin_tildes = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii").lower()
    return " ".join(re.sub(r"[^a-z0-9]+", " ", sin_tildes).split())


def _numero(texto: str) -> float:
    return float(texto.replace(".", "").replace(",", "."))


# --- Lectura del informe ----------------------------------------------------------------------


def agrupar_celdas(letras: list[dict[str, Any]]) -> list[list[str]]:
    """Renglones de celdas: letras a la misma altura, cortadas donde hay un espacio grande."""
    renglones: list[tuple[float, list[dict[str, Any]]]] = []
    for letra in sorted((c for c in letras if c["text"].strip()), key=lambda c: c["bottom"]):
        if renglones and abs(renglones[-1][0] - letra["bottom"]) < 3:
            renglones[-1][1].append(letra)
        else:
            renglones.append((letra["bottom"], [letra]))
    salida = []
    for _, fila in renglones:
        celdas: list[list[Any]] = []
        for c in sorted(fila, key=lambda c: c["x0"]):
            if celdas and c["x0"] - celdas[-1][0] <= max(2.2, 0.45 * c["size"]):
                celdas[-1][0], celdas[-1][1] = c["x1"], celdas[-1][1] + c["text"]
            else:
                celdas.append([c["x1"], c["text"]])
        salida.append([texto for _, texto in celdas])
    return salida


def leer_tabla(renglones: list[list[str]]) -> dict[str, list[float | None]] | None:
    """``{fila: [valor por columna]}`` de una región, o ``None`` si la página no trae la tabla."""
    tabla: dict[str, list[float | None]] = {}
    for celdas in renglones:
        etiqueta = re.sub(r"[^a-z]", "", normalizar("".join(celdas)))
        valores = [c for c in celdas if _NUMERO.fullmatch(c) or _COMBINADO.fullmatch(c)]
        if len(valores) != len(COLUMNAS):
            continue
        for fila, prefijo in FILAS.items():
            # Vale la primera aparición: "margen bruto" se repite para campo arrendado.
            if fila not in tabla and prefijo in etiqueta:
                tabla[fila] = [None if "/" in v else _numero(v) for v in valores]
                break
    return tabla if tabla.keys() == FILAS.keys() else None


def leer_informe(ruta: Path) -> tuple[str, str, dict[str, dict[str, list[float | None]]]]:
    """``(edición "2026-09", campaña "2026/27", {id de región: tabla})``."""
    import pdfplumber

    por_titulo = {r.titulo: r.id for r in REGIONES}
    tablas: dict[str, dict[str, list[float | None]]] = {}
    with pdfplumber.open(ruta) as pdf:
        portada = normalizar(pdf.pages[0].extract_text() or "")
        for pagina in pdf.pages:
            titulo = re.search(r"^REGI[ÓO]N\s+(.+)$", pagina.extract_text() or "", re.MULTILINE)
            region = por_titulo.get(normalizar(titulo[1])) if titulo else None
            tabla = leer_tabla(agrupar_celdas(pagina.chars)) if region else None
            if region and tabla:
                tablas[region] = tabla
    faltan = [r.nombre for r in REGIONES if r.id not in tablas]
    if faltan:
        raise ValueError(f"No se pudo leer la tabla de: {', '.join(faltan)}. ¿Cambió el formato del informe?")
    edicion = re.search(rf"({'|'.join(MESES)}) (\d{{4}})", portada)
    campana = re.search(r"campana agricola (\d{4}) (\d{4})", portada)
    if not edicion or not campana:
        raise ValueError("La portada no dice la edición o la campaña.")
    return f"{edicion[2]}-{MESES[edicion[1]]:02d}", f"{campana[1]}/{campana[2][2:]}", tablas


# --- Control y armado -------------------------------------------------------------------------


def controlar(celda: dict[str, float]) -> str | None:
    """Qué cuenta del informe no cierra en una celda, o ``None`` si está bien."""
    if celda["gastos_directos"] <= 0 or celda["rinde"] <= 0:
        return "Sin gastos directos o sin rinde: el informe no modela este cultivo en la región."
    esperado = celda["precio"] * celda["rinde"]
    # El rinde publicado tiene dos decimales: de ahí la tolerancia.
    if abs(esperado - celda["ingreso_bruto"]) > max(4.0, 0.01 * esperado):
        return f"El ingreso publicado ({celda['ingreso_bruto']:.1f}) no es precio × rinde ({esperado:.1f})."
    if abs(celda["ingreso_bruto"] - celda["comercializacion"] - celda["gastos_directos"] - celda["margen_bruto"]) > 1.5:
        return "El margen publicado no coincide con ingreso − comercialización − gastos directos."
    return None


def armar_costos(edicion: str, campana: str, tablas: dict[str, dict[str, list[float | None]]]) -> dict[str, Any]:
    regiones: dict[str, Any] = {}
    observaciones: list[dict[str, str]] = []
    precios: dict[str, float] = {}
    for region in REGIONES:
        tabla = tablas[region.id]
        alquiler_pleno = tabla["alquiler"][COLUMNAS.index("maiz")]
        precio_soja = tabla["precio"][COLUMNAS.index("soja_primera")]
        assert alquiler_pleno and precio_soja
        cultivos: dict[str, Any] = {}
        for i, cultivo in enumerate(COLUMNAS):
            if cultivo is None:
                continue
            celda = {fila: float(tabla[fila][i] or 0.0) for fila in FILAS}
            if precios.setdefault(cultivo, celda["precio"]) != celda["precio"]:
                raise ValueError(f"El precio de {cultivo} cambia entre regiones: revisar la lectura.")
            problema = controlar(celda)
            if problema:
                observaciones.append({"region": region.id, "cultivo": cultivo, "detalle": problema})
            if celda["gastos_directos"] <= 0 or celda["rinde"] <= 0:
                continue
            cultivos[cultivo] = {
                "rinde_t_ha": celda["rinde"],
                "comercializacion_usd_ha": celda["comercializacion"],
                "gastos_directos_usd_ha": celda["gastos_directos"],
                "margen_publicado_usd_ha": celda["margen_bruto"],
                "alquiler_proporcion": round(celda["alquiler"] / alquiler_pleno, 2),
            }
        regiones[region.id] = {
            "nombre": region.nombre,
            "alquiler_qq_soja_ha": round(alquiler_pleno / precio_soja * 10, 1),
            "cultivos": cultivos,
        }
    anio_cosecha = campana[:2] + campana[-2:]
    return {
        "fuente": "Secretaría de Agricultura, Ganadería y Pesca: Resultados agrícolas, ingresos, gastos y márgenes",
        "url": URL_INFORMES,
        "edicion": edicion,
        "campana": campana,
        "precios_cosecha": {
            c: {"usd_t": p, "entrega": f"{anio_cosecha}-{MES_ENTREGA[c]:02d}"} for c, p in precios.items()
        },
        "regiones": regiones,
        "observaciones": observaciones,
    }


# --- Departamentos ----------------------------------------------------------------------------

_FILA_DEPARTAMENTO = re.compile(
    r"^(\d{1,2}) (.+?) (BUENOS AIRES|C[OÓ]RDOBA|SANTA FE|ENTRE R[IÍ]OS|LA PAMPA) (.+?)(?: \d{1,2})?$"
)


def leer_listado(lineas: list[str]) -> list[tuple[int, str, str, str]]:
    """``(número de región, nombre de región, provincia, departamento)`` del Anexo I b."""
    filas = []
    for linea in lineas:
        m = _FILA_DEPARTAMENTO.match(" ".join(linea.split()))
        if not m:
            continue
        provincia = normalizar(m[3])
        nombre = re.sub(r"\bgral\b", "general", normalizar(m[4]))
        filas.append((int(m[1]), normalizar(m[2]), provincia, ALIAS.get((provincia, nombre), nombre)))
    return filas


def asignar_regiones(
    filas: list[tuple[int, str, str, str]], departamentos: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    """Región de cada departamento de Ereia. Falla si alguno no está en el listado oficial."""
    por_numero = {r.numero: r.id for r in REGIONES}
    nombre_de_region: dict[int, str] = {}
    for numero, nombre, _, _ in filas:
        nombre_de_region.setdefault(numero, "")
    for numero in nombre_de_region:
        nombres = [n for num, n, _, _ in filas if num == numero]
        nombre_de_region[numero] = max(set(nombres), key=nombres.count)
    oficial = {(prov, dep): (num, nombre) for num, nombre, prov, dep in filas}

    asignados: dict[str, str] = {}
    a_revisar: dict[str, str] = {}
    faltan: list[str] = []
    for codigo, d in sorted(departamentos.items()):
        clave = (normalizar(d["provincia"]), normalizar(d["nombre"]))
        if clave not in oficial or oficial[clave][0] not in por_numero:
            faltan.append(f"{d['nombre']} ({d['provincia']})")
            continue
        numero, nombre = oficial[clave]
        asignados[codigo] = por_numero[numero]
        if nombre != nombre_de_region[numero]:
            a_revisar[codigo] = (
                f"{d['nombre']}: el listado le pone el número de «{nombre_de_region[numero]}» "
                f"y el nombre de «{nombre}». Se usó el número."
            )
    if faltan:
        raise ValueError(f"Departamentos sin región en la metodología: {', '.join(faltan)}")
    return {
        "fuente": "Metodología para el Cálculo y Resultados Agrícolas (junio de 2025), Anexo I b",
        "url": URL_INFORMES,
        "a_revisar": a_revisar,
        "departamentos": asignados,
    }


def leer_metodologia(ruta: Path) -> list[tuple[int, str, str, str]]:
    import pdfplumber

    with pdfplumber.open(ruta) as pdf:
        return leer_listado([linea for p in pdf.pages for linea in (p.extract_text() or "").splitlines()])


def _escribir(ruta: Path, datos: dict[str, Any]) -> None:
    texto = json.dumps(datos, ensure_ascii=False, indent=2)
    # Un cultivo por renglón: el diff entre ediciones se lee mejor.
    texto = re.sub(r"\{\n\s+(\"(?:rinde_t_ha|usd_t)\"[^{}]*?)\n\s+\}", lambda m: "{" + " ".join(m[1].split()) + "}", texto)
    ruta.write_text(texto + "\n", encoding="utf-8", newline="\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--informe", type=Path, help="PDF de márgenes y resultados de la edición nueva")
    parser.add_argument("--metodologia", type=Path, help="PDF de la metodología, con el listado de departamentos")
    args = parser.parse_args()
    if not args.informe and not args.metodologia:
        parser.error("indicá --informe, --metodologia o los dos")
    if args.informe:
        costos = armar_costos(*leer_informe(args.informe))
        _escribir(COSTOS_JSON, costos)
        print(f"{COSTOS_JSON.name}: edición {costos['edicion']}, {len(costos['regiones'])} regiones")
        for o in costos["observaciones"]:
            print(f"  REVISAR {o['region']} / {o['cultivo']}: {o['detalle']}")
    if args.metodologia:
        departamentos = json.loads(DEPARTAMENTOS_JSON.read_text(encoding="utf-8"))
        regiones = asignar_regiones(leer_metodologia(args.metodologia), departamentos)
        _escribir(REGIONES_JSON, regiones)
        print(f"{REGIONES_JSON.name}: {len(regiones['departamentos'])} departamentos")
        for detalle in regiones["a_revisar"].values():
            print(f"  REVISAR {detalle}")


if __name__ == "__main__":
    main()
