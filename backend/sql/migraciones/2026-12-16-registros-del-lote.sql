-- Migración: registros del lote (análisis de suelo, humedad, lluvias, gastos y registro libre).
-- Requiere la migración 2026-12-15-labores-cultivar.sql.
-- Correr en el SQL Editor de Supabase. Idempotente: se puede correr más de una vez.

-- ---------------------------------------------------------------------------------------
-- 5. Módulo de gestión: registros del lote (suelo, humedad, lluvias, gastos y registro libre).
-- Mismas columnas comunes y mismas políticas que labores.
-- ---------------------------------------------------------------------------------------

-- Análisis de suelo de laboratorio, por fecha y profundidad.
create table if not exists public.analisis_suelo (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.fields (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  fecha date not null,
  profundidad_desde_cm double precision check (profundidad_desde_cm is null or (profundidad_desde_cm >= 0 and profundidad_desde_cm <= 500)),
  profundidad_hasta_cm double precision check (profundidad_hasta_cm is null or (profundidad_hasta_cm >= 0 and profundidad_hasta_cm <= 500)),
  laboratorio text,
  p_ppm double precision check (p_ppm is null or (p_ppm >= 0 and p_ppm <= 1000)),
  p_metodo text check (p_metodo is null or p_metodo in ('bray_1', 'olsen', 'mehlich_3', 'otro')),
  n_nitratos_ppm double precision check (n_nitratos_ppm is null or (n_nitratos_ppm >= 0 and n_nitratos_ppm <= 1000)),
  materia_organica_pct double precision check (materia_organica_pct is null or (materia_organica_pct >= 0 and materia_organica_pct <= 100)),
  carbono_organico_pct double precision check (carbono_organico_pct is null or (carbono_organico_pct >= 0 and carbono_organico_pct <= 100)),
  ph double precision check (ph is null or (ph >= 0 and ph <= 14)),
  k_ppm double precision check (k_ppm is null or (k_ppm >= 0 and k_ppm <= 10000)),
  s_sulfatos_ppm double precision check (s_sulfatos_ppm is null or (s_sulfatos_ppm >= 0 and s_sulfatos_ppm <= 1000)),
  zn_ppm double precision check (zn_ppm is null or (zn_ppm >= 0 and zn_ppm <= 1000)),
  cic_cmol_kg double precision check (cic_cmol_kg is null or (cic_cmol_kg >= 0 and cic_cmol_kg <= 200)),
  conductividad_ds_m double precision check (conductividad_ds_m is null or (conductividad_ds_m >= 0 and conductividad_ds_m <= 100)),
  notas text,
  extra jsonb not null default '{}'::jsonb,
  importacion_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_analisis_suelo_field_fecha on public.analisis_suelo (field_id, fecha desc);
create index if not exists idx_analisis_suelo_campaign on public.analisis_suelo (campaign_id);
create index if not exists idx_analisis_suelo_user_id on public.analisis_suelo (user_id);

alter table public.analisis_suelo enable row level security;

drop policy if exists "analisis_suelo_select_own" on public.analisis_suelo;
create policy "analisis_suelo_select_own"
  on public.analisis_suelo for select
  using (auth.uid() = user_id);

drop policy if exists "analisis_suelo_insert_own" on public.analisis_suelo;
create policy "analisis_suelo_insert_own"
  on public.analisis_suelo for insert
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "analisis_suelo_update_own" on public.analisis_suelo;
create policy "analisis_suelo_update_own"
  on public.analisis_suelo for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "analisis_suelo_delete_own" on public.analisis_suelo;
create policy "analisis_suelo_delete_own"
  on public.analisis_suelo for delete
  using (auth.uid() = user_id);

-- Humedad del suelo medida por el productor (barreno, sensor, sonda).
create table if not exists public.mediciones_humedad (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.fields (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  fecha date not null,
  profundidad_desde_cm double precision check (profundidad_desde_cm is null or (profundidad_desde_cm >= 0 and profundidad_desde_cm <= 500)),
  profundidad_hasta_cm double precision check (profundidad_hasta_cm is null or (profundidad_hasta_cm >= 0 and profundidad_hasta_cm <= 500)),
  humedad_pct double precision check (humedad_pct is null or (humedad_pct >= 0 and humedad_pct <= 100)),
  tipo_humedad text check (tipo_humedad is null or tipo_humedad in ('volumetrica', 'gravimetrica')),
  agua_util_mm double precision check (agua_util_mm is null or (agua_util_mm >= 0 and agua_util_mm <= 2000)),
  metodo text,
  notas text,
  extra jsonb not null default '{}'::jsonb,
  importacion_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_mediciones_humedad_field_fecha on public.mediciones_humedad (field_id, fecha desc);
create index if not exists idx_mediciones_humedad_campaign on public.mediciones_humedad (campaign_id);
create index if not exists idx_mediciones_humedad_user_id on public.mediciones_humedad (user_id);

alter table public.mediciones_humedad enable row level security;

drop policy if exists "mediciones_humedad_select_own" on public.mediciones_humedad;
create policy "mediciones_humedad_select_own"
  on public.mediciones_humedad for select
  using (auth.uid() = user_id);

drop policy if exists "mediciones_humedad_insert_own" on public.mediciones_humedad;
create policy "mediciones_humedad_insert_own"
  on public.mediciones_humedad for insert
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "mediciones_humedad_update_own" on public.mediciones_humedad;
create policy "mediciones_humedad_update_own"
  on public.mediciones_humedad for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "mediciones_humedad_delete_own" on public.mediciones_humedad;
create policy "mediciones_humedad_delete_own"
  on public.mediciones_humedad for delete
  using (auth.uid() = user_id);

-- Registros de lluvia (pluviómetro u otra fuente). Uno por lote, fecha y fuente.
create table if not exists public.lluvias (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.fields (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  fecha date not null,
  mm double precision not null check (mm >= 0 and mm <= 500),
  fuente text not null default 'pluviometro',
  notas text,
  extra jsonb not null default '{}'::jsonb,
  importacion_id uuid,
  created_at timestamptz not null default now(),
  unique (field_id, fecha, fuente)
);

create index if not exists idx_lluvias_field_fecha on public.lluvias (field_id, fecha desc);
create index if not exists idx_lluvias_campaign on public.lluvias (campaign_id);
create index if not exists idx_lluvias_user_id on public.lluvias (user_id);

alter table public.lluvias enable row level security;

drop policy if exists "lluvias_select_own" on public.lluvias;
create policy "lluvias_select_own"
  on public.lluvias for select
  using (auth.uid() = user_id);

drop policy if exists "lluvias_insert_own" on public.lluvias;
create policy "lluvias_insert_own"
  on public.lluvias for insert
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "lluvias_update_own" on public.lluvias;
create policy "lluvias_update_own"
  on public.lluvias for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "lluvias_delete_own" on public.lluvias;
create policy "lluvias_delete_own"
  on public.lluvias for delete
  using (auth.uid() = user_id);

-- Gastos por lote y campaña, en pesos o dólares (sin convertir).
create table if not exists public.gastos (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.fields (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  fecha date not null,
  categoria text not null check (categoria in ('semilla', 'fertilizante', 'agroquimicos', 'labores', 'cosecha', 'flete', 'comercializacion', 'arrendamiento', 'seguro', 'estructura', 'otros')),
  descripcion text,
  monto double precision not null check (monto >= 0),
  moneda text not null check (moneda in ('ARS', 'USD')),
  -- true: el monto es por hectárea; false: es el total del lote.
  por_hectarea boolean not null default false,
  proveedor text,
  notas text,
  extra jsonb not null default '{}'::jsonb,
  importacion_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_gastos_field_fecha on public.gastos (field_id, fecha desc);
create index if not exists idx_gastos_campaign on public.gastos (campaign_id);
create index if not exists idx_gastos_user_id on public.gastos (user_id);

alter table public.gastos enable row level security;

drop policy if exists "gastos_select_own" on public.gastos;
create policy "gastos_select_own"
  on public.gastos for select
  using (auth.uid() = user_id);

drop policy if exists "gastos_insert_own" on public.gastos;
create policy "gastos_insert_own"
  on public.gastos for insert
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "gastos_update_own" on public.gastos;
create policy "gastos_update_own"
  on public.gastos for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "gastos_delete_own" on public.gastos;
create policy "gastos_delete_own"
  on public.gastos for delete
  using (auth.uid() = user_id);

-- Registro libre: cualquier dato del lote que no entra en los otros tipos.
create table if not exists public.registros (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.fields (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  fecha date not null,
  tipo text not null,
  titulo text,
  datos jsonb not null default '{}'::jsonb,
  notas text,
  extra jsonb not null default '{}'::jsonb,
  importacion_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_registros_field_fecha on public.registros (field_id, fecha desc);
create index if not exists idx_registros_campaign on public.registros (campaign_id);
create index if not exists idx_registros_user_id on public.registros (user_id);

alter table public.registros enable row level security;

drop policy if exists "registros_select_own" on public.registros;
create policy "registros_select_own"
  on public.registros for select
  using (auth.uid() = user_id);

drop policy if exists "registros_insert_own" on public.registros;
create policy "registros_insert_own"
  on public.registros for insert
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "registros_update_own" on public.registros;
create policy "registros_update_own"
  on public.registros for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.fields f where f.id = field_id and f.user_id = auth.uid()));

drop policy if exists "registros_delete_own" on public.registros;
create policy "registros_delete_own"
  on public.registros for delete
  using (auth.uid() = user_id);
