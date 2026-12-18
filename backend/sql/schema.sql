-- Esquema de base de datos para Shark Attack en Supabase (PostgreSQL)
-- Ejecutar en el SQL Editor del proyecto en Supabase.

-- 1. Perfiles de usuario (enlazados a Supabase Auth)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  nombre text,
  -- Provincias elegidas en el filtro inicial (Región Pampeana). NULL = aún no completó el filtro.
  provincias text[],
  created_at timestamptz not null default now()
);

-- Migración idempotente para bases ya existentes
alter table public.profiles add column if not exists provincias text[];

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Trigger para crear automáticamente el perfil al registrarse en auth.users
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, nombre)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'nombre', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Campos / Lotes del usuario
create table if not exists public.fields (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  nombre text not null,
  lat double precision not null,
  lon double precision not null,
  hectareas double precision check (hectareas is null or hectareas > 0),
  polygon jsonb,
  -- Propiedades edáficas propias del campo (SoilGrids / respaldo regional + materia orgánica)
  ph double precision,
  limo_pct double precision,
  arena_pct double precision,
  arcilla_pct double precision,
  textura_predominante text,
  carbono_organico_g_kg double precision,
  materia_organica_g_kg double precision,
  suelo_fuente text,
  suelo_advertencias jsonb not null default '[]'::jsonb,
  suelo_localidad_fallback text,
  suelo_distancia_fuente_km double precision,
  reintentar_soilgrids boolean not null default true,
  -- Propiedades topográficas propias del campo (SRTM / respaldo regional)
  elevacion_m double precision,
  pendiente_terreno_pct double precision,
  fuente_elevacion text,
  topo_fuente text,
  topo_advertencias jsonb not null default '[]'::jsonb,
  topo_localidad_fallback text,
  topo_distancia_fuente_km double precision,
  reintentar_srtm boolean not null default true,
  -- BACK-28: departamento MAGyP de referencia para el rinde en kg/ha (ML-17); null fuera de cobertura
  departamento_codigo text,
  departamento_nombre text,
  departamento_provincia text,
  departamento_distancia_km double precision,
  created_at timestamptz not null default now()
);

alter table public.fields add column if not exists polygon jsonb;
alter table public.fields add column if not exists ph double precision;
alter table public.fields add column if not exists limo_pct double precision;
alter table public.fields add column if not exists arena_pct double precision;
alter table public.fields add column if not exists arcilla_pct double precision;
alter table public.fields add column if not exists textura_predominante text;
alter table public.fields add column if not exists carbono_organico_g_kg double precision;
alter table public.fields add column if not exists materia_organica_g_kg double precision;
alter table public.fields add column if not exists suelo_fuente text;
alter table public.fields add column if not exists suelo_advertencias jsonb not null default '[]'::jsonb;
alter table public.fields add column if not exists suelo_localidad_fallback text;
alter table public.fields add column if not exists suelo_distancia_fuente_km double precision;
alter table public.fields add column if not exists reintentar_soilgrids boolean not null default true;
alter table public.fields add column if not exists elevacion_m double precision;
alter table public.fields add column if not exists pendiente_terreno_pct double precision;
alter table public.fields add column if not exists fuente_elevacion text;
alter table public.fields add column if not exists topo_fuente text;
alter table public.fields add column if not exists topo_advertencias jsonb not null default '[]'::jsonb;
alter table public.fields add column if not exists topo_localidad_fallback text;
alter table public.fields add column if not exists topo_distancia_fuente_km double precision;
alter table public.fields add column if not exists reintentar_srtm boolean not null default true;
alter table public.fields add column if not exists departamento_codigo text;
alter table public.fields add column if not exists departamento_nombre text;
alter table public.fields add column if not exists departamento_provincia text;
alter table public.fields add column if not exists departamento_distancia_km double precision;

create index if not exists idx_fields_user_id on public.fields (user_id);

alter table public.fields enable row level security;

create policy "fields_select_own"
  on public.fields for select
  using (auth.uid() = user_id);

create policy "fields_insert_own"
  on public.fields for insert
  with check (auth.uid() = user_id);

create policy "fields_update_own"
  on public.fields for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "fields_delete_own"
  on public.fields for delete
  using (auth.uid() = user_id);

-- 3. Campañas e historial de cultivos por campo
create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.fields (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campana text not null check (campana in ('invierno', 'verano')),
  cultivo text not null,
  fecha_inicio date not null,
  fecha_fin date,
  rinde_kg_ha double precision check (rinde_kg_ha is null or rinde_kg_ha >= 0),
  resultado_notas text,
  simulacion_json jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_campaigns_field_fecha
  on public.campaigns (field_id, fecha_inicio desc);

create index if not exists idx_campaigns_user_id
  on public.campaigns (user_id);

alter table public.campaigns enable row level security;

create policy "campaigns_select_own"
  on public.campaigns for select
  using (auth.uid() = user_id);

create policy "campaigns_insert_own"
  on public.campaigns for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.fields f
      where f.id = field_id and f.user_id = auth.uid()
    )
  );

create policy "campaigns_update_own"
  on public.campaigns for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "campaigns_delete_own"
  on public.campaigns for delete
  using (auth.uid() = user_id);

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

-- ---------------------------------------------------------------------------------------
-- BACK-18: caché persistente de providers (ISRIC, SRTM, NASA POWER histórico) y grilla de
-- suelo de BACK-19. La escribe y lee solo el backend con la secret key (sb_secret_...),
-- que saltea RLS. Sin políticas a propósito: anon/authenticated no pueden leer ni escribir.
-- ---------------------------------------------------------------------------------------
create table if not exists public.provider_cache (
  espacio        text        not null,   -- 'suelo' | 'topografia' | 'nasa_elevacion' | 'nasa_hist' | 'suelo_grilla'
  clave          text        not null,   -- clave_coordenada / clave_celda_power (providers/cache.py)
  valor          jsonb       not null,
  actualizado_en timestamptz not null default now(),
  primary key (espacio, clave)
);

alter table public.provider_cache enable row level security;
