import {
  createSortedRowModel,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type ValorOrdenable = string | number | null | undefined

export interface ColumnaDatos<T> {
  id: string
  titulo: string
  /** Valor para ordenar. Sin él, la columna no se ordena. */
  orden?: (fila: T) => ValorOrdenable
  celda: (fila: T) => ReactNode
  numerica?: boolean
}

interface Props<T> {
  /** Qué lista la tabla, para lectores de pantalla. */
  etiqueta: string
  columnas: ColumnaDatos<T>[]
  /** Referencia estable: un arreglo nuevo en cada render recalcula la tabla. */
  filas: T[]
  idDe: (fila: T) => string
  acciones?: (fila: T) => ReactNode
  claseFila?: (fila: T) => string | undefined
}

const FUNCIONES = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() })

function comparar(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'es', { numeric: true })
}

/** Tabla de datos del lote: ordena por columna y se desplaza dentro de su espacio en pantallas chicas. */
export function TablaDatos<T extends object>({ etiqueta, columnas, filas, idDe, acciones, claseFila }: Props<T>) {
  const definicion = useMemo<ColumnDef<typeof FUNCIONES, T>[]>(
    () =>
      columnas.map((c) => ({
        id: c.id,
        // Lo que no tiene dato queda siempre al final, en los dos sentidos.
        accessorFn: (fila: T) => c.orden?.(fila) ?? undefined,
        enableSorting: c.orden !== undefined,
        sortUndefined: 'last',
        sortFn: (a, b, id) => comparar(a.getValue(id), b.getValue(id)),
      })),
    [columnas]
  )
  const tabla = useTable({ features: FUNCIONES, columns: definicion, data: filas, getRowId: idDe })
  const porId = new Map(columnas.map((c) => [c.id, c]))

  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full border-collapse text-sm" aria-label={etiqueta}>
        <thead>
          <tr className="border-b border-border-strong">
            {tabla.getHeaderGroups()[0].headers.map(({ column }) => {
              const c = porId.get(column.id)
              if (!c) return null
              const sentido = column.getIsSorted()
              const Icono = sentido === 'asc' ? ArrowUp : sentido === 'desc' ? ArrowDown : ArrowUpDown
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={sentido === 'asc' ? 'ascending' : sentido === 'desc' ? 'descending' : undefined}
                  className={cn(
                    'px-3 py-2 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground first:pl-0 last:pr-0',
                    c.numerica && 'text-right'
                  )}
                >
                  {column.getCanSort() ? (
                    <button
                      type="button"
                      onClick={column.getToggleSortingHandler()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:min-h-11"
                    >
                      {c.titulo}
                      <Icono size={12} className={cn(!sentido && 'opacity-60')} aria-hidden="true" />
                    </button>
                  ) : (
                    c.titulo
                  )}
                </th>
              )
            })}
            {acciones && (
              <th scope="col">
                <span className="sr-only">Acciones</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {tabla.getRowModel().rows.map((fila) => (
            <tr key={fila.id} className={cn('border-b last:border-b-0', claseFila?.(fila.original))}>
              {columnas.map((c) => (
                <td
                  key={c.id}
                  className={cn('px-3 py-2.5 first:pl-0 last:pr-0', c.numerica && 'text-right whitespace-nowrap tabular-nums')}
                >
                  {c.celda(fila.original)}
                </td>
              ))}
              {acciones && (
                <td className="py-1.5 pl-3">
                  <div className="flex items-center justify-end gap-1 whitespace-nowrap">{acciones(fila.original)}</div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
