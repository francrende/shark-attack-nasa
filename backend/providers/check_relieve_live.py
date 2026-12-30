"""Verificación opcional contra Copernicus real (requiere red).

Uso (desde backend/):  python -m providers.check_relieve_live
"""

import time

from providers.relieve import calcular_relieve, leer_copernicus, limites_con_margen

CASOS = {
    "Pergamino (llano)": (-33.80, -60.60),
    "Tandil (serrano)": (-37.34, -59.16),
    "Cruce de dos archivos": (-34.0, -60.5),
}

if __name__ == "__main__":
    for nombre, (lat, lon) in CASOS.items():
        t0 = time.perf_counter()
        campo = [[lat + a, lon + b] for a, b in ((0.004, -0.004), (0.004, 0.004), (-0.004, 0.004), (-0.004, -0.004))]
        limites = limites_con_margen(campo)
        r = calcular_relieve(leer_copernicus(limites), campo, limites)
        print(f"{nombre:<24} {r['filas']}×{r['columnas']}  desnivel={r['desnivel_m']} m  {time.perf_counter() - t0:.1f}s")
