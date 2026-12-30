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

-- ---------------------------------------------------------------------------------------
-- BACK-18: caché persistente de providers (ISRIC, SRTM, NASA POWER histórico) y grilla de
-- suelo de BACK-19. La escribe y lee solo el backend con la secret key (sb_secret_...),
-- que saltea RLS. Sin políticas a propósito: anon/authenticated no pueden leer ni escribir.
-- ---------------------------------------------------------------------------------------
create table if not exists public.provider_cache (
  espacio        text        not null,   -- 'suelo' | 'topografia' | 'nasa_elevacion' | 'nasa_hist' | 'suelo_grilla' | 'nasa_mensual' | 'precios_granos'
  clave          text        not null,   -- clave_coordenada / clave_celda_power (providers/cache.py)
  valor          jsonb       not null,
  actualizado_en timestamptz not null default now(),
  primary key (espacio, clave)
);

alter table public.provider_cache enable row level security;
