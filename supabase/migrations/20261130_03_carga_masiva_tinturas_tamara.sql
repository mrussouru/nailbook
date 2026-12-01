-- Carga masiva transaccional e idempotente sobre 20261130_01 y 20261130_02.
BEGIN;

-- Nombres generados por 20261130_01:
--   operaciones_tinturas_tamara_tipo_check  (CHECK de tipo)
--   operaciones_tinturas_tamara_check       (relación tipo/turno/tintura)
--   operaciones_tinturas_tamara_check1      (stock de inventario)
-- Se reemplazan únicamente estos tres constraints conocidos.
ALTER TABLE public.operaciones_tinturas_tamara
  DROP CONSTRAINT operaciones_tinturas_tamara_tipo_check,
  DROP CONSTRAINT operaciones_tinturas_tamara_check,
  DROP CONSTRAINT operaciones_tinturas_tamara_check1;

ALTER TABLE public.operaciones_tinturas_tamara
  ADD CONSTRAINT operaciones_tinturas_tipo_check
  CHECK (tipo IN ('entrada','inventario','finalizacion','carga_masiva'));
ALTER TABLE public.operaciones_tinturas_tamara
  ADD CONSTRAINT operaciones_tinturas_relacion_check
  CHECK ((tipo = 'finalizacion' AND turno_id IS NOT NULL AND tintura_id IS NULL)
    OR (tipo IN ('entrada','inventario') AND turno_id IS NULL AND tintura_id IS NOT NULL)
    OR (tipo = 'carga_masiva' AND turno_id IS NULL AND tintura_id IS NULL));
ALTER TABLE public.operaciones_tinturas_tamara
  ADD CONSTRAINT operaciones_tinturas_stock_check
  CHECK ((tipo = 'inventario' AND stock_anterior IS NOT NULL
      AND stock_anterior > '-Infinity'::numeric AND stock_anterior < 'Infinity'::numeric
      AND stock_contado IS NOT NULL AND stock_contado >= 0 AND stock_contado < 'Infinity'::numeric)
    OR (tipo <> 'inventario' AND stock_anterior IS NULL AND stock_contado IS NULL AND motivo IS NULL));

CREATE OR REPLACE FUNCTION public.registrar_carga_masiva_tinturas_tamara(
  p_operacion_id uuid, p_filas jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_solicitud jsonb; v_resultado jsonb := '[]'::jsonb; v_reintento jsonb;
  v_item record; v_producto public.tinturas_tamara%ROWTYPE; v_id uuid;
  v_tono text; v_nombre text; v_marca text; v_linea text;
  v_stock numeric; v_nuevas integer := 0; v_existentes integer := 0; v_total numeric := 0; v_filas integer := 0;
BEGIN
  PERFORM public.tinturas_exigir_dueno();
  IF p_operacion_id IS NULL OR p_filas IS NULL OR jsonb_typeof(p_filas) <> 'array' OR jsonb_array_length(p_filas) = 0 THEN
    RAISE EXCEPTION 'La carga debe contener al menos una fila' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_filas) > 500 THEN RAISE EXCEPTION 'La carga no puede superar 500 filas' USING ERRCODE = '22023'; END IF;
  v_solicitud := jsonb_build_object('tipo','carga_masiva','filas',p_filas);
  v_reintento := public.tinturas_reintento(p_operacion_id, v_solicitud);
  IF v_reintento IS NOT NULL THEN RETURN v_reintento; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_filas) AS x(tono text,nombre text,marca text,linea text,gramos_por_unidad numeric,cantidad numeric,stock_minimo numeric)
    GROUP BY lower(btrim(tono)), lower(btrim(nombre)), coalesce(lower(btrim(marca)),''), coalesce(lower(btrim(linea)),''), coalesce(gramos_por_unidad,0)
    HAVING count(*) > 1
  ) THEN RAISE EXCEPTION 'La carga contiene filas duplicadas por identidad de tintura' USING ERRCODE = '22023'; END IF;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_filas) AS x(tono text,nombre text,marca text,linea text,gramos_por_unidad numeric,cantidad numeric,stock_minimo numeric) LOOP
    v_filas := v_filas + 1;
    v_tono := btrim(v_item.tono); v_nombre := btrim(v_item.nombre);
    v_marca := nullif(btrim(v_item.marca),''); v_linea := nullif(btrim(v_item.linea),'');
    IF nullif(v_tono,'') IS NULL OR nullif(v_nombre,'') IS NULL THEN RAISE EXCEPTION 'Fila %: tono y nombre son obligatorios', v_filas USING ERRCODE = '22023'; END IF;
    PERFORM public.tinturas_validar_cantidad(v_item.cantidad);
    PERFORM public.tinturas_validar_cantidad(v_item.stock_minimo, true);
    IF v_item.gramos_por_unidad IS NOT NULL THEN PERFORM public.tinturas_validar_cantidad(v_item.gramos_por_unidad); END IF;
    SELECT * INTO v_producto FROM public.tinturas_tamara t
      WHERE lower(btrim(t.tono)) = lower(v_tono)
        AND lower(btrim(t.nombre)) = lower(v_nombre)
        AND coalesce(lower(btrim(t.marca)),'') = coalesce(lower(v_marca),'')
        AND coalesce(lower(btrim(t.linea)),'') = coalesce(lower(v_linea),'')
        AND coalesce(t.gramos_por_unidad,0) = coalesce(v_item.gramos_por_unidad,0)
      FOR UPDATE;
    IF FOUND THEN
      IF NOT v_producto.activa THEN RAISE EXCEPTION 'Fila %: la tintura existente está inactiva', v_filas USING ERRCODE = '22023'; END IF;
      v_id := v_producto.id; v_stock := coalesce((SELECT sum(m.cantidad) FROM public.movimientos_tinturas_tamara m WHERE m.tintura_id = v_id),0);
      v_existentes := v_existentes + 1;
    ELSE
      v_id := gen_random_uuid();
      INSERT INTO public.tinturas_tamara(id,tono,nombre,marca,linea,gramos_por_unidad,stock_minimo,activa)
        VALUES(v_id,v_tono,v_nombre,v_marca,v_linea,v_item.gramos_por_unidad,v_item.stock_minimo,true);
      v_stock := 0; v_nuevas := v_nuevas + 1;
    END IF;
    v_total := v_total + v_item.cantidad;
    v_resultado := v_resultado || jsonb_build_array(jsonb_build_object('tintura_id',v_id,'cantidad',v_item.cantidad,'stock_anterior',v_stock,'stock_actual',v_stock + v_item.cantidad));
  END LOOP;

  v_resultado := jsonb_build_object('operacion_id',p_operacion_id,'filas',v_filas,'nuevas',v_nuevas,'existentes',v_existentes,'unidades',v_total,'items',v_resultado);
  INSERT INTO public.operaciones_tinturas_tamara(id,tipo,fecha_operacion,solicitud,resultado,actor)
    VALUES(p_operacion_id,'carga_masiva',(now() AT TIME ZONE 'America/Montevideo')::date,v_solicitud,v_resultado,auth.uid());
  FOR v_item IN SELECT * FROM jsonb_to_recordset(v_resultado->'items') AS x(tintura_id uuid,cantidad numeric) LOOP
    INSERT INTO public.movimientos_tinturas_tamara(operacion_id,tintura_id,tipo,cantidad)
      VALUES(p_operacion_id,v_item.tintura_id,'entrada',v_item.cantidad);
  END LOOP;
  RETURN v_resultado;
END $$;

REVOKE ALL ON FUNCTION public.registrar_carga_masiva_tinturas_tamara(uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.registrar_carga_masiva_tinturas_tamara(uuid,jsonb) TO authenticated;

COMMIT;
