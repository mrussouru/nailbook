import VentaProductoTurnoTamara from "./VentaProductoTurnoTamara";
import { prepararVentaTurno, registrarVentaTurno, guardarVentaPendiente, leerVentaPendiente } from "../utils/ventaTurnoTamara";
import TinturasUtilizadasTamara from "./TinturasUtilizadasTamara";
import { useUsuario } from "../context/UsuarioContext";
import { admiteTinturas, prepararConsumos, ejecutarOperacion, operacionPendiente, reintentarOperacion } from "../utils/tinturasTamara";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import SelectorCliente from "./SelectorCliente";
import CampoTelefono from "./CampoTelefono";
import CalendarioMensualTamara from "./CalendarioMensualTamara";
import { normalizarTelefono } from "../utils/telefonos";

const formularioVacio = {
  cliente_id: null,
  nombre: "",
  pais_telefono: "UY",
  telefono: "",
  hora: "10:00",
  trabajo_estimado: "",
  precio_estimado: "",
  origen_cliente: "",
  notas: ""
};

export default function AgendaTamara() {
  const { usuario } = useUsuario();
  const [tinturas, setTinturas] = useState([]);
  const [sinTinturas, setSinTinturas] = useState(false);
  const [finalizacionPendiente, setFinalizacionPendiente] = useState(null);
  const finalizando = useRef(false);
  const [ventaProducto, setVentaProducto] = useState(null);
  const [avisoVenta, setAvisoVenta] = useState("");
  const [errorFinalizacion, setErrorFinalizacion] = useState("");
  const [turnos, setTurnos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const [fechaSeleccionada, setFechaSeleccionada] = useState(
    fechaLocal(new Date())
  );

  const [mostrarFormulario, setMostrarFormulario] = useState(false);

  const [form, setForm] = useState(formularioVacio);

  // =========================
  // DETALLE DE CITA
  // =========================

  const [turnoAbierto, setTurnoAbierto] = useState(null);
  const [detalles, setDetalles] = useState([]);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [guardandoDetalle, setGuardandoDetalle] = useState(false);

  const [edicionCita, setEdicionCita] = useState(null);
  const [notaBorrador, setNotaBorrador] = useState("");
  const [horarioBorrador, setHorarioBorrador] = useState({ fecha: "", hora: "" });
  const [guardandoCita, setGuardandoCita] = useState(false);
  const envioCita = useRef(false);
  const [errorCita, setErrorCita] = useState("");
  const [mensajeCita, setMensajeCita] = useState("");

  const [serviciosTamara, setServiciosTamara] = useState([]);
  const [cargandoServicios, setCargandoServicios] = useState(false);
  const [errorServicios, setErrorServicios] = useState("");

  const [nuevoConcepto, setNuevoConcepto] = useState({
    servicio_id: "",
    concepto: "",
    importe: ""
  });

  useEffect(() => {
    cargarTurnos();
  }, []);

  async function cargarTurnos() {
    setCargando(true);
    setError("");

    const { data, error } = await supabase
      .from("turnos_tamara")
      .select(`
        id,
        cliente_id,
        fecha,
        hora,
        trabajo_estimado,
        precio_estimado,
        estado,
        notas,
        origen_cliente,
        recordatorio_enviado,
        clientes (
          id,
          nombre,
          telefono
        )
      `)
      .order("fecha", { ascending: true })
      .order("hora", { ascending: true });

    if (error) {
      console.error(error);
      setError("No se pudo cargar la agenda de Tamara.");
      setTurnos([]);
    } else {
      setTurnos(data || []);

      if (turnoAbierto) {
        const actualizado = (data || []).find(
          (turno) => turno.id === turnoAbierto.id
        );

        if (actualizado) {
          setTurnoAbierto(actualizado);
        }
      }
    }

    setCargando(false);
  }

  const turnosDelDia = useMemo(() => {
    return turnos.filter(
      (turno) =>
        turno.fecha === fechaSeleccionada &&
        turno.estado !== "cancelado"
    );
  }, [turnos, fechaSeleccionada]);

  const totalDetalle = useMemo(() => {
    return detalles.reduce(
      (total, detalle) => total + Number(detalle.importe || 0),
      0
    );
  }, [detalles]);

  // =========================
  // NUEVA CITA
  // =========================

  function cerrarFormulario() {
    setMostrarFormulario(false);
    setForm({ ...formularioVacio });
  }

  async function guardarTurno(e) {
    e.preventDefault();

    const nombre = form.nombre.trim();
    let telefono = form.telefono;
    let telefonoNormalizado = null;

    if (!nombre) {
      alert("Ingresá el nombre de la clienta.");
      return;
    }

    if (!form.cliente_id) {
      const resultado = normalizarTelefono({
        pais: form.pais_telefono,
        numero: form.telefono
      });

      if (!resultado.valido) {
        alert(resultado.error === "TELEFONO_REQUERIDO"
          ? "Ingresá el teléfono de la clienta."
          : "El teléfono ingresado no es válido. Revisá el número y el país seleccionado.");
        return;
      }

      telefono = resultado.telefono;
      telefonoNormalizado = resultado.telefono_normalizado;
    }

    if (!fechaSeleccionada || !form.hora) {
      alert("Seleccioná fecha y hora.");
      return;
    }

    const precioEstimado =
      form.precio_estimado === ""
        ? null
        : Number(form.precio_estimado);

        if (
            precioEstimado !== null &&
            (!Number.isFinite(precioEstimado) || precioEstimado < 0)
          ) {
            alert("Ingresá un precio estimado válido.");
            return;
          }

    setCargando(true);

    try {
      const { error } = await supabase.rpc(
        "crear_turno_tamara",
        {
          p_cliente_id: form.cliente_id || null,
          p_nombre: nombre,
          p_telefono: telefono,
          p_telefono_normalizado: telefonoNormalizado,
          p_fecha: fechaSeleccionada,
          p_hora: form.hora,
          p_trabajo_estimado:
            form.trabajo_estimado.trim() || null,
          p_precio_estimado: precioEstimado,
          p_origen_cliente:
            form.origen_cliente || null,
          p_notas: form.notas.trim() || null
        }
      );

      if (error) {
        throw error;
      }

      cerrarFormulario();

      await cargarTurnos();
    } catch (err) {
      console.error(err);

      alert(
        "No se pudo guardar la cita: " +
          (err?.message || "Error desconocido")
      );

      setCargando(false);
    }
  }

  // =========================
  // ABRIR / CERRAR CITA
  // =========================

  async function abrirTurno(turno) {
    setEdicionCita(null);
    setErrorCita("");
    setMensajeCita("");
    setTurnoAbierto(turno);
    setDetalles([]);
    setTinturas([]);
    setAvisoVenta("");
    const ventaGuardada = leerVentaPendiente(usuario?.auth_id, turno.id);
    setVentaProducto(ventaGuardada ? { producto_id: ventaGuardada.producto_id, cantidad: String(ventaGuardada.cantidad) } : null);
    if (ventaGuardada && turno.estado === "completado") {
      setAvisoVenta("El turno está culminado, pero la venta del producto no quedó confirmada en esta pestaña. Revisá las ventas recientes en Productos antes de registrarla nuevamente.");
    }
    setSinTinturas(false);
    setErrorFinalizacion("");
    setFinalizacionPendiente(operacionPendiente(usuario?.auth_id, `finalizar:${turno.id}`));
    cerrarFormulario();
    setNuevoConcepto({
      servicio_id: "",
      concepto: "",
      importe: ""
    });

    await Promise.all([cargarDetalles(turno.id), cargarServiciosTamara()]);
  }

  function cerrarTurno() {
    if (envioCita.current || finalizando.current) return;
    setEdicionCita(null);
    setErrorCita("");
    setMensajeCita("");
    setTurnoAbierto(null);
    setDetalles([]);
    setNuevoConcepto({
      servicio_id: "",
      concepto: "",
      importe: ""
    });
  }

  function iniciarEdicionCita(modo) {
    setErrorCita("");
    setMensajeCita("");
    setNotaBorrador(turnoAbierto.notas || "");
    setHorarioBorrador({ fecha: turnoAbierto.fecha, hora: turnoAbierto.hora });
    setEdicionCita(modo);
  }

  async function guardarEdicionCita(e) {
    e.preventDefault();
    if (envioCita.current || !turnoAbierto ||
        !["pendiente", "confirmado"].includes(turnoAbierto.estado)) return;
    const esNota = edicionCita === "nota";
    const horaComparable = (hora) => hora.length === 5 ? `${hora}:00` : hora;
    if (!esNota && horarioBorrador.fecha === turnoAbierto.fecha &&
        horaComparable(horarioBorrador.hora) === horaComparable(turnoAbierto.hora)) {
      setEdicionCita(null);
      setErrorCita("");
      setMensajeCita("La fecha y hora no cambiaron.");
      return;
    }
    envioCita.current = true;
    setGuardandoCita(true);
    setErrorCita("");
    try {
      const { data, error } = await supabase.rpc(
        esNota ? "actualizar_nota_turno_tamara" : "reagendar_turno_tamara",
        esNota
          ? { p_turno_id: turnoAbierto.id, p_notas: notaBorrador.trim() || null }
          : { p_turno_id: turnoAbierto.id, p_fecha: horarioBorrador.fecha, p_hora: horarioBorrador.hora }
      );
      if (error) throw error;
      const actualizado = data?.[0];
      if (!actualizado) throw new Error("No se recibió la cita actualizada. Volvé a abrirla para verificar.");
      setTurnos((actuales) => actuales.map((turno) =>
        turno.id === actualizado.id ? { ...turno, ...actualizado } : turno
      ).sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`)));
      setTurnoAbierto((actual) => actual?.id === actualizado.id
        ? { ...actual, ...actualizado } : actual);
      if (!esNota) setFechaSeleccionada(actualizado.fecha);
      setEdicionCita(null);
      setMensajeCita(esNota ? "Nota guardada." : "Cita reagendada. La agenda quedó en la nueva fecha.");
    } catch (err) {
      setErrorCita(err?.message || "No se pudieron guardar los cambios.");
    } finally {
      envioCita.current = false;
      setGuardandoCita(false);
    }
  }

  async function cargarServiciosTamara() {
    setCargandoServicios(true);
    setErrorServicios("");
    try {
      const { data, error } = await supabase
        .from("servicios_tamara")
        .select("id,nombre,precio_referencia")
        .eq("activo", true)
        .order("orden", { ascending: true })
        .order("nombre", { ascending: true });
      if (error) throw error;
      setServiciosTamara(data || []);
    } catch (err) {
      console.error(err);
      setServiciosTamara([]);
      setErrorServicios("No se pudieron cargar los servicios. Podés ingresar un concepto manual o volver a abrir la cita para reintentar.");
    } finally {
      setCargandoServicios(false);
    }
  }

  function seleccionarServicio(servicioId) {
    const servicio = serviciosTamara.find((item) => item.id === servicioId);
    setNuevoConcepto({
      servicio_id: servicio?.id || "",
      concepto: servicio?.nombre || "",
      importe: servicio?.precio_referencia ?? ""
    });
  }

  async function cargarDetalles(turnoId) {
    setCargandoDetalle(true);

    const { data, error } = await supabase
      .from("detalles_turnos_tamara")
      .select(`
        id,
        turno_id,
        concepto,
        importe,
        orden,
        servicio_id,
        servicios_tamara (nombre)
      `)
      .eq("turno_id", turnoId)
      .order("orden", { ascending: true });

    if (error) {
      console.error(error);
      alert(
        "No se pudo cargar el detalle de la atención: " +
          error.message
      );
      setDetalles([]);
    } else {
      setDetalles(data || []);
    }

    setCargandoDetalle(false);
  }

  // =========================
  // CONCEPTOS
  // =========================

  async function agregarConcepto(e) {
    e.preventDefault();

    if (!turnoAbierto || finalizando.current || finalizacionPendiente) return;

    const concepto = nuevoConcepto.concepto.trim();
    const importe = Number(nuevoConcepto.importe);

    if (!concepto) {
      alert("Ingresá el concepto.");
      return;
    }

    if (
      nuevoConcepto.importe === "" ||
      Number.isNaN(importe) ||
      importe < 0
    ) {
      alert("Ingresá un importe válido.");
      return;
    }

    setGuardandoDetalle(true);

    const siguienteOrden =
      detalles.length === 0
        ? 1
        : Math.max(
            ...detalles.map((detalle) =>
              Number(detalle.orden || 0)
            )
          ) + 1;

    const { error } = await supabase
      .from("detalles_turnos_tamara")
      .insert({
        turno_id: turnoAbierto.id,
        servicio_id: nuevoConcepto.servicio_id || null,
        concepto,
        importe,
        orden: siguienteOrden
      });

    if (error) {
      console.error(error);
      alert(
        "No se pudo agregar el concepto: " +
          error.message
      );
      setGuardandoDetalle(false);
      return;
    }

    setNuevoConcepto({
      servicio_id: "",
      concepto: "",
      importe: ""
    });

    await cargarDetalles(turnoAbierto.id);
    setGuardandoDetalle(false);
  }

  async function eliminarConcepto(detalleId) {
    if (!turnoAbierto || finalizando.current || finalizacionPendiente) return;

    const confirmar = window.confirm(
      "¿Eliminar este concepto del trabajo?"
    );

    if (!confirmar) return;

    const { error } = await supabase
      .from("detalles_turnos_tamara")
      .delete()
      .eq("id", detalleId);

    if (error) {
      console.error(error);
      alert(
        "No se pudo eliminar el concepto: " +
          error.message
      );
      return;
    }

    await cargarDetalles(turnoAbierto.id);
  }

  // =========================
  // ESTADOS
  // =========================

  async function completarAtencion(reintento = false) {
    if (!turnoAbierto || finalizando.current || (turnoAbierto.estado === "completado" && !reintento)) return;
    setErrorFinalizacion("");
    finalizando.current = true;
    setGuardandoDetalle(true);
    const turnoId = turnoAbierto.id;
    const scope = `finalizar:${turnoId}`;
    try {
      let resultado;
      let venta;
      if (reintento) {
        venta = leerVentaPendiente(usuario?.auth_id, turnoId);
        resultado = await reintentarOperacion(supabase, usuario?.auth_id, scope);
      } else {
        if (cargandoDetalle || !detalles.length) throw new Error("Agregá al menos un concepto antes de completar.");
        if (admiteTinturas(detalles) && !sinTinturas && !tinturas.length) {
          throw new Error("Indicá las tinturas utilizadas o marcá «No utilicé tinturas».");
        }
        const consumos = admiteTinturas(detalles) && !sinTinturas ? prepararConsumos(tinturas) : [];
        venta = prepararVentaTurno(turnoAbierto, ventaProducto);
        if (!window.confirm(`¿Completar esta atención por ${formatearDinero(totalDetalle)}?${venta ? " También se registrará la venta del producto por separado." : ""}`)) return;
        guardarVentaPendiente(usuario?.auth_id, turnoId, venta);
        resultado = await ejecutarOperacion(supabase, usuario?.auth_id, scope, 'completar_atencion_tamara', {
          p_turno_id: turnoId, p_tinturas: consumos
        });
      }
      setTurnos(actual => actual.map(t => t.id === turnoId ? { ...t, estado: 'completado' } : t));
      setTurnoAbierto(actual => actual?.id === turnoId ? { ...actual, estado: 'completado' } : actual);
      if (resultado.consumos?.some(c => Number(c.stock_actual) < 0)) {
        setMensajeCita("Atención completada. Hay tinturas con stock negativo: revisá el inventario.");
      }
      // La culminación ya está confirmada. Un fallo de venta nunca se presenta
      // como fallo de la RPC de atención y no vuelve a ejecutar sus consumos.
      if (venta) {
        const registro = await registrarVentaTurno(supabase, venta);
        if (registro.error) {
          setAvisoVenta(`El turno se culminó, pero no se pudo registrar la venta del producto. ${registro.error} Revisá las ventas recientes en Productos antes de registrarla allí, por si se perdió la respuesta.`);
        } else {
          setAvisoVenta("El turno se culminó y la venta del producto quedó registrada. Podés consultarla en Productos o en la ficha de la clienta.");
        }
        // No se reintenta automáticamente: cualquier recuperación se hace
        // desde Productos tras revisar si la venta ya existe.
        try { guardarVentaPendiente(usuario?.auth_id, turnoId, null); } catch { /* El resultado del servidor ya está informado. */ }
      }
    } catch (e) {
      setErrorFinalizacion(e.message || "No se pudo confirmar la atención. Reintentá la solicitud guardada.");
    } finally {
      setFinalizacionPendiente(operacionPendiente(usuario?.auth_id, scope));
      finalizando.current = false;
      setGuardandoDetalle(false);
    }
  }

  async function cambiarEstado(nuevoEstado) {
    if (!turnoAbierto || finalizando.current || finalizacionPendiente) return;
    if (nuevoEstado === 'completado') return completarAtencion();

    let mensajeConfirmacion = "";

    if (nuevoEstado === "cancelado") {
      mensajeConfirmacion =
        "¿Querés cancelar esta cita?";
    }

    if (nuevoEstado === "ausente") {
      mensajeConfirmacion =
        "¿Confirmás que la clienta no se presentó?";
    }

    if (
      mensajeConfirmacion &&
      !window.confirm(mensajeConfirmacion)
    ) {
      return;
    }

    setGuardandoDetalle(true);

    const { error } = await supabase
      .from("turnos_tamara")
      .update({
        estado: nuevoEstado
      })
      .eq("id", turnoAbierto.id);

    if (error) {
      console.error(error);
      alert(
        "No se pudo actualizar la cita: " +
          error.message
      );
      setGuardandoDetalle(false);
      return;
    }

    await cargarTurnos();

    setTurnoAbierto((actual) => ({
      ...actual,
      estado: nuevoEstado
    }));

    setGuardandoDetalle(false);

    if (nuevoEstado === "cancelado") {
      cerrarTurno();
    }
  }

  // =========================
  // VISTA DETALLE
  // =========================

  if (turnoAbierto) {
    const puedeEditarCita = !finalizacionPendiente && ["pendiente", "confirmado"].includes(turnoAbierto.estado);
    const puedeEditar = !finalizacionPendiente &&
      turnoAbierto.estado !== "completado" &&
      turnoAbierto.estado !== "cancelado" &&
      turnoAbierto.estado !== "ausente";

    return (
      <div>
        <button
          onClick={cerrarTurno}
          disabled={guardandoCita || guardandoDetalle}
          style={{
            ...botonSecundario,
            marginBottom: 18
          }}
        >
          ← Volver a la agenda
        </button>

        <div
          style={{
            background: "#fff",
            border: "1px solid #f0d9e8",
            borderRadius: 18,
            padding: 20,
            marginBottom: 18,
            boxShadow:
              "0 4px 14px rgba(176,80,128,.06)"
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 16,
              flexWrap: "wrap"
            }}
          >
            <div>
              <div
                style={{
                  color: "#999",
                  fontSize: 12,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  marginBottom: 5
                }}
              >
                Atención de Tamara
              </div>

              <h2
                style={{
                  margin: "0 0 7px",
                  color: "#b05080",
                  fontSize: 25
                }}
              >
                {turnoAbierto.clientes?.nombre ||
                  "Clienta"}
              </h2>

              <div
                style={{
                  color: "#666",
                  fontSize: 14
                }}
              >
                {formatearFechaCorta(
                  turnoAbierto.fecha
                )}{" "}
                · {turnoAbierto.hora?.slice(0, 5)}
              </div>

              {turnoAbierto.clientes?.telefono && (
                <div
                  style={{
                    color: "#999",
                    fontSize: 13,
                    marginTop: 4
                  }}
                >
                  📱{" "}
                  {turnoAbierto.clientes.telefono}
                </div>
              )}
            </div>

            <span
              style={{
                ...estadoStyle(turnoAbierto.estado),
                fontSize: 12,
                padding: "7px 11px"
              }}
            >
              {estadoLabel(turnoAbierto.estado)}
            </span>
          </div>

          <div
            style={{
              height: 1,
              background: "#f3e4ed",
              margin: "20px 0"
            }}
          />

          <div style={gridResumen}>
            <BloqueResumen label="Trabajo previsto">
              {turnoAbierto.trabajo_estimado ||
                "A definir"}
            </BloqueResumen>

            <BloqueResumen label="Precio estimado">
              {turnoAbierto.precio_estimado != null
                ? formatearDinero(
                    turnoAbierto.precio_estimado
                  )
                : "Sin estimar"}
            </BloqueResumen>

            <BloqueResumen label="Origen">
              {turnoAbierto.origen_cliente ||
                "Sin registrar"}
            </BloqueResumen>
          </div>

          <div style={{ marginTop: 18, background: "#fff8fc", borderRadius: 12, padding: 14 }}>
            <div style={{ color: "#b05080", fontWeight: 800, marginBottom: 8 }}>Notas</div>
            <div style={{ color: "#555", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
              {turnoAbierto.notas || "Sin notas."}
            </div>
            {puedeEditarCita && !edicionCita && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                <button disabled={guardandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente)} style={botonSecundario} onClick={() => iniciarEdicionCita("nota")}>
                  Editar nota
                </button>
                <button disabled={guardandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente)} style={botonSecundario} onClick={() => iniciarEdicionCita("horario")}>
                  Reagendar
                </button>
              </div>
            )}
            {puedeEditarCita && edicionCita && (
              <form onSubmit={guardarEdicionCita} style={{ marginTop: 14 }}>
                {edicionCita === "nota" ? (
                  <Campo label="Nota de la cita">
                    <textarea aria-label="Nota de la cita" rows={4} value={notaBorrador}
                      disabled={guardandoCita || guardandoDetalle} onChange={(e) => setNotaBorrador(e.target.value)}
                      style={{ ...inputStyle, resize: "vertical" }} />
                  </Campo>
                ) : (
                  <>
                    <p>Horario actual: {turnoAbierto.fecha} · {turnoAbierto.hora}</p>
                    <Campo label="Nueva fecha">
                      <input aria-label="Nueva fecha" type="date" required value={horarioBorrador.fecha}
                        disabled={guardandoCita || guardandoDetalle} style={inputStyle}
                        onChange={(e) => setHorarioBorrador((actual) => ({ ...actual, fecha: e.target.value }))} />
                    </Campo>
                    <Campo label="Nueva hora">
                      <input aria-label="Nueva hora" type="time" step="1" required value={horarioBorrador.hora}
                        disabled={guardandoCita || guardandoDetalle} style={inputStyle}
                        onChange={(e) => setHorarioBorrador((actual) => ({ ...actual, hora: e.target.value }))} />
                    </Campo>
                  </>
                )}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button type="submit" disabled={guardandoCita || guardandoDetalle} style={botonPrincipal}>
                    {guardandoCita ? "Guardando…" : "Guardar"}
                  </button>
                  <button type="button" disabled={guardandoCita || guardandoDetalle} style={botonSecundario}
                    onClick={() => { setEdicionCita(null); setErrorCita(""); }}>Cancelar</button>
                </div>
              </form>
            )}
            {errorCita && <p role="alert" style={{ color: "#a33" }}>{errorCita}</p>}
            {mensajeCita && <p role="status" style={{ color: "#59527e" }}>{mensajeCita}</p>}
          </div>
        </div>

        {/* DETALLE DEL TRABAJO */}

        <div
          style={{
            background: "#fff",
            border: "1px solid #f0d9e8",
            borderRadius: 18,
            padding: 20,
            marginBottom: 18
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
              marginBottom: 18
            }}
          >
            <div>
              <h3
                style={{
                  margin: "0 0 4px",
                  color: "#b05080"
                }}
              >
                Detalle del trabajo
              </h3>

              <div
                style={{
                  color: "#999",
                  fontSize: 12
                }}
              >
                Registrá cada concepto cobrado a la
                clienta.
              </div>
            </div>
          </div>

          {cargandoDetalle ? (
            <div
              style={{
                padding: 20,
                textAlign: "center",
                color: "#999"
              }}
            >
              Cargando detalle...
            </div>
          ) : (
            <>
              {detalles.length === 0 ? (
                <div
                  style={{
                    padding: "20px 12px",
                    background: "#fffafd",
                    borderRadius: 12,
                    textAlign: "center",
                    color: "#999",
                    fontSize: 13,
                    marginBottom: 16
                  }}
                >
                  Todavía no hay conceptos cargados.
                </div>
              ) : (
                <div
                  style={{
                    marginBottom: 18
                  }}
                >
                  {detalles.map((detalle) => (
                    <div
                      key={detalle.id}
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "minmax(0, 1fr) auto auto",
                        gap: 12,
                        alignItems: "center",
                        padding: "12px 0",
                        borderBottom:
                          "1px solid #f3e4ed"
                      }}
                    >
                      <div
                        style={{
                          fontWeight: 700,
                          minWidth: 0,
                          overflowWrap: "anywhere"
                        }}
                      >
                        {detalle.concepto}
                      </div>

                      <div
                        style={{
                          fontWeight: 800,
                          whiteSpace: "nowrap"
                        }}
                      >
                        {formatearDinero(
                          detalle.importe
                        )}
                      </div>

                      {puedeEditar && (
                        <button
                          onClick={() =>
                            eliminarConcepto(
                              detalle.id
                            )
                          }
                          title="Eliminar concepto"
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 8,
                            border: "none",
                            background: "#fff0f0",
                            color: "#b44",
                            cursor: "pointer",
                            fontWeight: 900
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {puedeEditar && (
                <form
                  onSubmit={agregarConcepto}
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "minmax(0, 1fr) minmax(110px, 160px) auto",
                    gap: 10,
                    alignItems: "end",
                    marginBottom: 20
                  }}
                  className="tamara-concepto-form"
                >
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Campo label="Servicio">
                      <select
                        aria-label="Servicio de Tamara"
                        value={nuevoConcepto.servicio_id}
                        onChange={(e) => seleccionarServicio(e.target.value)}
                        disabled={cargandoServicios || guardandoDetalle}
                        style={inputStyle}
                      >
                        <option value="">Otro / concepto manual</option>
                        {serviciosTamara.map((servicio) => (
                          <option key={servicio.id} value={servicio.id}>
                            {servicio.nombre}
                          </option>
                        ))}
                      </select>
                    </Campo>
                    {cargandoServicios && <p style={{ color: "#777" }}>Cargando servicios...</p>}
                    {errorServicios && <p role="alert" style={{ color: "#a33" }}>{errorServicios}</p>}
                    {!cargandoServicios && !errorServicios && serviciosTamara.length === 0 && (
                      <p style={{ color: "#777" }}>No hay servicios activos. Podés agregar un concepto manual.</p>
                    )}
                  </div>
                  <Campo label="Concepto">
                    <input
                      readOnly={Boolean(nuevoConcepto.servicio_id)}
                      value={nuevoConcepto.concepto}
                      onChange={(e) =>
                        setNuevoConcepto({
                          ...nuevoConcepto,
                          concepto: e.target.value
                        })
                      }
                      style={inputStyle}
                      placeholder="Ej: Color"
                    />
                  </Campo>

                  <Campo label="Importe">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={nuevoConcepto.importe}
                      onChange={(e) =>
                        setNuevoConcepto({
                          ...nuevoConcepto,
                          importe: e.target.value
                        })
                      }
                      style={inputStyle}
                      placeholder="$"
                    />
                  </Campo>

                  <div
                    style={{
                      marginBottom: 16
                    }}
                  >
                    <button
                      type="submit"
                      disabled={guardandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente)}
                      style={{
                        ...botonPrincipal,
                        width: "100%",
                        opacity: guardandoDetalle
                          ? 0.6
                          : 1
                      }}
                    >
                      + Agregar
                    </button>
                  </div>
                </form>
              )}

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 15,
                  paddingTop: 15,
                  borderTop: "2px solid #f0d9e8"
                }}
              >
                <div
                  style={{
                    fontSize: 13,
                    color: "#777",
                    fontWeight: 800
                  }}
                >
                  TOTAL
                </div>

                <div
                  style={{
                    fontSize: 25,
                    color: "#b05080",
                    fontWeight: 900
                  }}
                >
                  {formatearDinero(totalDetalle)}
                </div>
              </div>
            </>
          )}
        </div>

        {/* ACCIONES */}

        <TinturasUtilizadasTamara
          key={turnoAbierto.id}
          compatible={admiteTinturas(detalles)}
          turnoId={turnoAbierto.id}
          completado={turnoAbierto.estado === 'completado'}
          filas={tinturas} setFilas={setTinturas}
          sinTinturas={sinTinturas} setSinTinturas={setSinTinturas}
          disabled={!puedeEditar || guardandoDetalle || Boolean(edicionCita)}
        />
        {["pendiente", "confirmado"].includes(turnoAbierto.estado) && <VentaProductoTurnoTamara
          key={turnoAbierto.id} seleccion={ventaProducto} onChange={setVentaProducto}
          clienteId={turnoAbierto.cliente_id}
          disabled={!puedeEditar || guardandoDetalle || Boolean(edicionCita)}
        />}
        {avisoVenta && <p role="status" style={{ background: '#fff4df', padding: 14, borderRadius: 12, color: '#614b20' }}>{avisoVenta}</p>}
        {errorFinalizacion && <p role="alert" style={{ color: '#a32d3c' }}>{errorFinalizacion}</p>}
        {finalizacionPendiente && <div className="tinturas"><div className="aviso">
          Hay una finalización pendiente de confirmar. Se reenviarán las mismas cantidades sin duplicarlas.
          <button disabled={guardandoDetalle} onClick={() => completarAtencion(true)}>Reintentar finalización guardada</button>
        </div></div>}

        <div
          style={{
            background: "#fff",
            border: "1px solid #f0d9e8",
            borderRadius: 18,
            padding: 20
          }}
        >
          <h3
            style={{
              margin: "0 0 15px",
              color: "#b05080"
            }}
          >
            Estado de la cita
          </h3>

          {turnoAbierto.estado === "completado" ? (
            <div
              style={{
                background: "#f1effc",
                borderRadius: 12,
                padding: 15,
                color: "#59527e",
                fontWeight: 700
              }}
            >
              ✓ Atención completada por{" "}
              {formatearDinero(totalDetalle)}
            </div>
          ) : turnoAbierto.estado === "ausente" ? (
            <div
              style={{
                background: "#f5eff8",
                borderRadius: 12,
                padding: 15,
                color: "#76577f",
                fontWeight: 700
              }}
            >
              La clienta fue marcada como no presentada.
            </div>
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                  marginBottom: 18
                }}
              >
                {turnoAbierto.estado !==
                  "confirmado" && (
                  <button
                    disabled={guardandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente)}
                    onClick={() =>
                      cambiarEstado("confirmado")
                    }
                    style={botonConfirmar}
                  >
                    ✓ Confirmar cita
                  </button>
                )}

                <button
                  disabled={guardandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente)}
                  onClick={() =>
                    cambiarEstado("ausente")
                  }
                  style={botonAusente}
                >
                  No se presentó
                </button>

                <button
                  disabled={guardandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente)}
                  onClick={() =>
                    cambiarEstado("cancelado")
                  }
                  style={botonCancelar}
                >
                  Cancelar cita
                </button>
              </div>

              <button
                disabled={
                  guardandoDetalle || cargandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente) ||
                  detalles.length === 0
                }
                onClick={() =>
                  cambiarEstado("completado")
                }
                style={{
                  ...botonCompletar,
                  opacity:
                    guardandoDetalle || cargandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente) ||
                    detalles.length === 0
                      ? 0.5
                      : 1,
                  cursor:
                    guardandoDetalle || cargandoDetalle || Boolean(edicionCita) || Boolean(finalizacionPendiente) ||
                    detalles.length === 0
                      ? "not-allowed"
                      : "pointer"
                }}
              >
                ✓ COMPLETAR ATENCIÓN
              </button>

              {detalles.length === 0 && (
                <div
                  style={{
                    color: "#999",
                    fontSize: 12,
                    marginTop: 8,
                    textAlign: "center"
                  }}
                >
                  Agregá al menos un concepto para
                  completar la atención.
                </div>
              )}
            </>
          )}
        </div>

        <style>{`
          @media (max-width: 650px) {
            .tamara-concepto-form {
              grid-template-columns: 1fr !important;
              gap: 0 !important;
            }
          }
        `}</style>
      </div>
    );
  }

  // =========================
  // VISTA AGENDA
  // =========================

  return (
    <div>
      {/* CABECERA */}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 20
        }}
      >
        <div>
          <h2
            style={{
              margin: "0 0 5px",
              color: "#b05080",
              fontSize: 25
            }}
          >
            💇‍♀️ Agenda Tamara
          </h2>

          <div
            style={{
              color: "#888",
              fontSize: 14
            }}
          >
            Citas y trabajos de peluquería
          </div>
        </div>

        <button
          onClick={() => {
            if (mostrarFormulario) {
              cerrarFormulario();
            } else {
              setForm({ ...formularioVacio });
              setMostrarFormulario(true);
            }
          }}
          style={botonPrincipal}
        >
          {mostrarFormulario
            ? "Cancelar"
            : "＋ Nueva cita"}
        </button>
      </div>

      {/* FORMULARIO */}

      {mostrarFormulario && (
        <form
          onSubmit={guardarTurno}
          style={{
            background: "#fff",
            border: "1px solid #f0d9e8",
            borderRadius: 16,
            padding: 20,
            marginBottom: 22,
            boxShadow:
              "0 4px 14px rgba(176,80,128,.06)"
          }}
        >
          <h3
            style={{
              margin: "0 0 18px",
              color: "#b05080"
            }}
          >
            Nueva cita
          </h3>

          <SelectorCliente
            value={{ cliente_id: form.cliente_id, cliente: form.nombre, telefono: form.telefono }}
            onChange={({ cliente_id, cliente, telefono }) => setForm(actual => ({
              ...actual,
              cliente_id: cliente_id || null,
              nombre: cliente || "",
              pais_telefono: "UY",
              telefono: telefono || ""
            }))}
            inputStyle={inputStyle}
          >
          <div style={gridFormulario}>
            <Campo label="Nombre de la clienta *">
              <input
                value={form.nombre}
                onChange={(e) =>
                  setForm({
                    ...form,
                    nombre: e.target.value
                  })
                }
                style={inputStyle}
                placeholder="Ej: María Rodríguez"
              />
            </Campo>

            <CampoTelefono
              pais={form.pais_telefono}
              numero={form.telefono}
              onChange={({ pais, numero }) => setForm(actual => ({
                ...actual,
                pais_telefono: pais,
                telefono: numero
              }))}
              requerido
              label="WhatsApp / teléfono"
            />
          </div>
          </SelectorCliente>

          <div style={gridFormulario}>
            <Campo label="Fecha *">
              <input
                type="date"
                value={fechaSeleccionada}
                onChange={(e) =>
                  setFechaSeleccionada(
                    e.target.value
                  )
                }
                style={inputStyle}
              />
            </Campo>

            <Campo label="Hora *">
              <input
                type="time"
                value={form.hora}
                onChange={(e) =>
                  setForm({
                    ...form,
                    hora: e.target.value
                  })
                }
                style={inputStyle}
              />
            </Campo>

            <Campo label="Trabajo estimado">
              <input
                value={form.trabajo_estimado}
                onChange={(e) =>
                  setForm({
                    ...form,
                    trabajo_estimado:
                      e.target.value
                  })
                }
                style={inputStyle}
                placeholder="Ej: Color + corte"
              />
            </Campo>

            <Campo label="Precio estimado">
              <input
                type="number"
                min="0"
                step="1"
                value={form.precio_estimado}
                onChange={(e) =>
                  setForm({
                    ...form,
                    precio_estimado:
                      e.target.value
                  })
                }
                style={inputStyle}
                placeholder="$"
              />
            </Campo>

            <Campo label="Origen de la clienta">
              <select
                value={form.origen_cliente}
                onChange={(e) =>
                  setForm({
                    ...form,
                    origen_cliente: e.target.value
                  })
                }
                style={inputStyle}
              >
                <option value="">Seleccionar...</option>
                <option value="Instagram">Instagram</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Publicidad">Publicidad</option>
                <option value="Facebook">Facebook</option>
                <option value="Google">Google</option>
                <option value="Recomendación">Recomendación</option>
                <option value="Orgánico">Orgánico</option>
                <option value="Otro">Otro</option>
              </select>
            </Campo>
          </div>

          <Campo label="Notas">
            <textarea
              value={form.notas}
              onChange={(e) =>
                setForm({
                  ...form,
                  notas: e.target.value
                })
              }
              style={{
                ...inputStyle,
                minHeight: 85,
                resize: "vertical",
                fontFamily: "inherit"
              }}
              placeholder="Fórmula prevista, observaciones, preferencias..."
            />
          </Campo>

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 10,
              flexWrap: "wrap"
            }}
          >
            <button
              type="button"
              onClick={cerrarFormulario}
              style={botonSecundario}
            >
              Cancelar
            </button>

            <button
              type="submit"
              style={botonPrincipal}
            >
              Guardar cita
            </button>
          </div>
        </form>
      )}

      <CalendarioMensualTamara
        fechaSeleccionada={fechaSeleccionada}
        onSeleccionarFecha={setFechaSeleccionada}
        turnos={turnos}
      />

      {/* CONTENIDO */}

      {error && (
        <div
          style={{
            background: "#fff0f0",
            color: "#a33",
            padding: 14,
            borderRadius: 12,
            marginBottom: 15
          }}
        >
          {error}
        </div>
      )}

      {cargando ? (
        <div
          style={{
            textAlign: "center",
            padding: 35,
            color: "#999"
          }}
        >
          Cargando agenda...
        </div>
      ) : turnosDelDia.length === 0 ? (
        <div
          style={{
            background: "#fff",
            border: "1px solid #f0d9e8",
            borderRadius: 16,
            padding: "38px 20px",
            textAlign: "center"
          }}
        >
          <div
            style={{
              fontSize: 34,
              marginBottom: 8
            }}
          >
            ✨
          </div>

          <div
            style={{
              fontWeight: 800,
              color: "#b05080",
              marginBottom: 5
            }}
          >
            No hay citas para este día
          </div>

          <div
            style={{
              color: "#999",
              fontSize: 13
            }}
          >
            Podés agregar una nueva cita desde el
            botón superior.
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gap: 12
          }}
        >
          {turnosDelDia.map((turno) => (
            <button
              key={turno.id}
              type="button"
              onClick={() => abrirTurno(turno)}
              style={{
                width: "100%",
                background: "#fff",
                border: "1px solid #f0d9e8",
                borderRadius: 15,
                padding: 16,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 16,
                flexWrap: "wrap",
                cursor: "pointer",
                textAlign: "left",
                fontFamily: "inherit"
              }}
            >
              <div
                style={{
                  display: "flex",
                  gap: 14,
                  alignItems: "flex-start",
                  minWidth: 0
                }}
              >
                <div
                  style={{
                    fontWeight: 900,
                    color: "#b05080",
                    fontSize: 17,
                    minWidth: 52
                  }}
                >
                  {turno.hora?.slice(0, 5)}
                </div>

                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 800,
                      marginBottom: 4,
                      color: "#222"
                    }}
                  >
                    {turno.clientes?.nombre ||
                      "Clienta"}
                  </div>

                  <div
                    style={{
                      color: "#777",
                      fontSize: 13
                    }}
                  >
                    {turno.trabajo_estimado ||
                      "Trabajo a definir"}
                  </div>

                  {turno.clientes?.telefono && (
                    <div
                      style={{
                        color: "#999",
                        fontSize: 12,
                        marginTop: 3
                      }}
                    >
                      {
                        turno.clientes
                          .telefono
                      }
                    </div>
                  )}
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap"
                }}
              >
                {turno.precio_estimado != null && (
                  <div
                    style={{
                      fontWeight: 800,
                      color: "#222"
                    }}
                  >
                    {formatearDinero(
                      turno.precio_estimado
                    )}
                  </div>
                )}

                <span
                  style={estadoStyle(
                    turno.estado
                  )}
                >
                  {estadoLabel(turno.estado)}
                </span>

                <span
                  style={{
                    color: "#b05080",
                    fontSize: 20,
                    fontWeight: 900
                  }}
                >
                  ›
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================
// COMPONENTES AUXILIARES
// =========================

function Campo({ label, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label
        style={{
          display: "block",
          fontSize: 12,
          fontWeight: 700,
          color: "#b05080",
          marginBottom: 5
        }}
      >
        {label}
      </label>

      {children}
    </div>
  );
}

function BloqueResumen({ label, children }) {
  return (
    <div
      style={{
        background: "#fffafd",
        borderRadius: 12,
        padding: 13,
        minWidth: 0
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 800,
          color: "#b05080",
          textTransform: "uppercase",
          marginBottom: 5
        }}
      >
        {label}
      </div>

      <div
        style={{
          fontWeight: 700,
          color: "#444",
          overflowWrap: "anywhere"
        }}
      >
        {children}
      </div>
    </div>
  );
}

// =========================
// HELPERS
// =========================

function fechaLocal(fecha) {
  const año = fecha.getFullYear();
  const mes = String(
    fecha.getMonth() + 1
  ).padStart(2, "0");
  const dia = String(
    fecha.getDate()
  ).padStart(2, "0");

  return `${año}-${mes}-${dia}`;
}

function formatearFechaCorta(fecha) {
  const date = new Date(
    `${fecha}T12:00:00`
  );

  return date.toLocaleDateString("es-UY", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function formatearDinero(valor) {
  return `$${Number(valor || 0).toLocaleString(
    "es-UY",
    {
      maximumFractionDigits: 2
    }
  )}`;
}

function estadoLabel(estado) {
  const labels = {
    pendiente: "Pendiente",
    confirmado: "Confirmado",
    completado: "Completado",
    cancelado: "Cancelado",
    ausente: "No se presentó"
  };

  return labels[estado] || estado;
}

function estadoStyle(estado) {
  const fondos = {
    pendiente: "#fde8b0",
    confirmado: "#b5e8d5",
    completado: "#d4d4f5",
    cancelado: "#fcd2d2",
    ausente: "#e8d5f5"
  };

  return {
    display: "inline-block",
    padding: "5px 9px",
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 800,
    background: fondos[estado] || "#eee",
    color: "#333",
    whiteSpace: "nowrap"
  };
}

// =========================
// ESTILOS
// =========================

const gridFormulario = {
  display: "grid",
  gridTemplateColumns:
    "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
  gap: "0 14px"
};

const gridResumen = {
  display: "grid",
  gridTemplateColumns:
    "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
  gap: 10
};

const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: "2px solid #f0d9e8",
  fontSize: 14,
  outline: "none",
  boxSizing: "border-box",
  background: "#fff"
};

const botonPrincipal = {
  padding: "10px 16px",
  borderRadius: 11,
  border: "none",
  background: "#b05080",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer"
};

const botonSecundario = {
  padding: "10px 16px",
  borderRadius: 11,
  border: "2px solid #f0d9e8",
  background: "#fff",
  color: "#777",
  fontWeight: 700,
  cursor: "pointer"
};

const botonConfirmar = {
  padding: "10px 14px",
  borderRadius: 10,
  border: "none",
  background: "#dff5ec",
  color: "#34735f",
  fontWeight: 800,
  cursor: "pointer"
};

const botonAusente = {
  padding: "10px 14px",
  borderRadius: 10,
  border: "none",
  background: "#f3eafa",
  color: "#76577f",
  fontWeight: 800,
  cursor: "pointer"
};

const botonCancelar = {
  padding: "10px 14px",
  borderRadius: 10,
  border: "none",
  background: "#fff0f0",
  color: "#a64b4b",
  fontWeight: 800,
  cursor: "pointer"
};

const botonCompletar = {
  width: "100%",
  padding: "14px 18px",
  borderRadius: 12,
  border: "none",
  background: "#b05080",
  color: "#fff",
  fontSize: 14,
  fontWeight: 900
};
