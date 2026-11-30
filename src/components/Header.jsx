import { useLayoutEffect, useRef, useState } from "react";
import { useUsuario } from "../context/UsuarioContext";
import { accesosPrincipalesDueno, equipoDueno, tamaraDueno, finanzasDueno, opcionesProfesional, inicioPanel } from "../utils/navegacionPanel";
import { esDueno, esProfesional } from "../motores/auth";

export default function Header({
  logo,
  esMovil,
  menuAbierto,
  setMenuAbierto,
  vista,
  setVista,
  setTurnoSeleccionado,
  salir,
  modo,
  cambiarModo
}) {
  const { usuario } = useUsuario();

  const [submenuAbierto, setSubmenuAbierto] = useState(null);
  const menuRef = useRef(null);

  useLayoutEffect(() => {
    if (!esMovil || !menuAbierto) return;

    const menu = menuRef.current;
    const viewport = window.visualViewport;
    const ajustarAltura = () => {
      // El viewport visual contempla las barras móviles y el zoom.
      const bordeInferior = viewport
        ? viewport.offsetTop + viewport.height
        : window.innerHeight;
      const disponible = bordeInferior - menu.getBoundingClientRect().top;
      menu.style.maxHeight = `max(0px, calc(${disponible}px - env(safe-area-inset-bottom, 0px)))`;
    };

    ajustarAltura();
    const observer = new ResizeObserver(ajustarAltura);
    observer.observe(menu.parentElement);
    window.addEventListener("resize", ajustarAltura);
    window.addEventListener("scroll", ajustarAltura, { passive: true });
    viewport?.addEventListener("resize", ajustarAltura);
    viewport?.addEventListener("scroll", ajustarAltura);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", ajustarAltura);
      window.removeEventListener("scroll", ajustarAltura);
      viewport?.removeEventListener("resize", ajustarAltura);
      viewport?.removeEventListener("scroll", ajustarAltura);
    };
  }, [esMovil, menuAbierto]);

  const navegar = (nuevaVista) => {
    setVista(nuevaVista);
    setTurnoSeleccionado(null);
    setMenuAbierto(false);
    setSubmenuAbierto(null);
  };

  // =========================
  // MENÚ DUEÑO
  // =========================

  const opcionActiva = (opciones) =>
    opciones.some(([v]) => v === vista);

  // =========================
  // ESTILOS
  // =========================

  const botonPrincipal = (activo = false) => ({
    padding: "8px 12px",
    borderRadius: 20,
    border: "none",
    cursor: "pointer",
    fontWeight: 600,
    fontSize: 13,
    background: activo ? "#b05080" : "transparent",
    color: activo ? "#fff" : "#b05080",
    whiteSpace: "nowrap"
  });

  const botonSubmenu = {
    display: "block",
    width: "100%",
    textAlign: "left",
    padding: "11px 14px",
    border: "none",
    background: "#fff",
    cursor: "pointer",
    color: "#b05080",
    fontWeight: 600,
    fontSize: 13,
    whiteSpace: "nowrap"
  };

  const submenuStyle = {
    position: "absolute",
    top: "calc(100% + 8px)",
    right: 0,
    background: "#fff",
    border: "1px solid #f0d9e8",
    borderRadius: 12,
    boxShadow: "0 8px 25px rgba(0,0,0,.12)",
    overflow: "hidden",
    zIndex: 2000,
    minWidth: 205
  };

  const tituloSeccionMovil = {
    padding: "12px 18px 6px",
    fontSize: 11,
    fontWeight: 800,
    color: "#999",
    textTransform: "uppercase",
    letterSpacing: ".7px"
  };

  const botonMovil = (activo = false) => ({
    display: "block",
    width: "100%",
    textAlign: "left",
    padding: "12px 18px",
    border: "none",
    background: activo ? "#fdf2f8" : "#fff",
    cursor: "pointer",
    color: "#b05080",
    fontWeight: 600
  });

  // =========================
  // SUBMENÚ ESCRITORIO
  // =========================

  const SubmenuEscritorio = ({
    id,
    label,
    opciones
  }) => {
    const abierto = submenuAbierto === id;
    const activo = opcionActiva(opciones);

    return (
      <div
        style={{
          position: "relative"
        }}
      >
        <button
          onClick={() =>
            setSubmenuAbierto(abierto ? null : id)
          }
          style={botonPrincipal(activo)}
        >
          {label} ▾
        </button>

        {abierto && (
          <div style={submenuStyle}>
            {opciones.map(([v, l]) => (
              <button
                key={v}
                onClick={() => navegar(v)}
                style={{
                  ...botonSubmenu,
                  background:
                    vista === v ? "#fdf2f8" : "#fff"
                }}
                onMouseEnter={(e) => {
                  if (vista !== v) {
                    e.currentTarget.style.background =
                      "#fff7fb";
                  }
                }}
                onMouseLeave={(e) => {
                  if (vista !== v) {
                    e.currentTarget.style.background =
                      "#fff";
                  }
                }}
              >
                {l}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <header
      style={{
        background: "#fff",
        borderBottom: "2px solid #f0d9e8",
        padding: esMovil ? "10px 16px" : "0 24px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: esMovil ? 8 : 16,
        flexWrap: esMovil ? "nowrap" : "wrap",
        minHeight: esMovil ? 70 : 72,
        position: "relative"
      }}
    >
      {/* LOGO */}

      <button
        onClick={() => navegar(inicioPanel(usuario?.rol, modo))}
        aria-label={esDueno(usuario) && modo === "administracion" ? "Ir al Dashboard" : "Ir a Mi agenda"}
        style={{ border: "none", padding: 0, background: "transparent", cursor: "pointer", flexShrink: 0 }}
      >
      <img
        src={logo}
        alt="Tamy Ayelen"
        style={{
          width: esMovil ? 85 : 135,
          height: "auto",
          flexShrink: 0
        }}
      />

      </button>

      {esDueno(usuario) && (
        <label style={{ display: "flex", flexDirection: "column", gap: 3, color: "#b05080", fontSize: 12, minWidth: 0 }}>
          Vista
          <select
            aria-label="Vista"
            value={modo}
            onChange={e => { cambiarModo(e.target.value); setSubmenuAbierto(null); }}
            style={{ width: esMovil ? 140 : 155, maxWidth: "100%", minHeight: 44, border: "1px solid #f0d9e8", borderRadius: 10, background: "#fdf6f8", color: "#b05080", padding: "8px 6px", fontSize: 13 }}
          >
            <option value="mi-espacio">Mi espacio</option>
            <option value="administracion">Administración</option>
          </select>
        </label>
      )}

      {/* =========================
          MÓVIL
      ========================= */}

      {esMovil ? (
        <>
          <button
            onClick={() => setMenuAbierto(!menuAbierto)}
            aria-label="Abrir menú"
            style={{
              fontSize: 28,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "#b05080",
              padding: 6
            }}
          >
            {menuAbierto ? "✕" : "☰"}
          </button>

          {menuAbierto && (
            <div
              ref={menuRef}
              style={{
                position: "absolute",
                top: "100%",
                left: 10,
                right: 10,
                boxSizing: "border-box",
                overflowY: "auto",
                overscrollBehaviorY: "contain",
                background: "#fff",
                border: "1px solid #f0d9e8",
                borderRadius: 14,
                boxShadow: "0 8px 25px rgba(0,0,0,.12)",
                zIndex: 2000
              }}
            >
              {esDueno(usuario) && (
                <>
                  {modo === "mi-espacio" ? <>
                  <div style={tituloSeccionMovil}>
                    Mi espacio
                  </div>

                  {tamaraDueno.map(([v, l]) => (
                    <button
                      key={v}
                      onClick={() => navegar(v)}
                      style={botonMovil(vista === v)}
                    >
                      {l}
                    </button>
                  ))}

                  </> : <>
                  <div style={tituloSeccionMovil}>
                    Principal
                  </div>

                  {accesosPrincipalesDueno.map(([v, l]) => (
                    <button
                      key={v}
                      onClick={() => navegar(v)}
                      style={botonMovil(vista === v)}
                    >
                      {l}
                    </button>
                  ))}

                  <div style={tituloSeccionMovil}>
                    Equipo
                  </div>

                  {equipoDueno.map(([v, l]) => (
                    <button
                      key={v}
                      onClick={() => navegar(v)}
                      style={botonMovil(vista === v)}
                    >
                      {l}
                    </button>
                  ))}

                  <div style={tituloSeccionMovil}>
                    Finanzas
                  </div>

                  {finanzasDueno.map(([v, l]) => (
                    <button
                      key={v}
                      onClick={() => navegar(v)}
                      style={botonMovil(vista === v)}
                    >
                      {l}
                    </button>
                  ))}
                  </>}
                </>
              )}

              {esProfesional(usuario) && (
                <>
                  <div style={tituloSeccionMovil}>
                    Mi espacio
                  </div>

                  {opcionesProfesional.map(([v, l]) => (
                    <button
                      key={v}
                      onClick={() => navegar(v)}
                      style={botonMovil(vista === v)}
                    >
                      {l}
                    </button>
                  ))}
                </>
              )}

              <div
                style={{
                  height: 1,
                  background: "#f0d9e8",
                  marginTop: 8
                }}
              />

              <button
                onClick={salir}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  padding: "14px 18px",
                  border: "none",
                  background: "#fff",
                  cursor: "pointer",
                  color: "#777",
                  fontWeight: 600
                }}
              >
                🚪 Salir
              </button>
            </div>
          )}
        </>
      ) : (
        /* =========================
           ESCRITORIO
        ========================= */

        <nav
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 4,
            flexWrap: "wrap",
            minWidth: 0,
            flex: 1
          }}
        >
          {esDueno(usuario) && (
            <>
              {modo === "mi-espacio" ? tamaraDueno.map(([v, l]) => (
                <button key={v} onClick={() => navegar(v)} style={botonPrincipal(vista === v)}>{l}</button>
              )) : <>
              {accesosPrincipalesDueno.map(([v, l]) => (
                <button
                  key={v}
                  onClick={() => navegar(v)}
                  style={botonPrincipal(vista === v)}
                >
                  {l}
                </button>
              ))}

              <SubmenuEscritorio
                id="equipo"
                label="👩‍🎨 Equipo"
                opciones={equipoDueno}
              />

              <SubmenuEscritorio
                id="finanzas"
                label="💰 Finanzas"
                opciones={finanzasDueno}
              />
              </>}
            </>
          )}

          {esProfesional(usuario) &&
            opcionesProfesional.map(([v, l]) => (
              <button
                key={v}
                onClick={() => navegar(v)}
                style={botonPrincipal(vista === v)}
              >
                {l}
              </button>
            ))}

          <button
            onClick={salir}
            style={{
              padding: "8px 12px",
              borderRadius: 20,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "#888",
              whiteSpace: "nowrap"
            }}
          >
            Salir
          </button>
        </nav>
      )}
    </header>
  );
}
