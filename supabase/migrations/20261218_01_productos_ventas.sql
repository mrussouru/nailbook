-- Preparada para revisión; no aplicar automáticamente a DEV ni PROD.
-- Requiere clientes(id uuid), turnos(id uuid, cliente_id uuid),
-- turnos_tamara(id uuid, cliente_id uuid), auth.uid() y public.es_dueno().
-- Acceso interno: authenticated + dueño; no basta con tener sesión.
BEGIN;

CREATE TABLE public.productos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL CHECK (btrim(nombre) <> ''),
  descripcion text,
  precio_actual numeric NOT NULL CHECK (precio_actual >= 0 AND precio_actual < 'Infinity'::numeric),
  costo_actual numeric NOT NULL CHECK (costo_actual >= 0 AND costo_actual < 'Infinity'::numeric),
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.ventas_productos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  turno_id uuid REFERENCES public.turnos(id) ON DELETE RESTRICT,
  turno_tamara_id uuid REFERENCES public.turnos_tamara(id) ON DELETE RESTRICT,
  cantidad integer NOT NULL CHECK (cantidad > 0),
  precio_unitario numeric NOT NULL CHECK (precio_unitario >= 0 AND precio_unitario < 'Infinity'::numeric),
  costo_unitario numeric NOT NULL CHECK (costo_unitario >= 0 AND costo_unitario < 'Infinity'::numeric),
  fecha_venta timestamptz NOT NULL DEFAULT now() CHECK (isfinite(fecha_venta)),
  created_at timestamptz NOT NULL DEFAULT now(),
  anulada boolean NOT NULL DEFAULT false,
  anulada_at timestamptz,
  motivo_anulacion text,
  CONSTRAINT ventas_productos_anulacion_coherente CHECK (
    (NOT anulada AND anulada_at IS NULL AND motivo_anulacion IS NULL)
    OR (anulada AND anulada_at IS NOT NULL AND isfinite(anulada_at)
      AND motivo_anulacion IS NOT NULL AND motivo_anulacion ~ '[^[:space:]]')
  ),
  CONSTRAINT ventas_productos_un_solo_turno CHECK (num_nonnulls(turno_id, turno_tamara_id) <= 1)
);
CREATE INDEX ventas_productos_cliente_fecha ON public.ventas_productos(cliente_id, fecha_venta);
CREATE INDEX ventas_productos_producto ON public.ventas_productos(producto_id);
CREATE INDEX ventas_productos_turno ON public.ventas_productos(turno_id) WHERE turno_id IS NOT NULL;
CREATE INDEX ventas_productos_turno_tamara ON public.ventas_productos(turno_tamara_id) WHERE turno_tamara_id IS NOT NULL;

-- Una versión inicial y una por cambio efectivo de precio/costo; sin inventario.
CREATE TABLE public.productos_historial_precios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  precio numeric NOT NULL CHECK (precio >= 0 AND precio < 'Infinity'::numeric),
  costo numeric NOT NULL CHECK (costo >= 0 AND costo < 'Infinity'::numeric),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid -- auth.uid(); NULL para la semilla/mantenimiento SQL sin JWT.
);
CREATE INDEX productos_historial_producto_fecha ON public.productos_historial_precios(producto_id, created_at);

CREATE FUNCTION public.productos_sellar_fechas() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := clock_timestamp();
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'No se puede cambiar la identidad del producto';
    END IF;
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE FUNCTION public.productos_registrar_historial() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.productos_historial_precios(producto_id, precio, costo, actor_id)
      VALUES (NEW.id, NEW.precio_actual, NEW.costo_actual, auth.uid());
  ELSIF NEW.precio_actual IS DISTINCT FROM OLD.precio_actual
     OR NEW.costo_actual IS DISTINCT FROM OLD.costo_actual THEN
    INSERT INTO public.productos_historial_precios(producto_id, precio, costo, actor_id)
      VALUES (NEW.id, NEW.precio_actual, NEW.costo_actual, auth.uid());
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.ventas_productos_preparar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_producto public.productos%ROWTYPE; v_cliente uuid;
BEGIN
  IF NEW.anulada IS DISTINCT FROM false OR NEW.anulada_at IS NOT NULL
     OR NEW.motivo_anulacion IS NOT NULL THEN
    RAISE EXCEPTION 'La venta debe crearse vigente; usá anular_venta_producto para anularla'
      USING ERRCODE = '22023';
  END IF;
  -- SHARE coordina con UPDATE de precios/activo y DELETE del producto hasta COMMIT.
  -- Se reemplaza cualquier precio/costo suministrado por el cliente de la API.
  SELECT * INTO v_producto FROM public.productos WHERE id = NEW.producto_id FOR SHARE;
  IF NOT FOUND OR NOT v_producto.activo THEN
    RAISE EXCEPTION 'Producto inexistente o inactivo' USING ERRCODE = '22023';
  END IF;
  NEW.precio_unitario := v_producto.precio_actual;
  NEW.costo_unitario := v_producto.costo_actual;
  NEW.created_at := clock_timestamp();

  -- Comprueba la clienta al vender, incluso si la tabla de turnos tiene RLS.
  -- No modifica turnos existentes; la asociación queda como referencia histórica.
  IF NEW.turno_id IS NOT NULL THEN
    SELECT cliente_id INTO v_cliente FROM public.turnos WHERE id = NEW.turno_id FOR SHARE;
    IF NOT FOUND OR v_cliente IS DISTINCT FROM NEW.cliente_id THEN
      RAISE EXCEPTION 'El turno general no pertenece a la clienta' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.turno_tamara_id IS NOT NULL THEN
    SELECT cliente_id INTO v_cliente FROM public.turnos_tamara WHERE id = NEW.turno_tamara_id FOR SHARE;
    IF NOT FOUND OR v_cliente IS DISTINCT FROM NEW.cliente_id THEN
      RAISE EXCEPTION 'El turno de Tamara no pertenece a la clienta' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.productos_historial_inmutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Las ventas y el historial de precios/costos son inmutables' USING ERRCODE = '55000';
END $$;

-- Guarda independiente de la RPC: solo admite la transición de anulación,
-- conserva TODOS los demás campos y rechaza DELETE incluso con privilegios SQL.
CREATE FUNCTION public.ventas_productos_proteger_historial() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'No se pueden borrar ventas; usá anular_venta_producto' USING ERRCODE = '55000';
  END IF;
  IF auth.uid() IS NULL OR public.es_dueno() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF OLD.anulada OR NEW.anulada IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Solo se permite anular una venta vigente; no se puede reactivar ni editar una anulada'
      USING ERRCODE = '55000';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['anulada', 'anulada_at', 'motivo_anulacion'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['anulada', 'anulada_at', 'motivo_anulacion']) THEN
    RAISE EXCEPTION 'Los datos históricos de la venta son inmutables' USING ERRCODE = '55000';
  END IF;
  IF NEW.motivo_anulacion IS NULL OR NEW.motivo_anulacion !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'El motivo de anulación es obligatorio' USING ERRCODE = '22023';
  END IF;
  NEW.motivo_anulacion := btrim(NEW.motivo_anulacion);
  NEW.anulada_at := clock_timestamp();
  RETURN NEW;
END $$;

-- Única escritura de anulación expuesta a la aplicación. Sin permisos ni policy
-- de UPDATE directo; SECURITY DEFINER permite esta operación acotada al dueño.
CREATE FUNCTION public.anular_venta_producto(p_venta_id uuid, p_motivo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR public.es_dueno() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF p_venta_id IS NULL OR p_motivo IS NULL OR p_motivo !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'La venta y el motivo de anulación son obligatorios' USING ERRCODE = '22023';
  END IF;
  -- UPDATE bloquea la fila y reevalúa el filtro ante anulaciones concurrentes.
  -- El trigger fija la fecha; la RPC no acepta importes ni otros datos históricos.
  UPDATE public.ventas_productos
    SET anulada = true, motivo_anulacion = p_motivo
    WHERE id = p_venta_id AND NOT anulada
    RETURNING id INTO v_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venta inexistente o ya anulada' USING ERRCODE = '22023';
  END IF;
  RETURN v_id;
END $$;

CREATE TRIGGER productos_fechas BEFORE INSERT OR UPDATE ON public.productos
  FOR EACH ROW EXECUTE FUNCTION public.productos_sellar_fechas();
CREATE TRIGGER productos_historial AFTER INSERT OR UPDATE ON public.productos
  FOR EACH ROW EXECUTE FUNCTION public.productos_registrar_historial();
CREATE TRIGGER ventas_productos_snapshot BEFORE INSERT ON public.ventas_productos
  FOR EACH ROW EXECUTE FUNCTION public.ventas_productos_preparar();
CREATE TRIGGER ventas_productos_inmutables BEFORE UPDATE OR DELETE ON public.ventas_productos
  FOR EACH ROW EXECUTE FUNCTION public.ventas_productos_proteger_historial();
CREATE TRIGGER productos_precios_inmutables BEFORE UPDATE OR DELETE ON public.productos_historial_precios
  FOR EACH ROW EXECUTE FUNCTION public.productos_historial_inmutable();

ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ventas_productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos_historial_precios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.productos, public.ventas_productos, public.productos_historial_precios
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.productos TO authenticated;
GRANT SELECT, INSERT ON public.ventas_productos TO authenticated;
GRANT SELECT ON public.productos_historial_precios TO authenticated;

CREATE POLICY productos_dueno_select ON public.productos FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND public.es_dueno() IS TRUE);
CREATE POLICY productos_dueno_insert ON public.productos FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND public.es_dueno() IS TRUE);
CREATE POLICY productos_dueno_update ON public.productos FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.es_dueno() IS TRUE)
  WITH CHECK (auth.uid() IS NOT NULL AND public.es_dueno() IS TRUE);
CREATE POLICY ventas_productos_dueno_select ON public.ventas_productos FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND public.es_dueno() IS TRUE);
CREATE POLICY ventas_productos_dueno_insert ON public.ventas_productos FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND public.es_dueno() IS TRUE);
CREATE POLICY productos_historial_dueno_select ON public.productos_historial_precios FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND public.es_dueno() IS TRUE);

-- Helpers de trigger privados: ninguna RPC invocable por anon.
REVOKE ALL ON FUNCTION public.productos_sellar_fechas(), public.productos_registrar_historial(),
  public.ventas_productos_preparar(), public.productos_historial_inmutable(),
  public.ventas_productos_proteger_historial()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.anular_venta_producto(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.anular_venta_producto(uuid, text) TO authenticated;

-- UUID estable: repetir la semilla no duplica ni restablece precios ya editados.
INSERT INTO public.productos(id, nombre, precio_actual, costo_actual)
VALUES ('b40ae105-932b-4e18-8b84-55bdcaab0500', 'Kit Shampoo + Acondicionador 500 ml', 750, 404.50)
ON CONFLICT (id) DO NOTHING;

-- Decisiones V1: solo dueño; productos se desactivan, no se borran;
-- ventas sin UPDATE/DELETE directo; anulación irreversible por RPC exclusiva del dueño.
-- Las devoluciones requieren una etapa posterior.
-- fecha_venta puede ser retroactiva, pero el snapshot SIEMPRE es el vigente al INSERT.
-- Verificar en DEV el esquema base no versionado y es_dueno() antes de aplicar.
COMMIT;
