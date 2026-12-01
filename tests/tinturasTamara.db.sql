-- NO EJECUTADO. Suite manual para DEV, DESPUÉS de aplicar la migración aprobada.
-- Ejecutar con rol de mantenimiento (SQL Editor), nunca contra PROD.
-- Requiere un usuario dueño activo, una profesional activa y una clienta existentes.
-- Todas las fixtures, triggers de prueba y operaciones se revierten al final.
BEGIN;
CREATE TEMP TABLE nb_tinturas_fixture AS SELECT
  (SELECT auth_id FROM public.usuarios WHERE rol='dueno' AND activo LIMIT 1) AS owner_id,
  (SELECT auth_id FROM public.usuarios WHERE rol='profesional' AND activo LIMIT 1) AS profesional_id,
  (SELECT id FROM public.clientes LIMIT 1) AS cliente_id,
  gen_random_uuid() AS servicio_color, gen_random_uuid() AS servicio_diseno, gen_random_uuid() AS servicio_corte,
  gen_random_uuid() AS turno_color, gen_random_uuid() AS turno_diseno, gen_random_uuid() AS turno_corte,
  gen_random_uuid() AS turno_manual, gen_random_uuid() AS turno_fallo,
  gen_random_uuid() AS producto60, gen_random_uuid() AS producto90,
  gen_random_uuid() AS entrada_id, gen_random_uuid() AS final_id, gen_random_uuid() AS fallo_id;
CREATE FUNCTION pg_temp.nb_assert(p_condicion boolean, p_mensaje text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_condicion IS DISTINCT FROM true THEN RAISE EXCEPTION 'TEST: %',p_mensaje; END IF; END $$;
CREATE FUNCTION pg_temp.nb_error(p_sql text,p_estado text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_fallo boolean := false;
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    v_fallo := true;
    IF SQLSTATE <> p_estado THEN RAISE EXCEPTION 'SQLSTATE inesperado %, esperado %: %',SQLSTATE,p_estado,SQLERRM; END IF;
  END;
  IF NOT v_fallo THEN RAISE EXCEPTION 'Se esperaba rechazo: %',p_sql; END IF;
END $$;

DO $$
DECLARE f record; v_r jsonb; v_cantidad numeric; v_otro uuid := gen_random_uuid(); v_sin uuid := gen_random_uuid();
BEGIN
  SELECT * INTO f FROM nb_tinturas_fixture;
  PERFORM pg_temp.nb_assert(f.owner_id IS NOT NULL AND f.profesional_id IS NOT NULL AND f.cliente_id IS NOT NULL,'faltan fixtures reales de usuario/clienta');
  PERFORM set_config('request.jwt.claim.sub',f.owner_id::text,true);
  INSERT INTO public.servicios_tamara(id,nombre,categoria) VALUES
    (f.servicio_color,'Color','Peluqueria'),
    (f.servicio_diseno,' Diseño ','Peluqueria'),
    (f.servicio_corte,'Corte','Peluqueria');
  INSERT INTO public.turnos_tamara(id,cliente_id,fecha,hora) SELECT id,f.cliente_id,CURRENT_DATE,'10:00'::time
    FROM unnest(ARRAY[f.turno_color,f.turno_diseno,f.turno_corte,f.turno_manual,f.turno_fallo]) id;
  INSERT INTO public.detalles_turnos_tamara(id,turno_id,servicio_id,concepto,importe) VALUES
    (gen_random_uuid(),f.turno_color,f.servicio_color,'Color',100),
    (gen_random_uuid(),f.turno_color,f.servicio_corte,'Corte',50),
    (gen_random_uuid(),f.turno_diseno,f.servicio_diseno,'Diseño',100),
    (gen_random_uuid(),f.turno_corte,f.servicio_corte,'Corte',100),
    (gen_random_uuid(),f.turno_manual,NULL,'Color Diseño',100),
    (gen_random_uuid(),f.turno_fallo,f.servicio_color,'Color',100);
  PERFORM public.guardar_tintura_tamara(f.producto60,'7.1','TEST '||f.producto60,'Marca','Línea',60,2,true);
  PERFORM public.guardar_tintura_tamara(f.producto90,'7.1','TEST '||f.producto60,'Marca','Línea',90,2,true);
  PERFORM pg_temp.nb_error(format('SELECT public.guardar_tintura_tamara(%L,%L,%L,%L,%L,60,2,true)',gen_random_uuid(),' 7.1 ',' test '||f.producto60||' ',' MARCA ',' línea '),'23505');
  PERFORM public.guardar_tintura_tamara(v_sin,'7.1','TEST '||f.producto60,NULL,NULL,NULL,0,true);
  PERFORM pg_temp.nb_error(format('SELECT public.guardar_tintura_tamara(%L,%L,%L,NULL,NULL,NULL,0,true)',gen_random_uuid(),'7.1','TEST '||f.producto60),'23505');
  PERFORM pg_temp.nb_error(format('SELECT public.registrar_entrada_tintura_tamara(%L,%L,0.0001)',gen_random_uuid(),f.producto60),'22023');
  v_r := public.registrar_entrada_tintura_tamara(f.entrada_id,f.producto60,5);
  PERFORM pg_temp.nb_assert((v_r->>'stock_actual')::numeric=5,'entrada +5');
  PERFORM pg_temp.nb_assert(public.registrar_entrada_tintura_tamara(f.entrada_id,f.producto60,5)=v_r,'reintento mismo resultado');
  PERFORM pg_temp.nb_assert((SELECT count(*)=1 FROM public.movimientos_tinturas_tamara WHERE operacion_id=f.entrada_id),'entrada no duplicada');
  PERFORM pg_temp.nb_error(format('SELECT public.registrar_entrada_tintura_tamara(%L,%L,6)',f.entrada_id,f.producto60),'22023');
  PERFORM public.registrar_inventario_tintura_tamara(gen_random_uuid(),f.producto60,4,5);
  v_r := public.registrar_inventario_tintura_tamara(v_otro,f.producto60,3.5,4);
  PERFORM pg_temp.nb_assert((v_r->>'cantidad')::numeric=-0.5,'inventario 4 -> 3.5');
  PERFORM public.registrar_inventario_tintura_tamara(v_sin,f.producto60,3.5,3.5);
  PERFORM pg_temp.nb_assert(NOT EXISTS(SELECT 1 FROM public.movimientos_tinturas_tamara WHERE operacion_id=v_sin),'inventario sin delta no crea movimiento');
  PERFORM pg_temp.nb_assert(EXISTS(SELECT 1 FROM public.operaciones_tinturas_tamara WHERE id=v_sin),'inventario sin delta auditable');
  PERFORM pg_temp.nb_error(format('SELECT public.registrar_inventario_tintura_tamara(%L,%L,2,4)',gen_random_uuid(),f.producto60),'22023');
  PERFORM pg_temp.nb_error(format('UPDATE public.turnos_tamara SET estado=''completado'' WHERE id=%L',f.turno_color),'P0001');
  v_r := public.completar_atencion_tamara(f.final_id,f.turno_color,jsonb_build_array(
    jsonb_build_object('tintura_id',f.producto60,'cantidad',0.5),jsonb_build_object('tintura_id',f.producto90,'cantidad',0.25)));
  PERFORM pg_temp.nb_assert((SELECT sum(cantidad)=3 FROM public.movimientos_tinturas_tamara WHERE tintura_id=f.producto60),'consumo 0.5');
  PERFORM pg_temp.nb_assert((SELECT sum(cantidad)=-0.25 FROM public.movimientos_tinturas_tamara WHERE tintura_id=f.producto90),'saldo negativo permitido');
  PERFORM public.completar_atencion_tamara(f.final_id,f.turno_color,jsonb_build_array(
    jsonb_build_object('tintura_id',f.producto90,'cantidad',0.25),jsonb_build_object('tintura_id',f.producto60,'cantidad',0.5)));
  PERFORM public.completar_atencion_tamara(gen_random_uuid(),f.turno_color,jsonb_build_array(
    jsonb_build_object('tintura_id',f.producto60,'cantidad',0.5),jsonb_build_object('tintura_id',f.producto90,'cantidad',0.25)));
  PERFORM pg_temp.nb_assert((SELECT count(*)=2 FROM public.movimientos_tinturas_tamara WHERE operacion_id=f.final_id),'reintentos no descuentan de nuevo');
  PERFORM pg_temp.nb_error(format('SELECT public.completar_atencion_tamara(%L,%L,''[]'')',gen_random_uuid(),f.turno_color),'22023');
  FOREACH v_r IN ARRAY ARRAY['"pendiente"'::jsonb,'"confirmado"'::jsonb,'"cancelado"'::jsonb,'"ausente"'::jsonb] LOOP
    PERFORM pg_temp.nb_error(format('UPDATE public.turnos_tamara SET estado=%L WHERE id=%L',v_r#>>'{}',f.turno_color),'P0001');
  END LOOP;
  PERFORM pg_temp.nb_error(format('DELETE FROM public.detalles_turnos_tamara WHERE turno_id=%L',f.turno_color),'P0001');
  PERFORM pg_temp.nb_error(format('UPDATE public.movimientos_tinturas_tamara SET cantidad=1 WHERE operacion_id=%L',f.entrada_id),'P0001');
  PERFORM pg_temp.nb_error(format('DELETE FROM public.operaciones_tinturas_tamara WHERE id=%L',f.entrada_id),'P0001');
  PERFORM pg_temp.nb_error(format('SELECT public.completar_atencion_tamara(%L,%L,%L::jsonb)',gen_random_uuid(),f.turno_corte,jsonb_build_array(jsonb_build_object('tintura_id',f.producto60,'cantidad',0.5))),'22023');
  PERFORM pg_temp.nb_error(format('SELECT public.completar_atencion_tamara(%L,%L,%L::jsonb)',gen_random_uuid(),f.turno_manual,jsonb_build_array(jsonb_build_object('tintura_id',f.producto60,'cantidad',0.5))),'22023');
  UPDATE public.turnos_tamara SET estado='confirmado' WHERE id=f.turno_diseno;
  PERFORM public.actualizar_nota_turno_tamara(f.turno_diseno,'Nota de prueba');
  PERFORM public.reagendar_turno_tamara(f.turno_diseno,CURRENT_DATE+365,'23:59'::time);
  PERFORM public.completar_atencion_tamara(gen_random_uuid(),f.turno_diseno,'[]');
  PERFORM public.completar_atencion_tamara(gen_random_uuid(),f.turno_corte,'[]');
  UPDATE public.turnos_tamara SET estado='ausente' WHERE id=f.turno_manual;
  UPDATE public.turnos_tamara SET estado='cancelado' WHERE id=f.turno_fallo;
  -- Solo pendientes/canceladas de fixtures; no reabrir completadas.
  UPDATE public.turnos_tamara SET estado='pendiente' WHERE id=f.turno_fallo;
  SELECT coalesce(sum((x->>'unidades')::numeric),0) INTO v_cantidad
    FROM jsonb_array_elements(public.resumen_tinturas_tamara(CURRENT_DATE,CURRENT_DATE)->'consumos') x
    WHERE (x->>'tintura_id')::uuid IN (f.producto60,f.producto90);
  PERFORM pg_temp.nb_assert(v_cantidad=0.75,'dos conceptos no multiplican consumos');
END $$;

-- Fallo inyectado DESPUÉS de insertar operación y movimientos: comprobar rollback.
CREATE FUNCTION pg_temp.nb_fallar_finalizacion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id=(SELECT turno_fallo FROM nb_tinturas_fixture) AND NEW.estado='completado' THEN
    RAISE EXCEPTION 'Fallo inyectado por la prueba';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER z_nb_fallo BEFORE UPDATE OF estado ON public.turnos_tamara
FOR EACH ROW EXECUTE FUNCTION pg_temp.nb_fallar_finalizacion();
DO $$
DECLARE f record;
BEGIN
  SELECT * INTO f FROM nb_tinturas_fixture;
  PERFORM pg_temp.nb_error(format('SELECT public.completar_atencion_tamara(%L,%L,%L::jsonb)',f.fallo_id,f.turno_fallo,jsonb_build_array(jsonb_build_object('tintura_id',f.producto60,'cantidad',0.5))),'P0001');
  PERFORM pg_temp.nb_assert(NOT EXISTS(SELECT 1 FROM public.operaciones_tinturas_tamara WHERE id=f.fallo_id),'rollback operación');
  PERFORM pg_temp.nb_assert(NOT EXISTS(SELECT 1 FROM public.movimientos_tinturas_tamara WHERE operacion_id=f.fallo_id),'rollback movimiento');
  PERFORM pg_temp.nb_assert((SELECT estado='pendiente' FROM public.turnos_tamara WHERE id=f.turno_fallo),'rollback estado');
  PERFORM set_config('request.jwt.claim.sub',f.profesional_id::text,true);
  PERFORM pg_temp.nb_error('SELECT public.listar_tinturas_tamara()','42501');
  PERFORM pg_temp.nb_error(format('SELECT public.registrar_entrada_tintura_tamara(%L,%L,1)',gen_random_uuid(),f.producto60),'42501');
END $$;
-- Privilegios reales, además de las comprobaciones internas.
SELECT set_config('request.jwt.claim.sub',owner_id::text,true) FROM nb_tinturas_fixture;
SET LOCAL ROLE authenticated;
SELECT public.listar_tinturas_tamara();
DO $$ BEGIN
  BEGIN
    INSERT INTO public.tinturas_tamara(tono,nombre) VALUES('NO','NO');
    RAISE EXCEPTION 'TEST: authenticated pudo escribir catálogo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    SELECT 1 FROM public.movimientos_tinturas_tamara LIMIT 1;
    RAISE EXCEPTION 'TEST: authenticated pudo leer ledger directamente';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM public.listar_tinturas_tamara();
    RAISE EXCEPTION 'TEST: anon ejecutó RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
