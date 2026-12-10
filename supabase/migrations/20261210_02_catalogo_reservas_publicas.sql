BEGIN;

ALTER TABLE public.servicios
  ADD COLUMN IF NOT EXISTS reservable_publicamente boolean NOT NULL DEFAULT false;

DO $validation$
DECLARE
  v_id text;
  v_ids constant text[] := ARRAY[
    'capping',
    'esmaltado_semi',
    'soft_gel',
    'lifting_pestanas',
    'extensiones_de_pestanas_vol_natural',
    'mantenimiento_extensiones_de_pestanas_hasta_21_dias'
  ];
BEGIN
  FOREACH v_id IN ARRAY v_ids LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.servicios AS s
      WHERE s.id = v_id
    ) THEN
      RAISE EXCEPTION
        'Falta el servicio requerido para el catálogo público: %',
        v_id;
    END IF;
  END LOOP;
END;
$validation$;

UPDATE public.servicios AS s
SET reservable_publicamente = true
WHERE s.id IN (
  'capping',
  'esmaltado_semi',
  'soft_gel',
  'lifting_pestanas',
  'extensiones_de_pestanas_vol_natural',
  'mantenimiento_extensiones_de_pestanas_hasta_21_dias'
);

CREATE OR REPLACE FUNCTION public.catalogo_reservas_publicas()
RETURNS TABLE(
  servicio_id text,
  servicio_nombre text,
  duracion integer,
  precio numeric,
  orden integer,
  profesional_id uuid,
  profesional_nombre text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT
    s.id AS servicio_id,
    s.nombre AS servicio_nombre,
    s.duracion,
    s.precio,
    s.orden,
    p.id AS profesional_id,
    p.nombre AS profesional_nombre
  FROM public.servicios AS s
  INNER JOIN public.profesionales_servicios AS ps
    ON ps.servicio_id = s.id
  INNER JOIN public.profesionales AS p
    ON p.id = ps.profesional_id
  WHERE COALESCE(s.activo, false)
    AND COALESCE(s.reservable_publicamente, false)
    AND COALESCE(p.activa, false)
    AND COALESCE(p.reservable_publicamente, false)
  ORDER BY
    s.orden NULLS LAST,
    s.nombre,
    p.nombre,
    p.id;
$function$;

REVOKE ALL ON FUNCTION public.catalogo_reservas_publicas()
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.catalogo_reservas_publicas()
  TO anon, authenticated;

COMMIT;
