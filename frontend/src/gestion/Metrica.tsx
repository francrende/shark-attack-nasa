import type { ReactNode } from 'react'

export function Metrica({ etiqueta, valor, lectura }: { etiqueta: string; valor: string; lectura?: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{etiqueta}</p>
      <p className="text-xl font-semibold tabular-nums">{valor}</p>
      {lectura && <p className="text-xs text-muted-foreground">{lectura}</p>}
    </div>
  )
}

export function Metricas({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-3">{children}</div>
}
