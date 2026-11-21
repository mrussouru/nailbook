import { useEffect, useState } from "react";
import { DIAS_SEMANA, MESES, formatDate, parseDate } from "../helpers";

// Patrón visual de Calendario: semana desde domingo, colores, selección y puntos.
// Solo recibe los turnos ya cargados por AgendaTamara; no consulta otros datos.
export default function CalendarioMensualTamara({
  fechaSeleccionada,
  onSeleccionarFecha,
  turnos
}) {
  const [mesActual, setMesActual] = useState(() => parseDate(fechaSeleccionada));
  const hoy = formatDate(new Date());

  useEffect(() => {
    if (fechaSeleccionada) setMesActual(parseDate(fechaSeleccionada));
  }, [fechaSeleccionada]);

  const año = mesActual.getFullYear();
  const mes = mesActual.getMonth();
  const primerDia = new Date(año, mes, 1).getDay();
  const cantidadDias = new Date(año, mes + 1, 0).getDate();
  const dias = [
    ...Array(primerDia).fill(null),
    ...Array.from({ length: cantidadDias }, (_, i) => new Date(año, mes, i + 1))
  ];
  const cantidadPorFecha = {};
  for (const turno of turnos) {
    // Mismo criterio de visibilidad que el listado diario de AgendaTamara.
    if (turno.estado !== "cancelado") {
      cantidadPorFecha[turno.fecha] = (cantidadPorFecha[turno.fecha] || 0) + 1;
    }
  }

  return (
    <section aria-label="Calendario de Tamara" style={{
      background: "#fff", border: "1px solid #f0d9e8", borderRadius: 16,
      padding: 12, marginBottom: 18
    }}>
      <div style={{ display: "grid", gridTemplateColumns: "44px minmax(0, 1fr) 44px", alignItems: "center", gap: 4, marginBottom: 16 }}>
        <button type="button" aria-label="Mes anterior" style={botonNav}
          onClick={() => setMesActual(new Date(año, mes - 1, 1))}>‹</button>
        <h3 aria-live="polite" style={{ margin: 0, textAlign: "center", fontSize: 17, color: "#b05080" }}>
          {MESES[mes]} {año}
        </h3>
        <button type="button" aria-label="Mes siguiente" style={botonNav}
          onClick={() => setMesActual(new Date(año, mes + 1, 1))}>›</button>
      </div>

      <div style={{ ...grilla, marginBottom: 4 }} aria-hidden="true">
        {DIAS_SEMANA.map(dia => (
          <div key={dia} style={{ textAlign: "center", fontSize: 12, fontWeight: 700, color: "#b05080" }}>{dia}</div>
        ))}
      </div>
      <div style={grilla}>
        {dias.map((dia, i) => {
          if (!dia) return <div key={`vacio-${i}`} />;
          const fecha = formatDate(dia);
          const seleccionado = fecha === fechaSeleccionada;
          const esHoy = fecha === hoy;
          const cantidad = cantidadPorFecha[fecha] || 0;
          const etiqueta = dia.toLocaleDateString("es-UY", { day: "numeric", month: "long", year: "numeric" });
          return (
            <button key={fecha} type="button"
              aria-label={`${etiqueta}, ${cantidad} cita${cantidad !== 1 ? "s" : ""}`}
              aria-pressed={seleccionado} aria-current={esHoy ? "date" : undefined}
              onClick={() => onSeleccionarFecha(fecha)}
              style={{
                background: seleccionado ? "#b05080" : esHoy ? "#fce8f3" : "#fff",
                color: seleccionado ? "#fff" : esHoy ? "#b05080" : "#2d1f27",
                border: esHoy && !seleccionado ? "2px solid #b05080" : "2px solid transparent",
                borderRadius: 10, padding: "6px 2px", minWidth: 0, minHeight: 48,
                cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 4
              }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>{dia.getDate()}</span>
              <span aria-hidden="true" style={{ display: "flex", gap: 2 }}>
                {Array.from({ length: Math.min(cantidad, 3) }, (_, n) => (
                  <span key={n} style={{ width: 5, height: 5, borderRadius: "50%", background: seleccionado ? "#fff" : "#b05080" }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16 }}>
        <div aria-live="polite" style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: "#b05080" }}>
          {fechaSeleccionada && parseDate(fechaSeleccionada).toLocaleDateString("es-UY", {
            weekday: "long", day: "numeric", month: "long", year: "numeric"
          })}
        </div>
        <button type="button" style={{ ...botonNav, width: "auto", padding: "0 12px", fontSize: 13 }}
          onClick={() => {
            setMesActual(parseDate(hoy));
            onSeleccionarFecha(hoy);
          }}>Hoy</button>
      </div>
    </section>
  );
}

const grilla = { display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4 };
const botonNav = {
  background: "#fce8f3", border: "none", borderRadius: 8, width: 44, minHeight: 44,
  fontSize: 24, cursor: "pointer", color: "#b05080", fontWeight: 700, flexShrink: 0
};
