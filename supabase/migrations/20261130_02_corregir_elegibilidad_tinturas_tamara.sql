-- Corrección incremental sobre 20261130_01.
-- No modifica datos ni categorías existentes: la compatibilidad se determina por
-- servicios_tamara.nombre asociado mediante detalles_turnos_tamara.servicio_id.
BEGIN;

CREATE OR REPLACE FUNCTION public.completar_atencion_tamara(p_operacion_id uuid, p_turno_id uuid, p_tinturas jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_turno public.turnos_tamara%ROWTYPE; v_lista jsonb; v_solicitud jsonb; v_resultado jsonb;
  v_item record; v_stock numeric; v_consumos jsonb := '[]'::jsonb; v_anterior public.operaciones_tinturas_tamara%ROWTYPE;
  v_updated_id uuid; v_updated_estado text; v_updated_rows integer;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  IF p_tinturas IS NULL OR jsonb_typeof(p_tinturas) <> 'array' THEN RAISE EXCEPTION 'Lista de tinturas inválida' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(p_tinturas) > 100 THEN RAISE EXCEPTION 'Demasiadas tinturas' USING ERRCODE = '22023'; END IF;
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
  -- Bloquea los servicios reales asociados y evita depender del rubro general categoria.
  PERFORM s.id FROM public.servicios_tamara s WHERE EXISTS (
    SELECT 1 FROM public.detalles_turnos_tamara d WHERE d.turno_id = p_turno_id AND d.servicio_id = s.id
  ) ORDER BY s.id FOR SHARE;
  IF jsonb_array_length(v_lista) > 0 AND NOT EXISTS (
    SELECT 1
    FROM public.detalles_turnos_tamara d
    JOIN public.servicios_tamara s ON s.id = d.servicio_id
    WHERE d.turno_id = p_turno_id
      AND d.servicio_id IS NOT NULL
      AND lower(btrim(s.nombre)) IN ('color','diseño')
  ) THEN
    RAISE EXCEPTION 'Solo los servicios Color o Diseño permiten consumos de tinturas' USING ERRCODE = '22023';
  END IF;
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

REVOKE ALL ON FUNCTION public.completar_atencion_tamara(uuid,uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.completar_atencion_tamara(uuid,uuid,jsonb) TO authenticated;

COMMIT;
