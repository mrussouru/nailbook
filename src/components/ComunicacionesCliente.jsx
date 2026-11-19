import { useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient";

const campos = "id, comunicaciones_habilitadas, motivo_exclusion_comunicaciones, fecha_exclusion_comunicaciones";

export default function ComunicacionesCliente({ clienteId, onActualizada }) {
  return <Configuracion key={clienteId} clienteId={clienteId} onActualizada={onActualizada} />;
}

function Configuracion({ clienteId, onActualizada }) {
  const [datos, setDatos] = useState(null);
  const [intento, setIntento] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [excluyendo, setExcluyendo] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const guardadoEnCurso = useRef(false);

  useEffect(() => {
    let vigente = true;
    async function cargar() {
      setCargando(true);
      setError("");
      try {
        const { data, error } = await supabase.from("clientes").select(campos).eq("id", clienteId).single();
        if (error) throw error;
        if (typeof data?.comunicaciones_habilitadas !== "boolean") throw new Error("Configuración incompleta");
        if (vigente) setDatos(data);
      } catch {
        if (vigente) setError("No se pudo cargar la configuración de comunicaciones.");
      } finally {
        if (vigente) setCargando(false);
      }
    }
    cargar();
    return () => { vigente = false; };
  }, [clienteId, intento]);

  async function guardar(habilitadas) {
    if (guardadoEnCurso.current || !datos) return;
    guardadoEnCurso.current = true;
    setGuardando(true);
    setError("");
    setMensaje("");
    try {
      const { data, error } = await supabase.rpc("configurar_comunicaciones_cliente", {
        p_cliente_id: clienteId,
        p_habilitadas: habilitadas,
        p_motivo: habilitadas ? null : motivo.trim() || null
      });
      if (error) throw error;
      const resultado = Array.isArray(data) ? data[0] : data;
      if (resultado?.id !== clienteId || typeof resultado.comunicaciones_habilitadas !== "boolean") {
        throw new Error("Respuesta incompleta");
      }
      setDatos(resultado);
      onActualizada(resultado);
      setExcluyendo(false);
      setMotivo("");
      setMensaje(resultado.comunicaciones_habilitadas
        ? "Comunicaciones automáticas habilitadas."
        : "Comunicaciones automáticas deshabilitadas.");
    } catch {
      setError("No se pudo confirmar el cambio. Volvé a intentarlo.");
    } finally {
      guardadoEnCurso.current = false;
      setGuardando(false);
    }
  }

  return (
    <section aria-busy={cargando || guardando} style={{ background: "#fff", border: "1px solid #f0d9e8", borderRadius: 16, padding: 20, marginBottom: 18 }}>
      <h3 style={{ margin: "0 0 10px", color: "#b05080" }}>Comunicaciones automáticas</h3>
      <p style={{ color: "#777", fontSize: 13, lineHeight: 1.5 }}>
        Seguimientos de mantenimiento, recuperación y campañas. Esta preferencia no afecta el historial,
        la creación de turnos ni sus recordatorios.
      </p>
      {cargando ? <p style={{ color: "#777" }}>Cargando configuración...</p> : datos ? (
        <>
          <strong style={{ color: datos.comunicaciones_habilitadas ? "#087a5a" : "#a66a00" }}>
            {datos.comunicaciones_habilitadas ? "Habilitadas" : "Deshabilitadas"}
          </strong>
          {!datos.comunicaciones_habilitadas && (
            <div style={{ color: "#666", fontSize: 13, overflowWrap: "anywhere" }}>
              {datos.motivo_exclusion_comunicaciones && <p style={{ whiteSpace: "pre-wrap" }}>Motivo: {datos.motivo_exclusion_comunicaciones}</p>}
              {datos.fecha_exclusion_comunicaciones && <p>Fecha de exclusión: {new Date(datos.fecha_exclusion_comunicaciones).toLocaleDateString("es-UY", { timeZone: "America/Montevideo" })}</p>}
            </div>
          )}
          {excluyendo ? (
            <form onSubmit={event => { event.preventDefault(); guardar(false); }} style={{ marginTop: 16 }}>
              <fieldset disabled={guardando} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <label style={{ display: "block", color: "#b05080", fontSize: 13, fontWeight: 700 }}>
                  Motivo (opcional)
                  <textarea value={motivo} onChange={event => setMotivo(event.target.value)} rows={3} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 7, border: "1px solid #f0d9e8", borderRadius: 9, padding: 11, font: "inherit", resize: "vertical" }} />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 12 }}>
                  <button type="submit" disabled={guardando} style={boton}>{guardando ? "Guardando..." : "Deshabilitar comunicaciones"}</button>
                  <button type="button" disabled={guardando} style={{ ...boton, background: "#fff", color: "#b05080", border: "1px solid #f0d9e8" }} onClick={() => { setExcluyendo(false); setMotivo(""); setError(""); }}>Cancelar</button>
                </div>
              </fieldset>
            </form>
          ) : (
            <div style={{ marginTop: 16 }}>
              <button type="button" disabled={guardando} style={boton} onClick={() => {
                if (datos.comunicaciones_habilitadas) { setExcluyendo(true); setMensaje(""); setError(""); }
                else guardar(true);
              }}>{guardando ? "Guardando..." : datos.comunicaciones_habilitadas ? "Deshabilitar comunicaciones" : "Volver a habilitar"}</button>
            </div>
          )}
        </>
      ) : <button type="button" style={boton} onClick={() => setIntento(actual => actual + 1)}>Reintentar</button>}
      {error && <p role="alert" style={{ color: "#c62828", fontSize: 13 }}>{error}</p>}
      {mensaje && <p role="status" style={{ color: "#087a5a", fontSize: 13 }}>{mensaje}</p>}
    </section>
  );
}

const boton = { background: "#b05080", color: "#fff", border: "none", borderRadius: 10, padding: "10px 16px", cursor: "pointer", fontWeight: 700 };
