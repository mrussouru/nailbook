-- Preparada para revisión DEV. NO aplicada por este archivo.
-- Requiere el schema DEV documentado y public.es_dueno(). Sin backfill.
BEGIN;

CREATE TABLE public.tinturas_tamara (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tono text NOT NULL CHECK (btrim(tono) <> ''),
  nombre text NOT NULL CHECK (btrim(nombre) <> ''),
  marca text CHECK (marca IS NULL OR btrim(marca) <> ''),
  linea text CHECK (linea IS NULL OR btrim(linea) <> ''),
  gramos_por_unidad numeric(12,3) CHECK (gramos_por_unidad > 0 AND gramos_por_unidad < 'Infinity'::numeric),
  stock_minimo numeric(12,3) NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0 AND stock_minimo < 'Infinity'::numeric),
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- 0 es un sentinel seguro: los gramos informados deben ser positivos.
CREATE UNIQUE INDEX tinturas_tamara_identidad_unica ON public.tinturas_tamara (
  lower(btrim(tono)), lower(btrim(nombre)),
  coalesce(lower(btrim(marca)), ''), coalesce(lower(btrim(linea)), ''),
  coalesce(gramos_por_unidad, 0)
);

CREATE TABLE public.operaciones_tinturas_tamara (
  id uuid PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN ('entrada','inventario','finalizacion')),
  turno_id uuid REFERENCES public.turnos_tamara(id) ON DELETE RESTRICT,
  tintura_id uuid REFERENCES public.tinturas_tamara(id) ON DELETE RESTRICT,
  fecha_operacion date NOT NULL CHECK (isfinite(fecha_operacion)),
  observacion text,
  motivo text CHECK (motivo IN ('diferencia','vencimiento','derrame','descarte','otro')),
  stock_anterior numeric,
  stock_contado numeric(12,3),
  solicitud jsonb NOT NULL CHECK (jsonb_typeof(solicitud) = 'object'),
  resultado jsonb NOT NULL CHECK (jsonb_typeof(resultado) = 'object'),
  actor uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((tipo = 'finalizacion' AND turno_id IS NOT NULL AND tintura_id IS NULL)
    OR (tipo IN ('entrada','inventario') AND turno_id IS NULL AND tintura_id IS NOT NULL)),
  CHECK ((tipo = 'inventario' AND stock_anterior IS NOT NULL
      AND stock_anterior > '-Infinity'::numeric AND stock_anterior < 'Infinity'::numeric
      AND stock_contado IS NOT NULL AND stock_contado >= 0 AND stock_contado < 'Infinity'::numeric)
    OR (tipo <> 'inventario' AND stock_anterior IS NULL AND stock_contado IS NULL AND motivo IS NULL))
);
CREATE UNIQUE INDEX operaciones_tinturas_finalizacion_unica
  ON public.operaciones_tinturas_tamara(turno_id) WHERE tipo = 'finalizacion';
CREATE INDEX operaciones_tinturas_fecha ON public.operaciones_tinturas_tamara(fecha_operacion, id);
CREATE INDEX operaciones_tinturas_producto ON public.operaciones_tinturas_tamara(tintura_id);

CREATE TABLE public.movimientos_tinturas_tamara (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operacion_id uuid NOT NULL REFERENCES public.operaciones_tinturas_tamara(id) ON DELETE RESTRICT,
  tintura_id uuid NOT NULL REFERENCES public.tinturas_tamara(id) ON DELETE RESTRICT,
  tipo text NOT NULL CHECK (tipo IN ('entrada','consumo_servicio','ajuste')),
  cantidad numeric(12,3) NOT NULL CHECK (
    cantidad > '-Infinity'::numeric AND cantidad < 'Infinity'::numeric AND cantidad <> 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (operacion_id, tintura_id),
  CHECK ((tipo = 'entrada' AND cantidad > 0) OR (tipo = 'consumo_servicio' AND cantidad < 0) OR tipo = 'ajuste')
);
CREATE INDEX movimientos_tinturas_producto ON public.movimientos_tinturas_tamara(tintura_id, created_at, id);

ALTER TABLE public.tinturas_tamara ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operaciones_tinturas_tamara ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_tinturas_tamara ENABLE ROW LEVEL SECURITY;
-- Sin policies de acceso directo: todas las lecturas/escrituras pasan por RPC.
REVOKE ALL ON public.tinturas_tamara, public.operaciones_tinturas_tamara,
  public.movimientos_tinturas_tamara FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.tinturas_exigir_dueno() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR public.es_dueno() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
END $$;

-- Validar ANTES del cast a numeric(12,3): rechazar, no redondear silenciosamente.
CREATE FUNCTION public.tinturas_validar_cantidad(p_valor numeric, p_cero boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_valor IS NULL OR NOT (p_valor >= 0 AND p_valor <= 999999999.999)
    OR (NOT p_cero AND p_valor = 0) OR p_valor <> trunc(p_valor, 3) THEN
    RAISE EXCEPTION 'Cantidad inválida: máximo tres decimales y valor positivo (o cero para inventario/mínimo)' USING ERRCODE = '22023';
  END IF;
END $$;

CREATE FUNCTION public.tinturas_reintento(p_id uuid, p_solicitud jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_op public.operaciones_tinturas_tamara%ROWTYPE;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  IF p_id IS NULL THEN RAISE EXCEPTION 'Falta UUID de operación' USING ERRCODE = '22023'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'La operación requiere READ COMMITTED' USING ERRCODE = '22023';
  END IF;
  -- El mismo UUID serializa incluso solicitudes a distintos productos/turnos.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text, 30112026));
  SELECT * INTO v_op FROM public.operaciones_tinturas_tamara WHERE id = p_id;
  IF FOUND THEN
    IF v_op.actor <> auth.uid() OR v_op.solicitud IS DISTINCT FROM p_solicitud THEN
      RAISE EXCEPTION 'UUID ya utilizado con otros parámetros o responsable' USING ERRCODE = '22023';
    END IF;
    RETURN v_op.resultado;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION public.tinturas_historial_inmutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN RAISE EXCEPTION 'El historial de tinturas es inmutable'; END $$;
CREATE TRIGGER tinturas_operaciones_inmutables BEFORE UPDATE OR DELETE ON public.operaciones_tinturas_tamara
  FOR EACH ROW EXECUTE FUNCTION public.tinturas_historial_inmutable();
CREATE TRIGGER tinturas_movimientos_inmutables BEFORE UPDATE OR DELETE ON public.movimientos_tinturas_tamara
  FOR EACH ROW EXECUTE FUNCTION public.tinturas_historial_inmutable();

CREATE FUNCTION public.tinturas_proteger_estado_turno() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado = 'completado' THEN RAISE EXCEPTION 'Creá la cita y completala mediante completar_atencion_tamara'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.estado = 'completado' AND NEW.estado IS DISTINCT FROM 'completado' THEN
    RAISE EXCEPTION 'No se puede reabrir una atención completada en V1';
  END IF;
  IF OLD.estado IS DISTINCT FROM 'completado' AND NEW.estado = 'completado'
    AND NOT EXISTS (SELECT 1 FROM public.operaciones_tinturas_tamara
      WHERE turno_id = NEW.id AND tipo = 'finalizacion') THEN
    RAISE EXCEPTION 'Completá la atención mediante completar_atencion_tamara';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tinturas_proteger_completado BEFORE UPDATE OF estado ON public.turnos_tamara
  FOR EACH ROW EXECUTE FUNCTION public.tinturas_proteger_estado_turno();

CREATE FUNCTION public.tinturas_proteger_detalles() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid; v_estado text;
BEGIN
  -- Nunca mover un concepto de una cita a otra; la UI no realiza esa operación.
  IF TG_OP = 'UPDATE' AND NEW.turno_id IS DISTINCT FROM OLD.turno_id THEN
    RAISE EXCEPTION 'No se puede trasladar un concepto a otra cita';
  END IF;
  IF TG_OP = 'DELETE' THEN v_id := OLD.turno_id; ELSE v_id := NEW.turno_id; END IF;
  SELECT estado INTO v_estado FROM public.turnos_tamara WHERE id = v_id FOR UPDATE;
  IF v_estado IN ('completado','cancelado','ausente') THEN
    RAISE EXCEPTION 'No se pueden modificar conceptos de una atención cerrada';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER tinturas_serializar_detalles BEFORE INSERT OR UPDATE OR DELETE ON public.detalles_turnos_tamara
  FOR EACH ROW EXECUTE FUNCTION public.tinturas_proteger_detalles();

-- Los servicios con historial se conservan y se desactivan; no se borran físicamente.
-- La FK histórica sigue siendo ON DELETE SET NULL, pero esta guarda evita perder la identidad
-- del servicio referenciado por detalles ya registrados.
CREATE FUNCTION public.tinturas_proteger_borrado_servicio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.detalles_turnos_tamara WHERE servicio_id = OLD.id) THEN
    RAISE EXCEPTION 'No se puede borrar un servicio de Tamara con historial; desactivalo con activo=false'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER tinturas_proteger_delete_servicio
  BEFORE DELETE ON public.servicios_tamara
  FOR EACH ROW EXECUTE FUNCTION public.tinturas_proteger_borrado_servicio();

CREATE FUNCTION public.guardar_tintura_tamara(
  p_id uuid, p_tono text, p_nombre text, p_marca text, p_linea text,
  p_gramos_por_unidad numeric, p_stock_minimo numeric, p_activa boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_existente public.tinturas_tamara%ROWTYPE;
  v_tiene_movimientos boolean;
  v_tono text;
  v_nombre text;
  v_marca text;
  v_linea text;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  PERFORM public.tinturas_validar_cantidad(p_stock_minimo, true);
  IF p_gramos_por_unidad IS NOT NULL THEN PERFORM public.tinturas_validar_cantidad(p_gramos_por_unidad); END IF;
  IF p_id IS NULL OR nullif(btrim(p_tono),'') IS NULL OR nullif(btrim(p_nombre),'') IS NULL OR p_activa IS NULL THEN
    RAISE EXCEPTION 'Completá tono y nombre' USING ERRCODE = '22023';
  END IF;
  v_tono := btrim(p_tono);
  v_nombre := btrim(p_nombre);
  v_marca := nullif(btrim(p_marca),'');
  v_linea := nullif(btrim(p_linea),'');
  SELECT * INTO v_existente FROM public.tinturas_tamara WHERE id = p_id FOR UPDATE;
  IF FOUND THEN
    SELECT EXISTS (SELECT 1 FROM public.movimientos_tinturas_tamara WHERE tintura_id = p_id)
      INTO v_tiene_movimientos;
    IF v_tiene_movimientos AND (
      v_existente.tono IS DISTINCT FROM v_tono OR
      v_existente.nombre IS DISTINCT FROM v_nombre OR
      v_existente.marca IS DISTINCT FROM v_marca OR
      v_existente.linea IS DISTINCT FROM v_linea OR
      v_existente.gramos_por_unidad IS DISTINCT FROM p_gramos_por_unidad
    ) THEN
      RAISE EXCEPTION 'La identidad de una tintura con historial es inmutable; creá otra presentación/producto'
        USING ERRCODE = '22023';
    END IF;
    UPDATE public.tinturas_tamara
      SET tono = CASE WHEN v_tiene_movimientos THEN tono ELSE v_tono END,
          nombre = CASE WHEN v_tiene_movimientos THEN nombre ELSE v_nombre END,
          marca = CASE WHEN v_tiene_movimientos THEN marca ELSE v_marca END,
          linea = CASE WHEN v_tiene_movimientos THEN linea ELSE v_linea END,
          gramos_por_unidad = CASE WHEN v_tiene_movimientos THEN gramos_por_unidad ELSE p_gramos_por_unidad END,
          stock_minimo = p_stock_minimo, activa = p_activa, updated_at = now()
      WHERE id = p_id;
    RETURN p_id;
  END IF;
  INSERT INTO public.tinturas_tamara(id, tono, nombre, marca, linea, gramos_por_unidad, stock_minimo, activa)
    VALUES (p_id, v_tono, v_nombre, v_marca, v_linea, p_gramos_por_unidad, p_stock_minimo, p_activa);
  RETURN p_id;
END $$;

-- Implementación privada compartida. Las firmas públicas no permiten elegir tipo arbitrario.
CREATE FUNCTION public.tinturas_registrar_stock(
  p_operacion_id uuid, p_tintura_id uuid, p_tipo text, p_cantidad numeric,
  p_stock_esperado numeric, p_observacion text, p_motivo text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_solicitud jsonb; v_resultado jsonb; v_stock numeric; v_delta numeric; v_producto public.tinturas_tamara%ROWTYPE;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  IF p_tipo NOT IN ('entrada','inventario') OR p_tipo IS NULL THEN RAISE EXCEPTION 'Tipo inválido' USING ERRCODE = '22023'; END IF;
  PERFORM public.tinturas_validar_cantidad(p_cantidad, p_tipo = 'inventario');
  v_solicitud := jsonb_build_object('tipo',p_tipo,'tintura_id',p_tintura_id,'cantidad',p_cantidad,
    'stock_esperado',p_stock_esperado,'observacion',nullif(btrim(p_observacion),''),'motivo',p_motivo);
  v_resultado := public.tinturas_reintento(p_operacion_id, v_solicitud);
  IF v_resultado IS NOT NULL THEN RETURN v_resultado; END IF;
  SELECT * INTO v_producto FROM public.tinturas_tamara WHERE id = p_tintura_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tintura inexistente' USING ERRCODE = '22023'; END IF;
  IF p_tipo = 'entrada' AND NOT v_producto.activa THEN RAISE EXCEPTION 'Reactivá la tintura antes de registrar una entrada' USING ERRCODE = '22023'; END IF;
  SELECT coalesce(sum(cantidad),0) INTO v_stock FROM public.movimientos_tinturas_tamara WHERE tintura_id = p_tintura_id;
  IF p_tipo = 'inventario' AND p_stock_esperado IS DISTINCT FROM v_stock THEN
    RAISE EXCEPTION 'El stock cambió. Actualizá y revisá el conteo antes de confirmar' USING ERRCODE = '22023';
  END IF;
  v_delta := CASE WHEN p_tipo = 'entrada' THEN p_cantidad ELSE p_cantidad - v_stock END;
  IF abs(v_delta) > 999999999.999 THEN RAISE EXCEPTION 'Ajuste fuera de rango' USING ERRCODE = '22023'; END IF;
  v_resultado := jsonb_build_object('operacion_id',p_operacion_id,'tintura_id',p_tintura_id,
    'stock_anterior',v_stock,'cantidad',v_delta,'stock_actual',v_stock + v_delta);
  INSERT INTO public.operaciones_tinturas_tamara(id,tipo,tintura_id,fecha_operacion,observacion,motivo,stock_anterior,stock_contado,solicitud,resultado,actor)
    VALUES (p_operacion_id,p_tipo,p_tintura_id,(now() AT TIME ZONE 'America/Montevideo')::date,
      nullif(btrim(p_observacion),''),p_motivo,
      CASE WHEN p_tipo = 'inventario' THEN v_stock END, CASE WHEN p_tipo = 'inventario' THEN p_cantidad END,
      v_solicitud,v_resultado,auth.uid());
  IF v_delta <> 0 THEN
    INSERT INTO public.movimientos_tinturas_tamara(operacion_id,tintura_id,tipo,cantidad)
      VALUES(p_operacion_id,p_tintura_id,CASE WHEN p_tipo = 'entrada' THEN 'entrada' ELSE 'ajuste' END,v_delta);
  END IF;
  RETURN v_resultado;
END $$;

CREATE FUNCTION public.registrar_entrada_tintura_tamara(p_operacion_id uuid, p_tintura_id uuid, p_cantidad numeric, p_observacion text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.tinturas_registrar_stock(p_operacion_id,p_tintura_id,'entrada',p_cantidad,NULL,p_observacion,NULL);
$$;
CREATE FUNCTION public.registrar_inventario_tintura_tamara(p_operacion_id uuid, p_tintura_id uuid, p_stock_contado numeric,
  p_stock_esperado numeric, p_observacion text DEFAULT NULL, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.tinturas_registrar_stock(p_operacion_id,p_tintura_id,'inventario',p_stock_contado,p_stock_esperado,p_observacion,p_motivo);
$$;

CREATE FUNCTION public.completar_atencion_tamara(p_operacion_id uuid, p_turno_id uuid, p_tinturas jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_turno public.turnos_tamara%ROWTYPE; v_lista jsonb; v_solicitud jsonb; v_resultado jsonb;
  v_item record; v_stock numeric; v_consumos jsonb := '[]'::jsonb; v_anterior public.operaciones_tinturas_tamara%ROWTYPE;
  v_updated_id uuid; v_updated_estado text; v_updated_rows integer;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  IF p_tinturas IS NULL OR jsonb_typeof(p_tinturas) <> 'array' THEN RAISE EXCEPTION 'Lista de tinturas inválida' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(p_tinturas) > 100 THEN RAISE EXCEPTION 'Demasiadas tinturas' USING ERRCODE = '22023'; END IF;
  -- jsonb_to_recordset rechaza elementos que no sean objetos y UUID/números inválidos.
  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_tinturas) AS x(tintura_id uuid, cantidad numeric) LOOP
    IF v_item.tintura_id IS NULL THEN RAISE EXCEPTION 'Falta tintura' USING ERRCODE = '22023'; END IF;
    PERFORM public.tinturas_validar_cantidad(v_item.cantidad);
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_tinturas) AS x(tintura_id uuid) GROUP BY tintura_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Una tintura no puede repetirse en la solicitud' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('tintura_id',tintura_id,'cantidad',cantidad) ORDER BY tintura_id),'[]'::jsonb)
    INTO v_lista FROM jsonb_to_recordset(p_tinturas) AS x(tintura_id uuid, cantidad numeric);
  v_solicitud := jsonb_build_object('tipo','finalizacion','turno_id',p_turno_id,'tinturas',v_lista);
  v_resultado := public.tinturas_reintento(p_operacion_id,v_solicitud);
  IF v_resultado IS NOT NULL THEN RETURN v_resultado; END IF;
  SELECT * INTO v_turno FROM public.turnos_tamara WHERE id = p_turno_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La cita no existe' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_anterior FROM public.operaciones_tinturas_tamara WHERE turno_id = p_turno_id AND tipo = 'finalizacion';
  IF FOUND THEN
    IF v_anterior.id IS DISTINCT FROM p_operacion_id THEN
      RAISE EXCEPTION 'La atención ya fue finalizada por otra operación (%); no se vuelve a descontar stock', v_anterior.id
        USING ERRCODE = '22023';
    END IF;
    IF v_anterior.solicitud IS DISTINCT FROM v_solicitud THEN
      RAISE EXCEPTION 'La atención ya fue completada con otros consumos. Volvé a abrirla para consultar' USING ERRCODE = '22023';
    END IF;
    RETURN v_anterior.resultado;
  END IF;
  IF v_turno.estado NOT IN ('pendiente','confirmado') THEN
    RAISE EXCEPTION 'Solo se puede completar una cita pendiente o confirmada; no se generan consumos históricos' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.detalles_turnos_tamara WHERE turno_id = p_turno_id) THEN
    RAISE EXCEPTION 'Agregá al menos un concepto antes de completar' USING ERRCODE = '22023';
  END IF;
  -- Coordina cambios de categoría con la lectura final; no depende del catálogo activo de la UI.
  PERFORM s.id FROM public.servicios_tamara s WHERE EXISTS (
    SELECT 1 FROM public.detalles_turnos_tamara d WHERE d.turno_id = p_turno_id AND d.servicio_id = s.id
  ) ORDER BY s.id FOR SHARE;
  IF jsonb_array_length(v_lista) > 0 AND NOT EXISTS (
    SELECT 1 FROM public.detalles_turnos_tamara d JOIN public.servicios_tamara s ON s.id = d.servicio_id
    WHERE d.turno_id = p_turno_id AND lower(btrim(s.categoria, E' \t\n\r')) IN ('color','diseño')
  ) THEN RAISE EXCEPTION 'Solo Color o Diseño permiten consumos de tinturas' USING ERRCODE = '22023'; END IF;
  FOR v_item IN SELECT * FROM jsonb_to_recordset(v_lista) AS x(tintura_id uuid, cantidad numeric) ORDER BY tintura_id LOOP
    PERFORM id FROM public.tinturas_tamara WHERE id = v_item.tintura_id AND activa FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Tintura inexistente o inactiva' USING ERRCODE = '22023'; END IF;
    SELECT coalesce(sum(cantidad),0) INTO v_stock FROM public.movimientos_tinturas_tamara WHERE tintura_id = v_item.tintura_id;
    v_consumos := v_consumos || jsonb_build_array(jsonb_build_object('tintura_id',v_item.tintura_id,
      'cantidad',v_item.cantidad,'stock_anterior',v_stock,'stock_actual',v_stock - v_item.cantidad));
  END LOOP;
  v_resultado := jsonb_build_object('operacion_id',p_operacion_id,'turno_id',p_turno_id,'estado','completado','consumos',v_consumos);
  INSERT INTO public.operaciones_tinturas_tamara(id,tipo,turno_id,fecha_operacion,solicitud,resultado,actor)
    VALUES(p_operacion_id,'finalizacion',p_turno_id,v_turno.fecha,v_solicitud,v_resultado,auth.uid());
  INSERT INTO public.movimientos_tinturas_tamara(operacion_id,tintura_id,tipo,cantidad)
    SELECT p_operacion_id,tintura_id,'consumo_servicio',-cantidad
    FROM jsonb_to_recordset(v_lista) AS x(tintura_id uuid, cantidad numeric);
  UPDATE public.turnos_tamara SET estado = 'completado', updated_at = now()
    WHERE id = p_turno_id
    RETURNING id, estado INTO v_updated_id, v_updated_estado;
  GET DIAGNOSTICS v_updated_rows = ROW_COUNT;
  IF v_updated_rows <> 1 OR v_updated_id IS DISTINCT FROM p_turno_id OR v_updated_estado IS DISTINCT FROM 'completado' THEN
    RAISE EXCEPTION 'No se pudo completar exactamente la atención solicitada' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_resultado;
END $$;

CREATE FUNCTION public.listar_tinturas_tamara() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_resultado jsonb;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.tono,x.nombre,x.id),'[]'::jsonb) INTO v_resultado FROM (
    SELECT t.*, coalesce(m.stock_actual,0) AS stock_actual FROM public.tinturas_tamara t
    LEFT JOIN (SELECT tintura_id,sum(cantidad) AS stock_actual FROM public.movimientos_tinturas_tamara GROUP BY tintura_id) m ON m.tintura_id = t.id
  ) x;
  RETURN v_resultado;
END $$;

CREATE FUNCTION public.historial_tinturas_tamara(p_tintura_id uuid DEFAULT NULL, p_desde date DEFAULT NULL,
  p_hasta date DEFAULT NULL, p_turno_id uuid DEFAULT NULL, p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_resultado jsonb;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  IF p_limite IS NULL OR p_limite NOT BETWEEN 1 AND 100 OR p_offset IS NULL OR p_offset < 0
    OR (p_desde IS NOT NULL AND NOT isfinite(p_desde)) OR (p_hasta IS NOT NULL AND NOT isfinite(p_hasta))
    OR p_desde > p_hasta THEN RAISE EXCEPTION 'Filtros inválidos' USING ERRCODE = '22023'; END IF;
  -- LEFT JOIN conserva inventarios sin diferencia y finalizaciones sin consumo.
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.operacion_id,x.movimiento_id),'[]'::jsonb) INTO v_resultado FROM (
    SELECT o.id AS operacion_id,m.id AS movimiento_id,o.tipo AS operacion_tipo,m.tipo,
      coalesce(m.cantidad,0) AS cantidad,coalesce(m.tintura_id,o.tintura_id) AS tintura_id,
      t.tono,t.nombre,t.marca,t.linea,t.gramos_por_unidad,o.fecha_operacion,o.created_at,
      o.observacion,o.motivo,o.stock_anterior,o.stock_contado,o.turno_id,c.nombre AS clienta
    FROM public.operaciones_tinturas_tamara o
    LEFT JOIN public.movimientos_tinturas_tamara m ON m.operacion_id = o.id
    LEFT JOIN public.tinturas_tamara t ON t.id = coalesce(m.tintura_id,o.tintura_id)
    LEFT JOIN public.turnos_tamara tt ON tt.id = o.turno_id
    LEFT JOIN public.clientes c ON c.id = tt.cliente_id
    WHERE (p_tintura_id IS NULL OR coalesce(m.tintura_id,o.tintura_id) = p_tintura_id)
      AND (p_desde IS NULL OR o.fecha_operacion >= p_desde) AND (p_hasta IS NULL OR o.fecha_operacion <= p_hasta)
      AND (p_turno_id IS NULL OR o.turno_id = p_turno_id)
    ORDER BY o.created_at DESC,o.id,m.id LIMIT p_limite OFFSET p_offset
  ) x;
  RETURN v_resultado;
END $$;

CREATE FUNCTION public.resumen_tinturas_tamara(p_desde date, p_hasta date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_consumos jsonb; v_total numeric; v_bajos bigint; v_negativos bigint;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  IF p_desde IS NULL OR p_hasta IS NULL OR NOT isfinite(p_desde) OR NOT isfinite(p_hasta) OR p_desde > p_hasta THEN
    RAISE EXCEPTION 'Período inválido' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.unidades DESC,x.tintura_id),'[]'::jsonb),coalesce(sum(x.unidades),0)
    INTO v_consumos,v_total FROM (
      SELECT t.id AS tintura_id,t.tono,t.nombre,t.marca,t.linea,t.gramos_por_unidad,-sum(m.cantidad) AS unidades
      FROM public.movimientos_tinturas_tamara m JOIN public.operaciones_tinturas_tamara o ON o.id = m.operacion_id
      JOIN public.tinturas_tamara t ON t.id = m.tintura_id
      WHERE m.tipo = 'consumo_servicio' AND o.fecha_operacion BETWEEN p_desde AND p_hasta
      GROUP BY t.id
    ) x;
  SELECT count(*) FILTER (WHERE stock < stock_minimo),count(*) FILTER (WHERE stock < 0)
    INTO v_bajos,v_negativos FROM (
      SELECT t.id,t.stock_minimo,coalesce(sum(m.cantidad),0) AS stock FROM public.tinturas_tamara t
      LEFT JOIN public.movimientos_tinturas_tamara m ON m.tintura_id = t.id WHERE t.activa GROUP BY t.id
    ) x;
  RETURN jsonb_build_object('unidades_consumidas',v_total,'consumos',v_consumos,'bajo_minimo',v_bajos,'stock_negativo',v_negativos);
END $$;

CREATE FUNCTION public.consultar_operacion_tinturas_tamara(p_operacion_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  RETURN (SELECT resultado FROM public.operaciones_tinturas_tamara WHERE id = p_operacion_id AND actor = auth.uid());
END $$;

-- Revocar por firma, sin afectar funciones históricas. Helpers no expuestos.
REVOKE ALL ON FUNCTION public.tinturas_exigir_dueno(), public.tinturas_validar_cantidad(numeric,boolean),
  public.tinturas_reintento(uuid,jsonb), public.tinturas_historial_inmutable(), public.tinturas_proteger_estado_turno(),
  public.tinturas_proteger_detalles(), public.tinturas_proteger_borrado_servicio(),
  public.tinturas_registrar_stock(uuid,uuid,text,numeric,numeric,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guardar_tintura_tamara(uuid,text,text,text,text,numeric,numeric,boolean),
  public.registrar_entrada_tintura_tamara(uuid,uuid,numeric,text),
  public.registrar_inventario_tintura_tamara(uuid,uuid,numeric,numeric,text,text),
  public.completar_atencion_tamara(uuid,uuid,jsonb), public.listar_tinturas_tamara(),
  public.historial_tinturas_tamara(uuid,date,date,uuid,integer,integer), public.resumen_tinturas_tamara(date,date),
  public.consultar_operacion_tinturas_tamara(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guardar_tintura_tamara(uuid,text,text,text,text,numeric,numeric,boolean),
  public.registrar_entrada_tintura_tamara(uuid,uuid,numeric,text),
  public.registrar_inventario_tintura_tamara(uuid,uuid,numeric,numeric,text,text),
  public.completar_atencion_tamara(uuid,uuid,jsonb), public.listar_tinturas_tamara(),
  public.historial_tinturas_tamara(uuid,date,date,uuid,integer,integer), public.resumen_tinturas_tamara(date,date),
  public.consultar_operacion_tinturas_tamara(uuid)
  TO authenticated;
COMMIT;
