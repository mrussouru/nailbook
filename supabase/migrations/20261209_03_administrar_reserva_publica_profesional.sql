BEGIN;

CREATE FUNCTION public.configurar_reserva_publica_profesional(
  p_profesional_id uuid,
  p_habilitada boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_actualizadas bigint;
BEGIN
  IF auth.uid() IS NULL OR public.es_dueno() IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'No autorizado.';
  END IF;

  IF p_profesional_id IS NULL OR p_habilitada IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '22004',
      MESSAGE = 'Indicá una profesional y el estado de reservas online.';
  END IF;

  UPDATE public.profesionales
  SET reservable_publicamente = p_habilitada
  WHERE id = p_profesional_id;

  GET DIAGNOSTICS v_actualizadas = ROW_COUNT;
  IF v_actualizadas <> 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'No se pudo actualizar la profesional.';
  END IF;

  RETURN p_habilitada;
END;
$function$;

REVOKE ALL ON FUNCTION public.configurar_reserva_publica_profesional(uuid, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.configurar_reserva_publica_profesional(uuid, boolean)
  TO authenticated;

COMMIT;
