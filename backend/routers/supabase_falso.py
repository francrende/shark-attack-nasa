"""Supabase simulado en memoria para los tests de routers (sin red ni base real).

Soporta lo que usan los routers: select, eq, neq, gte, lte, lt, order, limit, maybe_single, insert
(una fila o una lista), update y delete.
"""

from __future__ import annotations

import itertools
from types import SimpleNamespace

_ids = (f"55555555-5555-5555-5555-{n:012d}" for n in itertools.count(1))


class ConsultaFalsa:
    def __init__(self, db: dict, tabla: str):
        self.db, self.tabla = db, tabla
        self.filtros: list[tuple[str, str, str]] = []
        self.op, self.payload, self.unico = "select", None, False

    def select(self, *_a, **_k):
        return self

    def order(self, *_a, **_k):
        return self

    def eq(self, col, val):
        self.filtros.append(("eq", col, str(val)))
        return self

    def neq(self, col, val):
        self.filtros.append(("neq", col, str(val)))
        return self

    def lt(self, col, val):
        self.filtros.append(("lt", col, str(val)))
        return self

    def limit(self, *_a, **_k):
        return self

    def gte(self, col, val):
        self.filtros.append(("gte", col, str(val)))
        return self

    def lte(self, col, val):
        self.filtros.append(("lte", col, str(val)))
        return self

    def maybe_single(self):
        self.unico = True
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def _cumple(self, fila: dict) -> bool:
        for op, col, val in self.filtros:
            actual = str(fila.get(col))
            if (
                (op == "eq" and actual != val) or (op == "neq" and actual == val)
                or (op == "gte" and actual < val) or (op == "lte" and actual > val) or (op == "lt" and actual >= val)
            ):
                return False
        return True

    def execute(self):
        filas = self.db[self.tabla]
        match = [f for f in filas if self._cumple(f)]
        if self.op == "insert":
            payloads = self.payload if isinstance(self.payload, list) else [self.payload]
            match = []
            for payload in payloads:
                fila = {"id": next(_ids), "created_at": "2026-12-15T00:00:00+00:00", "importacion_id": None, **payload}
                filas.append(fila)
                match.append(fila)
        elif self.op == "update":
            for f in match:
                f.update(self.payload)
        elif self.op == "delete":
            self.db[self.tabla] = [f for f in filas if f not in match]
        if self.unico:
            return SimpleNamespace(data=dict(match[0]) if match else None)
        return SimpleNamespace(data=[dict(f) for f in match])


class ClienteFalso:
    def __init__(self, db: dict):
        self.db = db

    def table(self, nombre: str) -> ConsultaFalsa:
        return ConsultaFalsa(self.db, nombre)
