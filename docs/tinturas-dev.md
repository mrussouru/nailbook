# Tinturas Tamara V1 — revisión y aplicación exclusiva en DEV

Estado: migración preparada, NO aplicada. No se ejecutó SQL contra DEV ni PROD.
Destino autorizado para una aplicación posterior: `cyrqtjzitquazdqwiisg`.
PROD `ctlagdhzukcueseszqso` queda fuera de este trabajo.

## Compatibilidad revisada

El código usa UUID de turnos/servicios, detalle opcionalmente vinculado al catálogo,
los cinco estados informados y las RPC de nota/reagendamiento con sus firmas actuales.
La finalización anterior era un UPDATE directo. El frontend nuevo requiere la RPC:
no publicar el frontend antes de aplicar y verificar el backend.
No hay backfill ni cambios a las migraciones históricas, `es_dueno()`, dashboards,
seguimientos, recordatorios, n8n ni Workflow 2.

Las definiciones de las tablas base, RLS y es_dueno() fueron aportadas por el usuario.
No se verificó el proyecto remoto en esta ejecución. Antes de aplicar, revisar los
triggers reales no versionados y cualquier escritor externo sobre las tablas Tamara.

## Modelo

- `tinturas_tamara`: identidad normalizada por tono, nombre, marca, línea y gramos.
  60 g y 90 g coexisten. NULL de gramos se representa como 0 solo en el índice,
  con CHECK que impide almacenar gramos <= 0. NULL/vacíos de marca/línea equivalen.
- `operaciones_tinturas_tamara`: UUID de solicitud, tipo, referencias, fecha, actor,
  solicitud canónica y resultado original. UNIQUE parcial finalización/turno.
  El actor es auth.uid(), sin FK que permita borrar la auditoría al borrar una cuenta.
- `movimientos_tinturas_tamara`: ledger, UNIQUE operación/producto, cantidades
  numeric(12,3) con signo; no saldo cacheado. Historial sin UPDATE/DELETE.
- Las FK nuevas usan RESTRICT. Una operación de inventario sin diferencia existe
  aunque no haya movimiento. Las finalizaciones sin consumo también tienen operación.
- Fecha estadística del consumo: fecha del turno al completar. Registro real:
  timestamptz del servidor. Entradas/inventarios: fecha de America/Montevideo.
- Se validan cantidades antes de castear para no redondear silenciosamente.

## Contratos RPC públicos

Todas requieren dueño activo y auth.uid(); los helpers quedan sin EXECUTE público.

- `guardar_tintura_tamara(p_id uuid, p_tono text, p_nombre text, p_marca text,
  p_linea text, p_gramos_por_unidad numeric, p_stock_minimo numeric, p_activa boolean)` → uuid.
- `registrar_entrada_tintura_tamara(p_operacion_id uuid, p_tintura_id uuid,
  p_cantidad numeric, p_observacion text = null)` → jsonb.
- `registrar_inventario_tintura_tamara(p_operacion_id uuid, p_tintura_id uuid,
  p_stock_contado numeric, p_stock_esperado numeric, p_observacion text = null,
  p_motivo text = null)` → jsonb.
- `completar_atencion_tamara(p_operacion_id uuid, p_turno_id uuid,
  p_tinturas jsonb = '[]')` → jsonb. Elementos `{tintura_id, cantidad}`.
- `listar_tinturas_tamara()` → array jsonb (incluye activas/inactivas y saldo).
- `historial_tinturas_tamara(p_tintura_id uuid = null, p_desde date = null,
  p_hasta date = null, p_turno_id uuid = null, p_limite integer = 50,
  p_offset integer = 0)` → array jsonb. Incluye conteos sin diferencia.
- `resumen_tinturas_tamara(p_desde date, p_hasta date)` → jsonb.
- `consultar_operacion_tinturas_tamara(p_operacion_id uuid)` → resultado o null;
  solo el mismo actor puede recuperar por UUID.

La lista completa del pequeño catálogo se filtra localmente. Saldos, consumo por
período e historial paginado se calculan en servidor. No se une a detalles para sumar
consumos. Bajo mínimo y negativos del resumen cuentan productos activos; el listado
permite ver negativos también inactivos.

## Concurrencia, integridad y seguridad

Orden: lock advisory por UUID → turno (finalización) → servicios asociados FOR SHARE
→ productos por UUID. Entradas/inventario bloquean el producto antes de sumar.
Las mutaciones exigen READ COMMITTED para obtener una lectura nueva tras esperar.
Solicitudes con mismo UUID se comparan como JSONB canónico, incluido tipo; también
se verifica actor. UUID distinto sobre un turno ya finalizado devuelve el resultado
original si coincide el consumo, o rechaza si difiere. No crea segunda operación.

El trigger BEFORE UPDATE OF estado exige una operación finalización ya insertada.
El frontend no puede fabricarla: tablas con RLS y sin grants directos, helpers privados.
La RPC inserta operación, movimientos y actualiza estado en una misma transacción.
Se rechaza reabrir completadas (incluidas históricas), y un trigger adicional rechaza
INSERT nuevo en completado. No se reescriben ni reinterpretan históricos.

Un trigger en detalles toma el lock del turno y rechaza editar/borrar/agregar conceptos
a atenciones cerradas. También rechaza trasladarlos de turno. Esto evita un concepto
cambiando durante la validación final. El catálogo de servicios usa desactivación en
la UI: un DELETE físico externo de un servicio referenciado por una atención cerrada
puede ahora fallar por su FK SET NULL y esta guarda. Revisar ese escritor si existiera.

Un DELETE externo de servicios que compita con finalización puede producir un deadlock
por orden distinto de locks; PostgreSQL abortaría una transacción completa. La UI
reintenta una operación rechazada; no hay efectos parciales. Ninguna función llama
servicios externos. Un superusuario/mantenimiento con DDL sigue siendo de confianza.

No se crean policies de acceso directo; lecturas y mutaciones pasan por RPC owner-only.
SECURITY DEFINER con search_path pg_catalog, pg_temp y objetos públicos calificados.
Se revocan funciones nuevas de PUBLIC/anon/authenticated/service_role y solo se otorgan
las RPC de usuario a authenticated. No se alteran grants/policies de tablas históricas.

## Recuperación en frontend

SessionStorage guarda UUID, RPC y parámetros antes de enviar (por auth_id y alcance).
Si guardar la solicitud falla, no se envía. Respuesta perdida/incompleta o errores de
conexión conservan el intento al recargar la pestaña. El botón de recuperación reenvía
los mismos parámetros. Rechazos SQL conocidos (validación, autorización, constraints,
serialización/deadlock) liberan el intento porque la transacción fue revertida.
No hay reintento automático ni cambio silencioso de cantidades pendientes.

Cerrar definitivamente una pestaña puede perder sessionStorage. Antes de repetir una
entrada/inventario con una clave nueva, revisar historial. Para finalizaciones existe
además unicidad permanente por turno. No se garantiza deduplicar dos entradas nuevas
que una persona registre deliberadamente con UUID distintos.

Color/Diseño se detecta por FK servicio_id y categoría normalizada, aun si el servicio
luego está inactivo; nunca por concepto libre. Con Color/Diseño se exige selección o
la elección explícita No utilicé tinturas. Otros servicios completan con lista vacía.
La RPC vuelve a validar categoría y productos activos. Stock negativo advierte sin
bloquear, y el resultado confirmado se muestra como solo lectura.

## Pruebas disponibles

- `node --test tests/*.test.js`: utilidades, reintentos, categorías y regresiones.
- `npm run build`; `git diff --check`. El repo no tiene script lint.
- `npm run dev -- --host 127.0.0.1`, luego
  `PLAYWRIGHT_MODULE=/ruta/a/playwright node tests/tinturasTamara.browser.mjs`.
  Chrome puede seleccionarse con CHROME_PATH. No se agregó dependencia al proyecto.
  La fixture reemplaza el módulo Supabase y bloquea requests externos. Prueba UI,
  no transacciones reales, en 320/390/768/1280 px.
- `tests/tinturasTamara.db.sql`: NO ejecutada. Suite transaccional para DEV posterior
  a la migración. Requiere dueño, profesional y clienta de prueba existentes. Crea
  fixtures y un trigger que inyecta un fallo para verificar rollback, todo dentro de
  BEGIN/ROLLBACK. No usar PROD. Revisar antes los triggers externos de DEV.

## Pruebas de concurrencia con dos sesiones DEV (pendientes)

Usar fixtures dedicadas y guardar sus UUID. No invocar funciones de mensajería.
1. Sesión A: BEGIN; RPC entrada con UUID X; dejar sin COMMIT. Sesión B: misma llamada
   X debe esperar. COMMIT A; B devuelve resultado original; existe un movimiento.
2. Igual UUID X con otros parámetros: B espera y luego rechaza, sin otra entrada.
3. Dos UUID distintos para completar el mismo turno y misma lista: B espera y devuelve
   finalización original. Lista diferente: B rechaza. Sigue una sola finalización.
4. A consume mientras B hace inventario con saldo anterior: B espera y rechaza stale.
5. A finaliza con dos productos, B con los mismos en orden inverso: locks de productos
   se adquieren en orden UUID; ambas operaciones conservan saldos correctos.
6. A agrega/elimina concepto con transacción abierta; B finaliza: espera, luego valida
   los conceptos vigentes. Invertir orden: modificar concepto ya completado falla.
7. Desactivar producto/cambiar categoría mientras se finaliza: validar resultado tras
   locks. Una falla no debe dejar operación, movimiento o estado parcial.
8. API autenticada profesional y anon: invocar cada RPC y cada tabla directamente;
   rechazar siempre. Owner también debe fallar al escribir tablas nuevas directamente.
9. Dos pestañas/reload/timeout real: conservar UUID y verificar el ledger, no solo UI.

## Secuencia posterior exacta (no realizada)

1. Revisar diff y archivos explícitos. Mantener excluidas las migraciones 20/11 y 21/11
   y tests/recuperacionTamara.test.py, que pertenecen a otros trabajos.
2. Confirmar en el dashboard/SQL Editor el project ref cyrqtjzitquazdqwiisg (DEV).
   Obtener respaldo/esquema antes del cambio y comparar constraints, triggers,
   escritores externos, políticas y funciones con el contrato aportado.
3. Revisar especialmente las guardas de estado, INSERT completado y detalles cerrados;
   no ejecutar si algún consumidor DEV requiere ese bypass.
4. Aplicar manualmente SOLO supabase/migrations/20261130_01_tinturas_tamara.sql en DEV.
   La migración es transaccional y no es rerunnable: no usar IF NOT EXISTS para ocultar
   diferencias de schema. No ejecutar un lote con migraciones pendientes ajenas.
5. Ejecutar la suite SQL revisada y las pruebas de concurrencia/autorización de arriba.
   Auditar que haya RLS, grants y triggers esperados; cero backfill histórico.
6. Reiniciar frontend local con .env.development, confirmar URL DEV sin exponer claves,
   recargar pestañas antiguas y probar con dueño/profesional reales. Un frontend viejo
   ya no puede finalizar por UPDATE; debe recargarse.
7. Verificar agenda, nota, reagendamiento, cancelación/ausencia, dashboard e históricos;
   consultar seguimiento/recuperación sin disparar envíos. Probar catálogo, consumo,
   negativos e inventario real. Cargar stock inicial por inventario, no con UPDATE.
8. Revisar resultados antes de cualquier siguiente etapa. Este trabajo NO autoriza
   PROD, push ni deploy. Si hay una falla, no eliminar ledger ni volver al frontend
   antiguo sin un plan que mantenga la protección de finalización.
