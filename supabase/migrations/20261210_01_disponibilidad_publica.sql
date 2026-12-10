BEGIN;

CREATE OR REPLACE FUNCTION public.disponibilidad_publica(
  p_servicio text,
  p_fecha date,
  p_profesional_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(
  hora time without time zone,
  profesional_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_duracion integer;
  v_precio numeric;
  v_dia integer;
  v_profesional uuid;
  v_hora time without time zone;
  v_inicio timestamp without time zone;
  v_fin timestamp without time zone;
BEGIN
  IF p_servicio IS NULL
     OR pg_catalog.btrim(p_servicio) = ''
     OR p_fecha IS NULL
     OR NOT pg_catalog.isfinite(p_fecha)
  THEN
    RETURN;
  END IF;

  SELECT
    s.duracion,
    s.precio
  INTO
    v_duracion,
    v_precio
  FROM public.servicios AS s
  WHERE s.id = p_servicio
    AND COALESCE(s.activo, false)
  FOR SHARE OF s;

  IF NOT FOUND
     OR v_duracion IS NULL
     OR v_duracion <= 0
     OR v_precio IS NULL
     OR v_precio < 0
     OR v_precio::text IN ('NaN', 'Infinity', '-Infinity')
  THEN
    RETURN;
  END IF;

  v_dia := EXTRACT(ISODOW FROM p_fecha)::integer;

  IF v_dia NOT BETWEEN 1 AND 6 THEN
    RETURN;
  END IF;

  FOR v_profesional IN
    SELECT p.id
    FROM public.profesionales AS p
    WHERE COALESCE(p.activa, false)
      AND COALESCE(p.reservable_publicamente, false)
      AND (
        p_profesional_id IS NULL
        OR p.id = p_profesional_id
      )
      AND EXISTS (
        SELECT 1
        FROM public.profesionales_servicios AS ps
        WHERE ps.profesional_id = p.id
          AND ps.servicio_id = p_servicio
      )
    ORDER BY p.id
  LOOP
    -- Un dato bloqueante incompleto impide declarar libre cualquier horario
    -- de esa profesional de forma conservadora.
    IF EXISTS (
      SELECT 1
      FROM public.turnos AS t
      WHERE t.profesional_id = v_profesional
        AND t.estado IN (
          'pendiente',
          'confirmado',
          'completado',
          'ausente'
        )
        AND (
          t.fecha IS NULL
          OR t.hora IS NULL
          OR t.duracion IS NULL
          OR t.duracion <= 0
        )
    ) THEN
      CONTINUE;
    END IF;

    FOR v_hora IN
      SELECT slots.hora
      FROM (
        VALUES
          (time '09:00'),
          (time '09:30'),
          (time '10:00'),
          (time '10:30'),
          (time '11:00'),
          (time '11:30'),
          (time '12:00'),
          (time '12:30'),
          (time '13:00'),
          (time '14:00'),
          (time '14:30'),
          (time '15:00'),
          (time '15:30'),
          (time '16:00'),
          (time '16:30'),
          (time '17:00'),
          (time '17:30'),
          (time '18:00'),
          (time '18:30'),
          (time '19:00')
      ) AS slots(hora)
  LOOP
    v_inicio := p_fecha + v_hora;
    v_fin := v_inicio + pg_catalog.make_interval(mins => v_duracion);

    IF v_inicio <= (
      pg_catalog.clock_timestamp()
        AT TIME ZONE 'America/Montevideo'
    ) THEN
      CONTINUE;
    END IF;

    -- El servicio completo debe quedar dentro de una jornada activa.
    IF NOT EXISTS (
      SELECT 1
      FROM public.horarios_profesionales AS hp
      WHERE hp.profesional_id = v_profesional
        AND hp.dia_semana = v_dia
        AND COALESCE(hp.activo, false)
        AND hp.hora_inicio IS NOT NULL
        AND hp.hora_fin IS NOT NULL
        AND hp.hora_inicio < hp.hora_fin
        AND v_inicio >= p_fecha + hp.hora_inicio
        AND v_fin <= p_fecha + hp.hora_fin
    ) THEN
      CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.licencias_profesionales AS lp
      WHERE lp.profesional_id = v_profesional
        AND p_fecha BETWEEN lp.fecha_desde AND lp.fecha_hasta
    ) THEN
      CONTINUE;
    END IF;

    -- La duración histórica de un turno es la almacenada en turnos.duracion.
    -- Los intervalos contiguos pasan porque las desigualdades son estrictas.
    IF EXISTS (
      SELECT 1
      FROM public.turnos AS t
      WHERE t.profesional_id = v_profesional
        AND t.fecha <= p_fecha
        AND t.estado IN (
          'pendiente',
          'confirmado',
          'completado',
          'ausente'
        )
        AND v_inicio < (
          t.fecha
          + t.hora
          + pg_catalog.make_interval(mins => t.duracion)
        )
        AND (t.fecha + t.hora) < v_fin
    ) THEN
      CONTINUE;
    END IF;

    hora := v_hora;
    profesional_id := v_profesional;
    RETURN NEXT;
  END LOOP;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.disponibilidad_publica(text, date, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.disponibilidad_publica(text, date, uuid)
  TO anon, authenticated;

COMMIT;
