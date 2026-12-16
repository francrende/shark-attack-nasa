-- Migración: importaciones de planillas (Excel y CSV) del módulo de gestión.
-- Requiere 2026-12-15-labores-cultivar.sql y 2026-12-16-registros-del-lote.sql.
-- Correr en el SQL Editor de Supabase. Idempotente y solo agrega: no borra ni cambia datos.

-- ---------------------------------------------------------------------------------------
-- 6. Módulo de gestión: importaciones de planillas.
-- Una fila por archivo subido. "hojas" guarda las celdas crudas de cada hoja y "ajustes", lo que
-- el usuario corrigió (tipo, columnas, valores fijos), para recalcular sin volver a subir el archivo.
-- Al confirmar o descartar se vacía "hojas": lo importado ya está en las tablas.
-- Lo importado lleva importacion_id: deshacer borra exactamente eso.
-- ---------------------------------------------------------------------------------------
create table if not exists public.importaciones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  field_id uuid references public.fields (id) on delete set null,
  archivo_nombre text not null,
  estado text not null default 'vista_previa' check (estado in ('vista_previa', 'confirmada', 'deshecha')),
  hojas jsonb not null default '[]'::jsonb,
  ajustes jsonb not null default '[]'::jsonb,
  resumen jsonb not null default '{}'::jsonb,
  filas_ok integer not null default 0,
  filas_error integer not null default 0,
  errores jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  confirmada_at timestamptz,
  deshecha_at timestamptz
);

create index if not exists idx_importaciones_user_created on public.importaciones (user_id, created_at desc);
create index if not exists idx_importaciones_field on public.importaciones (field_id);

alter table public.importaciones enable row level security;

drop policy if exists "importaciones_select_own" on public.importaciones;
create policy "importaciones_select_own"
  on public.importaciones for select
  using (auth.uid() = user_id);

drop policy if exists "importaciones_insert_own" on public.importaciones;
create policy "importaciones_insert_own"
  on public.importaciones for insert
  with check (auth.uid() = user_id);

drop policy if exists "importaciones_update_own" on public.importaciones;
create policy "importaciones_update_own"
  on public.importaciones for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "importaciones_delete_own" on public.importaciones;
create policy "importaciones_delete_own"
  on public.importaciones for delete
  using (auth.uid() = user_id);

-- importacion_id de cada tabla de registros apunta a su importación (si se borra, queda en null).
do $$
declare
  tabla text;
begin
  foreach tabla in array array['labores', 'analisis_suelo', 'mediciones_humedad', 'lluvias', 'gastos', 'registros'] loop
    if not exists (
      select 1 from pg_constraint where conname = tabla || '_importacion_id_fkey'
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (importacion_id) references public.importaciones (id) on delete set null',
        tabla, tabla || '_importacion_id_fkey'
      );
    end if;
    execute format('create index if not exists %I on public.%I (importacion_id)', 'idx_' || tabla || '_importacion', tabla);
  end loop;
end $$;
