-- Normaliza tonos con coma decimal sin cambiar el tipo TEXT ni los datos existentes.
BEGIN;

CREATE OR REPLACE FUNCTION public.normalizar_tono_tintura(p_tono text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog, pg_temp AS $$
  SELECT replace(btrim(p_tono), ',', '.')
$$;

CREATE OR REPLACE FUNCTION public.guardar_tintura_tamara(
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
  IF p_gramos_por_unidad IS NOT NULL THEN
    PERFORM public.tinturas_validar_cantidad(p_gramos_por_unidad);
  END IF;
  v_tono := public.normalizar_tono_tintura(p_tono);
  IF p_id IS NULL OR nullif(v_tono, '') IS NULL OR nullif(btrim(p_nombre), '') IS NULL OR p_activa IS NULL THEN
    RAISE EXCEPTION 'Completá tono y nombre' USING ERRCODE = '22023';
  END IF;
  v_nombre := btrim(p_nombre);
  v_marca := nullif(btrim(p_marca), '');
  v_linea := nullif(btrim(p_linea), '');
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
          stock_minimo = p_stock_minimo,
          activa = p_activa,
          updated_at = now()
      WHERE id = p_id;
    RETURN p_id;
  END IF;
  INSERT INTO public.tinturas_tamara(id, tono, nombre, marca, linea, gramos_por_unidad, stock_minimo, activa)
    VALUES (p_id, v_tono, v_nombre, v_marca, v_linea, p_gramos_por_unidad, p_stock_minimo, p_activa);
  RETURN p_id;
END $$;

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
  IF jsonb_array_length(p_filas) > 500 THEN
    RAISE EXCEPTION 'La carga no puede superar 500 filas' USING ERRCODE = '22023';
  END IF;
  v_solicitud := jsonb_build_object('tipo','carga_masiva','filas',p_filas);
  v_reintento := public.tinturas_reintento(p_operacion_id,v_solicitud);
  IF v_reintento IS NOT NULL THEN RETURN v_reintento; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_filas) AS x(tono text,nombre text,marca text,linea text,gramos_por_unidad numeric,cantidad numeric,stock_minimo numeric)
    GROUP BY lower(public.normalizar_tono_tintura(tono)), lower(btrim(nombre)),
      coalesce(lower(btrim(marca)),''), coalesce(lower(btrim(linea)),''), coalesce(gramos_por_unidad,0)
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'La carga contiene filas duplicadas por identidad de tintura' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_filas) AS x(tono text,nombre text,marca text,linea text,gramos_por_unidad numeric,cantidad numeric,stock_minimo numeric) LOOP
    v_filas := v_filas + 1;
    v_tono := public.normalizar_tono_tintura(v_item.tono);
    v_nombre := btrim(v_item.nombre); v_marca := nullif(btrim(v_item.marca),''); v_linea := nullif(btrim(v_item.linea),'');
    IF nullif(v_tono,'') IS NULL OR nullif(v_nombre,'') IS NULL THEN
      RAISE EXCEPTION 'Fila %: tono y nombre son obligatorios', v_filas USING ERRCODE = '22023';
    END IF;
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
      v_id := v_producto.id;
      v_stock := coalesce((SELECT sum(m.cantidad) FROM public.movimientos_tinturas_tamara m WHERE m.tintura_id = v_id),0);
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

REVOKE ALL ON FUNCTION public.normalizar_tono_tintura(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guardar_tintura_tamara(uuid,text,text,text,text,numeric,numeric,boolean),
  public.registrar_carga_masiva_tinturas_tamara(uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guardar_tintura_tamara(uuid,text,text,text,text,numeric,numeric,boolean),
  public.registrar_carga_masiva_tinturas_tamara(uuid,jsonb) TO authenticated;

COMMIT;
