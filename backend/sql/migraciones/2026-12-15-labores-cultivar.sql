-- Migración: labores del lote y cultivar de la campaña.
-- Correr en el SQL Editor de Supabase sobre una base que ya tiene el esquema anterior.
-- Idempotente: se puede correr más de una vez.

-- Cultivar o híbrido sembrado. La fecha de siembra es fecha_inicio (BACK-30).
alter table public.campaigns add column if not exists cultivar text;

-- ---------------------------------------------------------------------------------------
-- 4. Módulo de gestión: labores del lote (siembra, fertilización, pulverización, cosecha…).
-- Columnas comunes del módulo: field_id, user_id, campaign_id opcional, fecha, extra (columnas
-- de planillas sin lugar propio), importacion_id (para deshacer una importación), notas.
-- ---------------------------------------------------------------------------------------
create table if not exists public.labores (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.fields (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  fecha date not null,
  tipo text not null check (tipo in ('siembra', 'fertilizacion', 'pulverizacion', 'labranza', 'riego', 'cosecha', 'otra')),
  producto text,
  dosis double precision check (dosis is null or dosis >= 0),
  unidad text check (unidad is null or unidad in ('kg_ha', 'l_ha', 't_ha', 'mm', 'otra')),
  -- Nutriente puro aportado (kg/ha); P y K como elemento, no como óxido.
  n_kg_ha double precision check (n_kg_ha is null or n_kg_ha >= 0),
  p_kg_ha double precision check (p_kg_ha is null or p_kg_ha >= 0),
  k_kg_ha double precision check (k_kg_ha is null or k_kg_ha >= 0),
  s_kg_ha double precision check (s_kg_ha is null or s_kg_ha >= 0),
  nutrientes_origen text check (nutrientes_origen is null or nutrientes_origen in ('usuario', 'catalogo')),
  notas text,
  extra jsonb not null default '{}'::jsonb,
  -- La clave foránea a public.importaciones se agrega cuando exista esa tabla (importador).
  importacion_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_labores_field_fecha on public.labores (field_id, fecha desc);
create index if not exists idx_labores_campaign on public.labores (campaign_id);
create index if not exists idx_labores_user_id on public.labores (user_id);

alter table public.labores enable row level security;

drop policy if exists "labores_select_own" on public.labores;
create policy "labores_select_own"
  on public.labores for select
  using (auth.uid() = user_id);

drop policy if exists "labores_insert_own" on public.labores;
create policy "labores_insert_own"
  on public.labores for insert
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid())
  );

drop policy if exists "labores_update_own" on public.labores;
create policy "labores_update_own"
  on public.labores for update
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid())
  );

drop policy if exists "labores_delete_own" on public.labores;
create policy "labores_delete_own"
  on public.labores for delete
  using (auth.uid() = user_id);
