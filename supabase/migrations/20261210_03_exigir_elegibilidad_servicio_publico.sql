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
    AND COALESCE(s.reservable_publicamente, false)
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

CREATE OR REPLACE FUNCTION public.crear_turno_publico(p_solicitud_id uuid, p_cliente text, p_telefono_e164 text, p_servicio text, p_fecha date, p_hora time without time zone, p_profesional_id uuid DEFAULT NULL::uuid, p_nota text DEFAULT ''::text)
 RETURNS TABLE(reserva_id uuid, fecha date, hora time without time zone, profesional_id uuid, estado text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_nombre text;
  v_telefono text;
  v_normalizado text;
  v_nota text;
  v_huella bytea;

  v_solicitud public.solicitudes_reserva_publica%ROWTYPE;

  v_inicio timestamp without time zone;
  v_fin timestamp without time zone;
  v_dia integer;

  v_precio numeric;
  v_duracion integer;
  v_duracion_insertada integer;

  v_candidatas uuid[];
  v_candidata uuid;
  v_profesional uuid;
  v_cliente_id uuid;
  v_turno_id uuid;

  v_lock integer;
BEGIN

  IF pg_catalog.current_setting('transaction_isolation')
       <> 'read committed' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'No se pudo procesar la reserva en esta transacción.';
  END IF;


  -- ==========================================================
  -- Validación de entrada
  -- ==========================================================

  IF p_solicitud_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'Falta el identificador de la solicitud.';
  END IF;

  v_nombre :=
    pg_catalog.btrim(COALESCE(p_cliente, ''));

  v_telefono :=
    pg_catalog.btrim(COALESCE(p_telefono_e164, ''));

  v_nota :=
    pg_catalog.btrim(COALESCE(p_nota, ''));


  IF v_nombre = ''
     OR pg_catalog.char_length(v_nombre) > 120 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'Ingresá un nombre de entre 1 y 120 caracteres.';
  END IF;


  IF v_telefono !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'Ingresá un teléfono internacional válido con + y código de país.';
  END IF;

  v_normalizado :=
    pg_catalog.substr(v_telefono, 2);


  IF pg_catalog.char_length(v_nota) > 1000 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'La nota no puede superar los 1000 caracteres.';
  END IF;


  IF p_servicio IS NULL
     OR pg_catalog.btrim(p_servicio) = ''
     OR pg_catalog.char_length(p_servicio) > 200 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'Seleccioná un servicio válido.';
  END IF;


  IF p_fecha IS NULL
     OR NOT pg_catalog.isfinite(p_fecha)
     OR p_hora IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'Ingresá una fecha y una hora válidas.';
  END IF;


  IF p_hora >= time '24:00:00' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE = 'Ingresá una hora de inicio válida.';
  END IF;


  v_inicio := p_fecha + p_hora;


  -- ==========================================================
  -- Huella idempotente
  -- ==========================================================

  v_huella := pg_catalog.sha256(
    pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'version', 1,
        'cliente', v_nombre,
        'telefono_e164', v_telefono,
        'servicio', p_servicio,
        'fecha',
          pg_catalog.to_char(
            v_inicio,
            'YYYY-MM-DD'
          ),
        'hora',
          pg_catalog.to_char(
            v_inicio,
            'HH24:MI:SS.US'
          ),
        'profesional_id',
          p_profesional_id,
        'nota',
          v_nota
      )::text,
      'UTF8'
    )
  );


  -- ==========================================================
  -- Lock de idempotencia
  -- ==========================================================

  v_lock := (
    (
      'x' ||
      pg_catalog.substr(
        pg_catalog.md5(p_solicitud_id::text),
        1,
        7
      )
    )::bit(28)
  )::integer;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    71001,
    v_lock
  );


  SELECT sr.*
  INTO v_solicitud
  FROM public.solicitudes_reserva_publica AS sr
  WHERE sr.solicitud_id = p_solicitud_id
  FOR SHARE OF sr;


  IF FOUND THEN

    IF v_solicitud.huella
         IS DISTINCT FROM v_huella THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P1001',
        MESSAGE =
          'La solicitud ya fue utilizada con otros datos.';
    END IF;


    RETURN QUERY
    SELECT
      v_solicitud.turno_id,
      v_solicitud.fecha,
      v_solicitud.hora,
      v_solicitud.profesional_id,
      v_solicitud.estado;

    RETURN;

  END IF;


  -- ==========================================================
  -- Fecha futura
  -- ==========================================================

  IF v_inicio <= (
    pg_catalog.clock_timestamp()
      AT TIME ZONE 'America/Montevideo'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'Seleccioná una fecha y una hora futuras.';
  END IF;


  v_dia :=
    EXTRACT(ISODOW FROM p_fecha)::integer;


  -- Agenda actual: lunes 1 a sábado 6.
  IF v_dia NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'El horario ya no está disponible.';
  END IF;


  -- ==========================================================
  -- Servicio: precio y duración siempre server-side
  -- ==========================================================

  SELECT
    s.precio,
    s.duracion
  INTO
    v_precio,
    v_duracion
  FROM public.servicios AS s
  WHERE s.id = p_servicio
    AND COALESCE(s.activo, false)
    AND COALESCE(s.reservable_publicamente, false)
  FOR SHARE OF s;


  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'El servicio no está disponible.';
  END IF;


  IF v_duracion IS NULL
     OR v_duracion <= 0
     OR v_precio IS NULL
     OR v_precio < 0
     OR v_precio::text IN (
       'NaN',
       'Infinity',
       '-Infinity'
     ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'El servicio no está disponible.';
  END IF;


  v_fin :=
    v_inicio
    + pg_catalog.make_interval(
        mins => v_duracion
      );


  -- ==========================================================
  -- Profesionales candidatas
  -- ==========================================================

  SELECT
    pg_catalog.array_agg(
      p.id
      ORDER BY p.id
    )
  INTO v_candidatas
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
    );


  IF v_candidatas IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'El horario ya no está disponible.';
  END IF;


  -- ==========================================================
  -- Locks de agenda
  -- ==========================================================

  -- Se generan todas las fechas tocadas por el intervalo completo y se
  -- ordenan todas las claves juntas antes de adquirir cualquier lock.
  FOR v_lock IN

    SELECT DISTINCT
      (
        (
          'x' ||
          pg_catalog.substr(
            pg_catalog.md5(
              c.id::text
              || ':'
              || pg_catalog.to_char(
                   f.fecha::date,
                   'YYYY-MM-DD'
                 )
            ),
            1,
            7
          )
        )::bit(28)
      )::integer AS clave

    FROM pg_catalog.unnest(
      v_candidatas
    ) AS c(id)

    CROSS JOIN LATERAL pg_catalog.generate_series(
      p_fecha::timestamp,
      (v_fin::date)::timestamp,
      interval '1 day'
    ) AS f(fecha)

    ORDER BY clave

  LOOP

    PERFORM pg_catalog.pg_advisory_xact_lock(
      71002,
      v_lock
    );

  END LOOP;


  -- Revalidar el tiempo después de esperar locks.
  IF v_inicio <= (
    pg_catalog.clock_timestamp()
      AT TIME ZONE 'America/Montevideo'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'El horario ya no está disponible.';
  END IF;


  -- ==========================================================
  -- Buscar una profesional realmente disponible
  -- ==========================================================

  FOREACH v_candidata IN ARRAY v_candidatas
  LOOP

    IF NOT EXISTS (
      SELECT 1
      FROM public.profesionales AS p
      WHERE p.id = v_candidata
        AND COALESCE(p.activa, false)
        AND COALESCE(p.reservable_publicamente, false)
        AND EXISTS (
          SELECT 1
          FROM public.profesionales_servicios AS ps
          WHERE ps.profesional_id = p.id
            AND ps.servicio_id = p_servicio
        )
    ) THEN
      CONTINUE;
    END IF;


    -- Jornada completa.
    IF NOT EXISTS (
      SELECT 1
      FROM public.horarios_profesionales AS hp
      WHERE hp.profesional_id = v_candidata
        AND hp.dia_semana = v_dia
        AND COALESCE(hp.activo, false)
        AND hp.hora_inicio IS NOT NULL
        AND hp.hora_fin IS NOT NULL
        AND hp.hora_inicio < hp.hora_fin
        AND v_inicio >=
              p_fecha + hp.hora_inicio
        AND v_fin <=
              p_fecha + hp.hora_fin
    ) THEN
      CONTINUE;
    END IF;


    -- Licencias.
    IF EXISTS (
      SELECT 1
      FROM public.licencias_profesionales AS lp
      WHERE lp.profesional_id = v_candidata
        AND p_fecha BETWEEN
              lp.fecha_desde
              AND lp.fecha_hasta
    ) THEN
      CONTINUE;
    END IF;


    -- Si existen turnos bloqueantes con datos
    -- insuficientes, no declarar libre.
    IF EXISTS (
      SELECT 1
      FROM public.turnos AS t
      LEFT JOIN public.servicios AS se
        ON se.id = t.servicio
      WHERE t.profesional_id = v_candidata
        AND t.fecha = p_fecha
        AND t.estado IN (
          'pendiente',
          'confirmado',
          'completado',
          'ausente'
        )
        AND (
          t.hora IS NULL
          OR COALESCE(
               t.duracion,
               se.duracion
             ) IS NULL
          OR COALESCE(
               t.duracion,
               se.duracion
             ) <= 0
        )
    ) THEN
      CONTINUE;
    END IF;


    -- Solapamiento.
    IF EXISTS (
      SELECT 1
      FROM public.turnos AS t
      LEFT JOIN public.servicios AS se
        ON se.id = t.servicio
      WHERE t.profesional_id = v_candidata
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
          + pg_catalog.make_interval(
              mins => COALESCE(
                t.duracion,
                se.duracion
              )
            )
        )
        AND (
          t.fecha + t.hora
        ) < v_fin
    ) THEN
      CONTINUE;
    END IF;


    v_profesional := v_candidata;
    EXIT;

  END LOOP;


  IF v_profesional IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'El horario ya no está disponible.';
  END IF;


  -- ==========================================================
  -- Identidad central
  -- ==========================================================

  SELECT c.id
  INTO v_cliente_id
  FROM public.clientes AS c
  WHERE c.telefono_normalizado =
        v_normalizado;


  IF NOT FOUND THEN

    BEGIN

      INSERT INTO public.clientes AS c (
        nombre,
        telefono,
        telefono_normalizado
      )
      VALUES (
        v_nombre,
        v_telefono,
        v_normalizado
      )
      RETURNING c.id
      INTO v_cliente_id;


    EXCEPTION
      WHEN unique_violation THEN

        SELECT c.id
        INTO v_cliente_id
        FROM public.clientes AS c
        WHERE c.telefono_normalizado =
              v_normalizado;


        IF NOT FOUND THEN
          RAISE EXCEPTION USING
            ERRCODE = 'P1001',
            MESSAGE =
              'No se pudo completar la reserva.';
        END IF;

    END;

  END IF;


  IF v_cliente_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'No se pudo completar la reserva.';
  END IF;


  -- ==========================================================
  -- Crear turno
  -- ==========================================================

  INSERT INTO public.turnos AS t (
    cliente_id,
    cliente,
    telefono,
    servicio,
    profesional_id,
    fecha,
    hora,
    estado,
    origen,
    nota,
    precio
  )
  VALUES (
    v_cliente_id,
    v_nombre,
    v_telefono,
    p_servicio,
    v_profesional,
    p_fecha,
    p_hora,
    'pendiente',
    'publico',
    v_nota,
    v_precio
  )
  RETURNING
    t.id,
    t.duracion
  INTO
    v_turno_id,
    v_duracion_insertada;


  IF v_turno_id IS NULL
     OR v_duracion_insertada
          IS DISTINCT FROM v_duracion THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'No se pudo completar la reserva.';
  END IF;


  -- ==========================================================
  -- Registrar idempotencia
  -- ==========================================================

  INSERT INTO public.solicitudes_reserva_publica (
    solicitud_id,
    huella,
    turno_id,
    fecha,
    hora,
    profesional_id,
    estado
  )
  VALUES (
    p_solicitud_id,
    v_huella,
    v_turno_id,
    p_fecha,
    p_hora,
    v_profesional,
    'pendiente'
  );


  RETURN QUERY
  SELECT
    v_turno_id,
    p_fecha,
    p_hora,
    v_profesional,
    'pendiente'::text;


EXCEPTION

  WHEN SQLSTATE 'P1001' THEN
    RAISE;

  WHEN OTHERS THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P1001',
      MESSAGE =
        'No se pudo completar la reserva. Conservá la solicitud para reintentar.';

END;
$function$;

REVOKE ALL ON FUNCTION public.crear_turno_publico(uuid, text, text, text, date, time without time zone, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.crear_turno_publico(uuid, text, text, text, date, time without time zone, uuid, text)
  TO anon, authenticated;

COMMIT;
