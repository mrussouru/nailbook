BEGIN;

-- V1: una fila por intento. No aplica SQL a ningún entorno por sí sola.
-- Dependencia externa confirmada en DEV por el responsable del proyecto:
-- seguimientos_clientes(cliente_id, estado, enviado_en). No se modifica el CRM
-- del equipo. Su selector todavía NO consulta el cooldown ni reservas de Tamara.
--
-- Contrato de automatización (pendiente de conectar):
-- 1. Seleccionar candidatos (esto NO autoriza un envío).
-- 2. Reclamar con turno, servicio y mensaje final. Solo una respuesta con una
--    fila NUEVA autoriza UN intento de envío, usando su telefono y mensaje.
-- 3. Confirmar por el id devuelto cuando Evolution confirme el envío.
-- 4. Un error inequívoco de NO envío permite marcar fallido y reclamar de nuevo.
--    Un timeout/resultado ambiguo conserva pendiente: conciliar con Evolution,
--    nunca reenviar a ciegas. No hay vencimiento ni liberación automática.
-- Si se pierde la respuesta del reclamo, NO enviar: la reserva queda bloqueada
-- para conciliación. Repetir confirmar/fallar es seguro; repetir ENVIAR no lo es.

CREATE TABLE public.seguimientos_tamara (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  turno_id uuid NOT NULL REFERENCES public.turnos_tamara(id) ON DELETE RESTRICT,
  servicio_id uuid NOT NULL REFERENCES public.servicios_tamara(id) ON DELETE RESTRICT,
  tipo text NOT NULL DEFAULT 'mantenimiento' CHECK (tipo = 'mantenimiento'),
  fecha_objetivo date NOT NULL CHECK (isfinite(fecha_objetivo)),
  estado text NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'enviado', 'fallido', 'cancelado')),
  enviado_en timestamptz,
  telefono text NOT NULL CHECK (btrim(telefono) <> ''),
  mensaje text NOT NULL CHECK (btrim(mensaje) <> ''),
  id_mensaje_externo text CHECK (id_mensaje_externo IS NULL OR btrim(id_mensaje_externo) <> ''),
  ultimo_error text CHECK (ultimo_error IS NULL OR btrim(ultimo_error) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  finalizado_en timestamptz,
  CONSTRAINT seguimientos_tamara_envio_estado_check
    CHECK ((estado = 'enviado') = (enviado_en IS NOT NULL)),
  CONSTRAINT seguimientos_tamara_finalizacion_check
    CHECK ((estado = 'pendiente') = (finalizado_en IS NULL)),
  CONSTRAINT seguimientos_tamara_fallo_check
    CHECK (estado <> 'fallido' OR ultimo_error IS NOT NULL)
);

-- Un contacto por atención, aunque haya varios conceptos o cambie el servicio
-- elegido. Los intentos inequívocamente fallidos no consumen esa oportunidad.
-- Cancelado es terminal; reservado para conciliación administrativa, sin RPC de
-- cancelación en V1. Nunca se borra ni reutiliza una fila fallida para reintentar.
CREATE UNIQUE INDEX seguimientos_tamara_turno_tipo_unico
  ON public.seguimientos_tamara (turno_id, tipo)
  WHERE estado IN ('pendiente', 'enviado', 'cancelado');

-- También bloquea dos atenciones distintas de una misma clienta mientras el
-- resultado del primer envío está pendiente, incluso si cambia su elegibilidad.
CREATE UNIQUE INDEX seguimientos_tamara_cliente_pendiente_unico
  ON public.seguimientos_tamara (cliente_id)
  WHERE estado = 'pendiente';

CREATE INDEX seguimientos_tamara_cooldown_idx
  ON public.seguimientos_tamara (cliente_id, enviado_en DESC)
  WHERE estado = 'enviado';

ALTER TABLE public.seguimientos_tamara ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.seguimientos_tamara
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.seguimientos_mantenimiento_tamara_pendientes()
RETURNS TABLE (
  turno_id uuid,
  cliente_id uuid,
  cliente text,
  telefono text,
  servicio_id uuid,
  servicio text,
  fecha_servicio date,
  dias_seguimiento integer,
  fecha_objetivo date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET timezone TO 'America/Montevideo'
AS $function$
  WITH relevantes AS (
    SELECT t.id AS turno_id, t.cliente_id, t.fecha AS fecha_servicio,
           s.id AS servicio_id, s.nombre AS servicio, s.dias_seguimiento,
           row_number() OVER (
             PARTITION BY t.cliente_id
             ORDER BY t.fecha DESC NULLS LAST, t.hora DESC NULLS LAST,
                      t.id DESC, d.orden DESC NULLS LAST, d.id DESC
           ) AS posicion
    FROM public.turnos_tamara t
    JOIN public.detalles_turnos_tamara d ON d.turno_id = t.id
    JOIN public.servicios_tamara s ON s.id = d.servicio_id
    WHERE t.estado = 'completado'
      AND s.seguimiento_activo = true
  )
  -- Se elige primero la última atención RELEVANTE, nunca la última en general.
  -- Empates de fecha/hora: mayor UUID de turno (desempate, no cronología).
  -- Dentro de ese turno: mayor orden no nulo, luego mayor id de detalle.
  -- Días inválidos en el último relevante bloquean: no resucitar uno más viejo.
  SELECT r.turno_id, c.id, c.nombre, c.telefono_normalizado,
         r.servicio_id, r.servicio, r.fecha_servicio, r.dias_seguimiento,
         (r.fecha_servicio + r.dias_seguimiento)::date AS fecha_objetivo
  FROM relevantes r
  JOIN public.clientes c ON c.id = r.cliente_id
  WHERE r.posicion = 1
    AND r.dias_seguimiento IS NOT NULL
    AND r.dias_seguimiento > 0
    AND isfinite(r.fecha_servicio)
    AND (r.fecha_servicio + r.dias_seguimiento) <= CURRENT_DATE
    AND c.comunicaciones_habilitadas = true
    AND nullif(btrim(c.telefono_normalizado), '') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.turnos_tamara futuro
      JOIN public.detalles_turnos_tamara df ON df.turno_id = futuro.id
      JOIN public.servicios_tamara sf ON sf.id = df.servicio_id
      WHERE futuro.cliente_id = c.id
        AND futuro.estado IN ('pendiente', 'confirmado')
        AND futuro.fecha >= CURRENT_DATE
        AND sf.seguimiento_activo = true
    )
    -- V1 incluye citas de hoy, como el selector del equipo. Solo conceptos
    -- vinculados al catálogo bloquean: trabajo_estimado libre NO se interpreta.
    AND NOT EXISTS (
      SELECT 1 FROM public.seguimientos_tamara st
      WHERE st.turno_id = r.turno_id AND st.tipo = 'mantenimiento'
        AND st.estado IN ('pendiente', 'enviado', 'cancelado')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.seguimientos_tamara st
      WHERE st.cliente_id = c.id AND st.estado = 'pendiente'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.seguimientos_clientes sc
      WHERE sc.cliente_id = c.id AND sc.estado = 'enviado'
        AND sc.enviado_en >= now() - interval '7 days'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.seguimientos_tamara st
      WHERE st.cliente_id = c.id AND st.estado = 'enviado'
        AND st.enviado_en >= now() - interval '7 days'
    )
  ORDER BY fecha_objetivo, r.turno_id;
$function$;

CREATE FUNCTION public.reclamar_seguimiento_mantenimiento_tamara(
  p_turno_id uuid,
  p_servicio_id uuid,
  p_mensaje text
)
RETURNS SETOF public.seguimientos_tamara
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
SET timezone TO 'America/Montevideo'
AS $function$
DECLARE
  v_cliente_id uuid;
  v_candidato record;
BEGIN
  -- El segundo reclamo debe ver lo confirmado por el primero tras esperar.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'El reclamo requiere una transacción READ COMMITTED';
  END IF;
  IF p_turno_id IS NULL OR p_servicio_id IS NULL
     OR nullif(btrim(p_mensaje), '') IS NULL THEN
    RAISE EXCEPTION 'Turno, servicio y mensaje son obligatorios';
  END IF;

  SELECT t.cliente_id INTO v_cliente_id
  FROM public.turnos_tamara t WHERE t.id = p_turno_id;
  IF v_cliente_id IS NULL THEN
    RETURN;
  END IF;

  -- Serializa reclamos Tamara por clienta y cambios de su teléfono/exclusión
  -- durante esta transacción. El bloqueo termina ANTES de llamar a Evolution.
  PERFORM c.id FROM public.clientes c WHERE c.id = v_cliente_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  PERFORM t.id FROM public.turnos_tamara t
  WHERE t.id = p_turno_id AND t.cliente_id = v_cliente_id
    AND t.estado = 'completado' FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;

  PERFORM s.id FROM public.servicios_tamara s
  WHERE s.id = p_servicio_id AND s.seguimiento_activo = true FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;

  PERFORM d.id FROM public.detalles_turnos_tamara d
  WHERE d.turno_id = p_turno_id AND d.servicio_id = p_servicio_id FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;

  -- Reutiliza TODAS las condiciones del selector bajo el bloqueo, con una
  -- nueva instantánea READ COMMITTED. No confía en el candidato previo de n8n.
  SELECT c.* INTO v_candidato
  FROM public.seguimientos_mantenimiento_tamara_pendientes() c
  WHERE c.turno_id = p_turno_id AND c.servicio_id = p_servicio_id
    AND c.cliente_id = v_cliente_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- Se persisten exactamente el mensaje recibido (sin trim) y el teléfono
  -- canónico leído ahora. No hay argumento telefono ni plantilla/link público.
  RETURN QUERY
  INSERT INTO public.seguimientos_tamara (
    cliente_id, turno_id, servicio_id, fecha_objetivo, telefono, mensaje
  ) VALUES (
    v_candidato.cliente_id, v_candidato.turno_id, v_candidato.servicio_id,
    v_candidato.fecha_objetivo, v_candidato.telefono, p_mensaje
  )
  ON CONFLICT DO NOTHING
  RETURNING *;
  -- Cero filas = NO enviar. Nunca se devuelve una reserva de otra ejecución.
END;
$function$;

CREATE FUNCTION public.confirmar_seguimiento_mantenimiento_tamara(
  p_seguimiento_id uuid,
  p_id_mensaje_externo text DEFAULT NULL
)
RETURNS SETOF public.seguimientos_tamara
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_seguimiento public.seguimientos_tamara%ROWTYPE;
  v_ahora timestamptz;
BEGIN
  SELECT st.* INTO v_seguimiento FROM public.seguimientos_tamara st
  WHERE st.id = p_seguimiento_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La reserva no existe'; END IF;
  IF p_id_mensaje_externo IS NOT NULL AND btrim(p_id_mensaje_externo) = '' THEN
    RAISE EXCEPTION 'El identificador del mensaje no puede estar vacío';
  END IF;

  IF v_seguimiento.estado = 'enviado' THEN
    IF p_id_mensaje_externo IS NOT NULL
       AND p_id_mensaje_externo IS DISTINCT FROM v_seguimiento.id_mensaje_externo THEN
      RAISE EXCEPTION 'La reserva ya fue confirmada con otro identificador de mensaje';
    END IF;
    RETURN NEXT v_seguimiento;
    RETURN;
  END IF;
  IF v_seguimiento.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Solo se puede confirmar una reserva pendiente';
  END IF;

  -- Después de un envío exitoso NO se reevalúa elegibilidad ni se cambia el
  -- teléfono/mensaje del intento. enviado_en registra el instante de confirmación
  -- en DB (no un acuse de lectura/entrega al dispositivo). También resuelve un
  -- pendiente con resultado anteriormente ambiguo si Evolution confirma éxito.
  v_ahora := clock_timestamp();
  RETURN QUERY UPDATE public.seguimientos_tamara st
  SET estado = 'enviado', enviado_en = v_ahora,
      finalizado_en = v_ahora, actualizado_en = v_ahora,
      id_mensaje_externo = p_id_mensaje_externo
  WHERE st.id = p_seguimiento_id RETURNING st.*;
END;
$function$;

CREATE FUNCTION public.fallar_seguimiento_mantenimiento_tamara(
  p_seguimiento_id uuid,
  p_error text,
  p_no_enviado_confirmado boolean DEFAULT false
)
RETURNS SETOF public.seguimientos_tamara
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_seguimiento public.seguimientos_tamara%ROWTYPE;
  v_ahora timestamptz;
BEGIN
  IF nullif(btrim(p_error), '') IS NULL OR p_no_enviado_confirmado IS NULL THEN
    RAISE EXCEPTION 'Indicá el error y si está confirmado que no hubo envío';
  END IF;
  SELECT st.* INTO v_seguimiento FROM public.seguimientos_tamara st
  WHERE st.id = p_seguimiento_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La reserva no existe'; END IF;

  -- Repetir un reporte no revierte un éxito ni libera otro intento posterior.
  IF v_seguimiento.estado IN ('enviado', 'fallido') THEN
    RETURN NEXT v_seguimiento;
    RETURN;
  END IF;
  IF v_seguimiento.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La reserva está cancelada';
  END IF;

  v_ahora := clock_timestamp();
  RETURN QUERY UPDATE public.seguimientos_tamara st
  SET estado = CASE WHEN p_no_enviado_confirmado THEN 'fallido' ELSE 'pendiente' END,
      ultimo_error = p_error, actualizado_en = v_ahora,
      finalizado_en = CASE WHEN p_no_enviado_confirmado THEN v_ahora ELSE NULL END
  WHERE st.id = p_seguimiento_id RETURNING st.*;
  -- Un fallo definitivo libera las barreras parciales al COMMIT. Un futuro
  -- reclamo crea OTRO id y revalida TODO, conservando este intento para auditoría.
  -- Nunca marcar definitivo un timeout, desconexión o respuesta no concluyente.
END;
$function$;

-- Confirmado: n8n usa la credencial Supabase API con Service Role Secret.
-- Solo service_role recibe EXECUTE; PUBLIC, anon y authenticated quedan sin acceso.
-- Los RPC SECURITY DEFINER son la interfaz de automatización. No se concede
-- acceso directo a seguimientos_tamara; se mantiene el REVOKE de la tabla.
REVOKE ALL ON FUNCTION public.seguimientos_mantenimiento_tamara_pendientes()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.reclamar_seguimiento_mantenimiento_tamara(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.confirmar_seguimiento_mantenimiento_tamara(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fallar_seguimiento_mantenimiento_tamara(uuid, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.seguimientos_mantenimiento_tamara_pendientes()
  TO service_role;
GRANT EXECUTE ON FUNCTION public.reclamar_seguimiento_mantenimiento_tamara(uuid, uuid, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.confirmar_seguimiento_mantenimiento_tamara(uuid, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.fallar_seguimiento_mantenimiento_tamara(uuid, text, boolean)
  TO service_role;

-- Límites de concurrencia: los índices protegen reclamos de Tamara, no envíos
-- del equipo, cuyos RPC no participan del protocolo. Cambios de agenda/consentimiento
-- después del COMMIT del reclamo no pueden deshacer un WhatsApp ya iniciado.
-- El consumidor debe desactivar reintentos automáticos de envío HTTP y conciliar
-- resultados ambiguos; este SQL no garantiza exactly-once en un sistema externo.

COMMIT;
