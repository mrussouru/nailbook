BEGIN;

-- Protocolo común de agenda: todas las claves se calculan con el mismo
-- namespace y se adquieren en orden ascendente para evitar ciclos de locks.
CREATE OR REPLACE FUNCTION public.bloquear_agendas_turno(
  p_profesionales uuid[],
  p_desde date[],
  p_hasta date[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_clave integer;
BEGIN
  IF p_profesionales IS NULL
     OR p_desde IS NULL
     OR p_hasta IS NULL
     OR cardinality(p_profesionales) <> cardinality(p_desde)
     OR cardinality(p_profesionales) <> cardinality(p_hasta)
  THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'No se pudo coordinar la agenda.';
  END IF;

  FOR v_clave IN
    SELECT DISTINCT
      (
        (
          'x' || pg_catalog.substr(
            pg_catalog.md5(
              agenda.profesional_id::text
              || ':'
              || pg_catalog.to_char(fecha::date, 'YYYY-MM-DD')
            ),
            1,
            7
          )
        )::bit(28)
      )::integer
    FROM pg_catalog.unnest(
      p_profesionales,
      p_desde,
      p_hasta
    ) AS agenda(profesional_id, desde, hasta)
    CROSS JOIN LATERAL pg_catalog.generate_series(
      agenda.desde::timestamp,
      agenda.hasta::timestamp,
      interval '1 day'
    ) AS fechas(fecha)
    WHERE agenda.profesional_id IS NOT NULL
      AND agenda.desde IS NOT NULL
      AND agenda.hasta IS NOT NULL
      AND agenda.desde <= agenda.hasta
    ORDER BY 1
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(71002, v_clave);
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.bloquear_agendas_turno(uuid[], date[], date[])
  FROM PUBLIC, anon, authenticated, service_role;

-- La función pública ya toma el lock de inicio antes de comprobar agenda.
-- Se amplía ese mismo protocolo a todas las fechas del intervalo, preservando
-- el lock 71001 y el resto de la definición. Si la función instalada diverge,
-- la migración falla en lugar de reemplazarla a ciegas.
DO $migration$
DECLARE
  v_definicion text;
  v_anterior_fecha text := $old_fecha$
    pg_catalog.to_char(
                   v_inicio,
                   'YYYY-MM-DD'
                 )
  $old_fecha$;
  v_nueva_fecha text := $new_fecha$
    pg_catalog.to_char(f.fecha, 'YYYY-MM-DD')
  $new_fecha$;
  v_anterior_from text := $old_from$
    FROM pg_catalog.unnest(
      v_candidatas
    ) AS c(id)

    ORDER BY clave
  $old_from$;
  v_nueva_from text := $new_from$
    FROM pg_catalog.unnest(
      v_candidatas
    ) AS c(id)
    CROSS JOIN LATERAL pg_catalog.generate_series(
      p_fecha::timestamp,
      (v_fin::date)::timestamp,
      interval '1 day'
    ) AS f(fecha)

    ORDER BY clave
  $new_from$;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'public.crear_turno_publico(uuid,text,text,text,date,time without time zone,uuid,text)'::regprocedure
  )
  INTO v_definicion;

  IF pg_catalog.position(v_anterior_fecha IN v_definicion) = 0
     OR pg_catalog.position(v_anterior_from IN v_definicion) = 0
  THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'La definición de crear_turno_publico no coincide con la base esperada.';
  END IF;

  IF pg_catalog.length(v_definicion)
       - pg_catalog.length(
           pg_catalog.replace(v_definicion, v_anterior_fecha, '')
         )
       <> pg_catalog.length(v_anterior_fecha)
  THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'La fecha del lock público no coincide con la base esperada.';
  END IF;

  IF pg_catalog.length(v_definicion)
       - pg_catalog.length(
           pg_catalog.replace(v_definicion, v_anterior_from, '')
         )
       <> pg_catalog.length(v_anterior_from)
  THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'El bloque del lock público no coincide con la base esperada.';
  END IF;

  v_definicion := pg_catalog.replace(v_definicion, v_anterior_fecha, v_nueva_fecha);
  v_definicion := pg_catalog.replace(v_definicion, v_anterior_from, v_nueva_from);

  EXECUTE v_definicion;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.validar_solapamiento_turno()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_nuevo_bloquea boolean;
  v_anterior_bloquea boolean;
  v_inicio timestamp without time zone;
  v_fin timestamp without time zone;
  v_desde date[] := ARRAY[]::date[];
  v_hasta date[] := ARRAY[]::date[];
  v_profesionales uuid[] := ARRAY[]::uuid[];
BEGIN
  v_nuevo_bloquea := TG_OP <> 'DELETE'
    AND NEW.estado IN ('pendiente', 'confirmado', 'completado', 'ausente');
  v_anterior_bloquea := TG_OP IN ('UPDATE', 'DELETE')
    AND OLD.estado IN ('pendiente', 'confirmado', 'completado', 'ausente');

  IF v_nuevo_bloquea THEN
    IF NEW.profesional_id IS NULL
       OR NEW.fecha IS NULL
       OR NEW.hora IS NULL
       OR NEW.duracion IS NULL
       OR NEW.duracion <= 0
    THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P1001',
        MESSAGE = 'El turno no tiene una duración válida.';
    END IF;

    v_inicio := NEW.fecha + NEW.hora;
    v_fin := v_inicio + pg_catalog.make_interval(mins => NEW.duracion);
    v_profesionales := array_append(v_profesionales, NEW.profesional_id);
    v_desde := array_append(v_desde, NEW.fecha);
    v_hasta := array_append(v_hasta, v_fin::date);
  END IF;

  IF v_anterior_bloquea THEN
    IF OLD.profesional_id IS NULL OR OLD.fecha IS NULL OR OLD.hora IS NULL
       OR OLD.duracion IS NULL OR OLD.duracion <= 0
    THEN
      IF TG_OP = 'UPDATE' AND v_nuevo_bloquea THEN
        RAISE EXCEPTION USING
          ERRCODE = 'P1001',
          MESSAGE = 'El turno anterior no tiene una duración válida.';
      END IF;

      v_profesionales := array_append(v_profesionales, OLD.profesional_id);
      v_desde := array_append(v_desde, OLD.fecha);
      v_hasta := array_append(v_hasta, OLD.fecha);
    ELSE
      v_profesionales := array_append(v_profesionales, OLD.profesional_id);
      v_desde := array_append(v_desde, OLD.fecha);
      v_hasta := array_append(
        v_hasta,
        (OLD.fecha + OLD.hora
          + pg_catalog.make_interval(mins => OLD.duracion))::date
      );
    END IF;
  END IF;

  IF cardinality(v_profesionales) > 0 THEN
    PERFORM public.bloquear_agendas_turno(
      v_profesionales,
      v_desde,
      v_hasta
    );
  END IF;

  IF NOT v_nuevo_bloquea THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.turnos AS t
    WHERE t.id IS DISTINCT FROM NEW.id
      AND t.profesional_id = NEW.profesional_id
      AND t.estado IN ('pendiente', 'confirmado', 'completado', 'ausente')
      AND (
        t.fecha IS NULL
        OR t.hora IS NULL
        OR t.duracion IS NULL
        OR t.duracion <= 0
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'El turno existente no tiene una duración válida.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.turnos AS t
    WHERE t.id IS DISTINCT FROM NEW.id
      AND t.profesional_id = NEW.profesional_id
      AND t.estado IN ('pendiente', 'confirmado', 'completado', 'ausente')
      AND v_inicio < (
        t.fecha + t.hora
        + pg_catalog.make_interval(mins => t.duracion)
      )
      AND (t.fecha + t.hora) < v_fin
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'El horario ya no está disponible.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.validar_solapamiento_turno()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS zz_validar_solapamiento_turno
  ON public.turnos;

-- El prefijo zz hace que este BEFORE trigger se ejecute después de
-- trigger_asignar_duracion_turno en PostgreSQL. La función también valida
-- la duración final, por lo que nunca usa una duración de catálogo al hacer
-- la comprobación de solapamiento.
CREATE TRIGGER zz_validar_solapamiento_turno
BEFORE INSERT OR UPDATE OF profesional_id, fecha, hora, duracion, servicio, estado
OR DELETE ON public.turnos
FOR EACH ROW
EXECUTE FUNCTION public.validar_solapamiento_turno();

COMMIT;
