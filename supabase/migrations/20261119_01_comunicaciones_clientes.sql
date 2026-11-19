BEGIN;

ALTER TABLE public.clientes
  ADD COLUMN comunicaciones_habilitadas boolean NOT NULL DEFAULT true,
  ADD COLUMN motivo_exclusion_comunicaciones text,
  ADD COLUMN fecha_exclusion_comunicaciones timestamptz;

CREATE OR REPLACE FUNCTION public.configurar_comunicaciones_cliente(
  p_cliente_id uuid,
  p_habilitadas boolean,
  p_motivo text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  comunicaciones_habilitadas boolean,
  motivo_exclusion_comunicaciones text,
  fecha_exclusion_comunicaciones timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_motivo text;
BEGIN
  IF NOT public.es_dueno() THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_cliente_id IS NULL THEN
    RAISE EXCEPTION 'Clienta inválida';
  END IF;

  IF p_habilitadas IS NULL THEN
    RAISE EXCEPTION 'La configuración de comunicaciones es obligatoria';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.clientes c
    WHERE c.id = p_cliente_id
  ) THEN
    RAISE EXCEPTION 'Clienta no encontrada';
  END IF;

  v_motivo := NULLIF(trim(p_motivo), '');

  UPDATE public.clientes c
  SET
    comunicaciones_habilitadas = p_habilitadas,
    motivo_exclusion_comunicaciones =
      CASE WHEN p_habilitadas THEN NULL ELSE v_motivo END,
    fecha_exclusion_comunicaciones =
      CASE WHEN p_habilitadas THEN NULL ELSE now() END
  WHERE c.id = p_cliente_id;

  RETURN QUERY
  SELECT
    c.id,
    c.comunicaciones_habilitadas,
    c.motivo_exclusion_comunicaciones,
    c.fecha_exclusion_comunicaciones
  FROM public.clientes c
  WHERE c.id = p_cliente_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.configurar_comunicaciones_cliente(uuid, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.configurar_comunicaciones_cliente(uuid, boolean, text) FROM anon;
REVOKE ALL ON FUNCTION public.configurar_comunicaciones_cliente(uuid, boolean, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.configurar_comunicaciones_cliente(uuid, boolean, text) FROM service_role;

GRANT EXECUTE ON FUNCTION public.configurar_comunicaciones_cliente(uuid, boolean, text) TO authenticated;

COMMIT;
