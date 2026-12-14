import logo from './assets/logo.png'
import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from './supabaseClient'
import { DIAS_SEMANA, MESES, formatDate, parseDate } from './helpers'
import CampoTelefono from "./components/CampoTelefono";
import { normalizarTelefono } from "./utils/telefonos";
import cabelloTamy from "./assets/publico/cabello-tamy.jpg";
import unasPestanas from "./assets/publico/unas-pestanas.png";
import capping from "./assets/publico/servicios/thumbs/capping.webp";
import esmaltadoSemi from "./assets/publico/servicios/thumbs/esmaltado-semi.webp";
import softGel from "./assets/publico/servicios/thumbs/soft-gel.webp";
import liftingPestanas from "./assets/publico/servicios/thumbs/lifting-pestanas.webp";
import extensionesVolumenNatural from "./assets/publico/servicios/thumbs/extensiones-volumen-natural.webp";
import mantenimientoExtensiones from "./assets/publico/servicios/thumbs/mantenimiento-extensiones.webp";

// Completar únicamente cuando exista el número oficial confirmado de Tamy.
const WHATSAPP_TAMY_URL = `https://wa.me/59892287214?text=${encodeURIComponent('Hola Tamy 😊 Quisiera hacer una consulta para coordinar un servicio de cabello.')}`;

const imagenesServicio = {
  capping,
  esmaltado_semi: esmaltadoSemi,
  soft_gel: softGel,
  lifting_pestanas: liftingPestanas,
  extensiones_de_pestanas_vol_natural: extensionesVolumenNatural,
  mantenimiento_extensiones_de_pestanas_hasta_21_dias: mantenimientoExtensiones
};

export default function ReservaPublica() {
  const [servicios, setServicios] = useState([])
  const [profesionales, setProfesionales] = useState([]);
  const [profesionalId, setProfesionalId] = useState("");
  const [mesActual, setMesActual] = useState(new Date())
  const [fecha, setFecha] = useState(formatDate(new Date()))
  const [servicioId, setServicioId] = useState('')
  const [hora, setHora] = useState('')
  const [disponibilidadHoraria, setDisponibilidadHoraria] = useState([])
  const [cargandoDisponibilidad, setCargandoDisponibilidad] = useState(false)
  const [versionDisponibilidad, setVersionDisponibilidad] = useState(0)
  const [cliente, setCliente] = useState('')
  const [telefono, setTelefono] = useState('')
  const [paisTelefono, setPaisTelefono] = useState('UY')
  const [nota, setNota] = useState('')
  const [cargando, setCargando] = useState(false)
  const [cargandoCatalogo, setCargandoCatalogo] = useState(true)
  const [catalogoError, setCatalogoError] = useState('')
  const [versionCatalogo, setVersionCatalogo] = useState(0)
  const [vista, setVista] = useState('inicio')
  const [pasoReserva, setPasoReserva] = useState(1)
  const [avisoWhatsapp, setAvisoWhatsapp] = useState(false)
  const [enviado, setEnviado] = useState(false)
  const [error, setError] = useState('')
  const [relacionesServicios, setRelacionesServicios] = useState([]);
  const guardadoEnCurso = useRef(false);
  const solicitudActiva = useRef(null);
  const disponibilidadRequest = useRef(0);
  

  const hoy = formatDate(new Date())

  useEffect(() => {
    let activo = true;
    setCargandoCatalogo(true);
    setCatalogoError('');

    supabase.rpc('catalogo_reservas_publicas').then(({ data, error: catalogoRpcError }) => {
      if (!activo) return;

      if (catalogoRpcError) {
        setServicios([]);
        setProfesionales([]);
        setRelacionesServicios([]);
        setServicioId('');
        setCatalogoError('No se pudo cargar el catálogo. Podés reintentar.');
        return;
      }

      const serviciosPorId = new Map();
      const profesionalesPorId = new Map();
      const relaciones = [];
      const relacionesVistas = new Set();

      for (const fila of Array.isArray(data) ? data : []) {
        if (!fila?.servicio_id || !fila?.profesional_id) continue;

        if (!serviciosPorId.has(fila.servicio_id)) {
          serviciosPorId.set(fila.servicio_id, {
            id: fila.servicio_id,
            nombre: fila.servicio_nombre,
            duracion: fila.duracion,
            precio: fila.precio,
            orden: fila.orden
          });
        }

        if (!profesionalesPorId.has(fila.profesional_id)) {
          profesionalesPorId.set(fila.profesional_id, {
            id: fila.profesional_id,
            nombre: fila.profesional_nombre
          });
        }

        const relacionKey = `${fila.profesional_id}:${fila.servicio_id}`;
        if (!relacionesVistas.has(relacionKey)) {
          relacionesVistas.add(relacionKey);
          relaciones.push({
            profesional_id: fila.profesional_id,
            servicio_id: fila.servicio_id
          });
        }
      }

      const serviciosCatalogo = Array.from(serviciosPorId.values());
      const profesionalesCatalogo = Array.from(profesionalesPorId.values());

      setServicios(serviciosCatalogo);
      setProfesionales(profesionalesCatalogo);
      setRelacionesServicios(relaciones);
      setServicioId(actual =>
        serviciosCatalogo.some(servicio => servicio.id === actual)
          ? actual
          : serviciosCatalogo[0]?.id || ''
      );
    }).catch(() => {
      if (!activo) return;
      setServicios([]);
      setProfesionales([]);
      setRelacionesServicios([]);
      setServicioId('');
      setCatalogoError('No se pudo cargar el catálogo. Podés reintentar.');
    }).finally(() => {
      if (activo) setCargandoCatalogo(false);
    });

    return () => {
      activo = false;
    };
  }, [versionCatalogo])

  const servicioInfo = servicios.find(s => s.id === servicioId)

  const serviciosDisponibles = servicios.filter(servicio =>
    relacionesServicios.some(relacion =>
      relacion.servicio_id === servicio.id &&
      profesionales.some(
        profesional => profesional.id === relacion.profesional_id
      )
    )
  );

  const profesionalesDisponibles = profesionales.filter(profesional =>
    relacionesServicios.some(relacion =>
      relacion.servicio_id === servicioId &&
      relacion.profesional_id === profesional.id
    )
  );

  const firmaReserva = useCallback(() => JSON.stringify({
    cliente: cliente.trim(),
    telefono: telefono.trim(),
    servicioId,
    fecha,
    hora,
    profesionalId,
    nota: nota.trim()
  }), [cliente, telefono, servicioId, fecha, hora, profesionalId, nota]);

  useEffect(() => {
    if (solicitudActiva.current && solicitudActiva.current.firmaBase !== firmaReserva()) {
      solicitudActiva.current = null;
    }
  }, [firmaReserva]);

  useEffect(() => {
    const requestId = ++disponibilidadRequest.current;
    setHora('');
    setDisponibilidadHoraria([]);

    if (!fecha || !servicioId) {
      setCargandoDisponibilidad(false);
      return;
    }

    setCargandoDisponibilidad(true);

    supabase.rpc('disponibilidad_publica', {
      p_servicio: servicioId,
      p_fecha: fecha,
      p_profesional_id: profesionalId || null
    }).then(({ data, error: disponibilidadError }) => {
      if (requestId !== disponibilidadRequest.current) return;

      if (disponibilidadError) {
        setError('No se pudo consultar la disponibilidad. Podés reintentar.');
        return;
      }

      const porHora = new Map();
      for (const fila of Array.isArray(data) ? data : []) {
        if (!fila?.hora || !fila?.profesional_id) continue;
        const horaFila = String(fila.hora).slice(0, 5);
        const profesionalesDeHora = porHora.get(horaFila) || [];
        if (!profesionalesDeHora.includes(fila.profesional_id)) {
          profesionalesDeHora.push(fila.profesional_id);
        }
        porHora.set(horaFila, profesionalesDeHora.sort());
      }

      setDisponibilidadHoraria(Array.from(porHora, ([hora, profesionalesDeHora]) => ({
        hora,
        disponible: true,
        profesionales: profesionalesDeHora
      })).sort((a, b) => a.hora.localeCompare(b.hora)));
    }).catch(() => {
      if (requestId === disponibilidadRequest.current) {
        setError('No se pudo consultar la disponibilidad. Podés reintentar.');
      }
    }).finally(() => {
      if (requestId === disponibilidadRequest.current) {
        setCargandoDisponibilidad(false);
      }
    });
  }, [fecha, servicioId, profesionalId, versionDisponibilidad]);

  function getDiasDelMes(mes) {
    const año = mes.getFullYear(), m = mes.getMonth()
    const primero = new Date(año, m, 1), ultimo = new Date(año, m+1, 0)
    const dias = []
    for (let i=0; i<primero.getDay(); i++) dias.push(null)
    for (let d=1; d<=ultimo.getDate(); d++) dias.push(new Date(año, m, d))
    return dias
  }

  async function confirmarReserva() {
    if (guardadoEnCurso.current) return;
    setError('')
    if (!cliente.trim() || !telefono.trim() || !hora || !servicioId) {
      setError('Completá todos los campos obligatorios.')
      return
    }
    const resultadoTelefono = normalizarTelefono({ pais: paisTelefono || 'UY', numero: telefono })
    if (!resultadoTelefono.valido) {
      setError(resultadoTelefono.error === 'TELEFONO_REQUERIDO'
        ? 'Ingresá un teléfono.'
        : 'Ingresá un teléfono válido con código de país.')
      return
    }
    if (cargandoDisponibilidad) {
      setError('Esperá a que termine la consulta de disponibilidad.')
      return
    }

    const horarioSeleccionado = disponibilidadHoraria.find(h => h.hora === hora);

 
    if (!horarioSeleccionado?.disponible || horarioSeleccionado.profesionales.length === 0) {
    
      setError("Ese horario ya no está disponible.");
    
      return;
    
    }
    const profesionalAsignada = horarioSeleccionado.profesionales[0];

    const firmaBase = firmaReserva();
    const firmaIntento = JSON.stringify({
      base: firmaBase,
      profesionalReserva: profesionalAsignada
    });
    if (
      !solicitudActiva.current
      || solicitudActiva.current.firma !== firmaIntento
    ) {
      const uuid = globalThis.crypto?.randomUUID?.();
      solicitudActiva.current = {
        id: uuid || `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, '0').slice(-12)}`,
        firmaBase,
        firma: firmaIntento
      };
    }

    guardadoEnCurso.current = true;
    setCargando(true)
    try {
      const { data, error: err } = await supabase.rpc('crear_turno_publico', {
        p_solicitud_id: solicitudActiva.current.id,
        p_cliente: cliente.trim(),
        p_telefono_e164: resultadoTelefono.telefono,
        p_servicio: servicioId,
        p_fecha: fecha,
        p_hora: hora,
        p_profesional_id: profesionalAsignada || null,
        p_nota: nota.trim()
      });

      if (err) {
        const mensaje = String(err.message || '').toLowerCase();
        const codigo = String(err.code || '').toUpperCase();
        const rechazoConfirmado = codigo === 'P1001';
        const conflictoDisponibilidad = mensaje.includes('horario') && mensaje.includes('disponible');
        const datosDisponibilidadObsoletos = conflictoDisponibilidad
          || mensaje.includes('profesional')
          || mensaje.includes('servicio')
          || mensaje.includes('fecha')
          || mensaje.includes('hora');

        if (rechazoConfirmado && datosDisponibilidadObsoletos) {
          solicitudActiva.current = null;
          setError(conflictoDisponibilidad
            ? 'Ese horario ya no está disponible. Actualizamos la disponibilidad; elegí otro horario.'
            : 'La disponibilidad cambió. Actualizamos los horarios; elegí uno nuevo.')
          setHora('')
          setDisponibilidadHoraria([])
          setCargandoDisponibilidad(true)
          setVersionDisponibilidad(version => version + 1)
        } else if (rechazoConfirmado) {
          solicitudActiva.current = null;
          setError('No se pudo confirmar la reserva. Revisá los datos e intentá nuevamente.')
        } else {
          setError('No pudimos confirmar el resultado de la reserva. Podés reintentar sin cambiar los datos.')
        }
        return
      }

      const resultados = Array.isArray(data) ? data : (data ? [data] : []);
      if (resultados.length !== 1 || !resultados[0]?.reserva_id || resultados[0].estado !== 'pendiente') {
        setError('No pudimos confirmar el resultado de la reserva. Podés reintentar sin cambiar los datos.')
        return
      }

      setTelefono(resultadoTelefono.telefono)
      solicitudActiva.current = null;
      setEnviado(true)
    } catch {
      setError('No pudimos confirmar el resultado de la reserva. Podés reintentar sin cambiar los datos.')
    } finally {
      guardadoEnCurso.current = false;
      setCargando(false)
    }
  }

  if (enviado) {
    const primerNombre = cliente.trim().split(/\s+/)[0] || cliente.trim()
    const fechaConfirmacion = parseDate(fecha).toLocaleDateString('es-AR', { weekday:'long', day:'numeric', month:'long' })

    return (
      <Contenedor>
        <div style={confirmacionReserva}>
          <div style={confirmacionCheck} aria-hidden="true">✓</div>
          <h2 style={confirmacionTitulo}>¡Listo, {primerNombre}!</h2>
          <p style={confirmacionIntro}>Recibimos tu solicitud de reserva.</p>

          <div style={confirmacionResumen}>
            <h3 style={confirmacionResumenTitulo}>Tu reserva</h3>
            <div style={confirmacionResumenFilas}>
              <div style={confirmacionResumenFila}><span style={confirmacionResumenLabel}>Servicio</span><strong style={confirmacionResumenValor}>{servicioInfo?.nombre}</strong></div>
              <div style={confirmacionResumenFila}><span style={confirmacionResumenLabel}>Fecha</span><strong style={confirmacionResumenValor}>{fechaConfirmacion}</strong></div>
              <div style={confirmacionResumenFila}><span style={confirmacionResumenLabel}>Hora</span><strong style={confirmacionResumenValor}>{hora}</strong></div>
            </div>
            <span style={confirmacionEstado}>Pendiente de confirmación</span>
          </div>

          <p style={confirmacionMensaje}>Te vamos a contactar por WhatsApp para confirmar tu turno.</p>
          <p style={confirmacionTelefono}>WhatsApp: {telefono}</p>
          <button type="button" onClick={() => { setEnviado(false); setVista('inicio'); setPasoReserva(1) }} style={confirmacionVolver}>
            Volver al inicio
          </button>
        </div>
      </Contenedor>
    )
  }

  if (vista === 'inicio') {
    return (
      <InicioPublico
        avisoWhatsapp={avisoWhatsapp}
        onWhatsapp={() => {
          if (WHATSAPP_TAMY_URL) {
            window.open(WHATSAPP_TAMY_URL, '_blank', 'noopener,noreferrer')
          } else {
            setAvisoWhatsapp(true)
          }
        }}
        onReservar={() => {
          setAvisoWhatsapp(false)
          setPasoReserva(1)
          setVista('reserva')
        }}
      />
    )
  }

  if (cargandoCatalogo || catalogoError || serviciosDisponibles.length === 0) {
    return (
      <Contenedor>
        <div style={{ textAlign:'center', padding:'40px 20px' }}>
          <h2 style={{ color:'#b05080', margin:'0 0 8px' }}>
            {cargandoCatalogo ? 'Cargando servicios...' : 'No hay servicios disponibles'}
          </h2>
          <p style={{ color:'#555', fontSize:14, lineHeight:1.6 }}>
            {catalogoError || 'En este momento no hay servicios disponibles para reservar online.'}
          </p>
          {catalogoError && (
            <button
              type="button"
              onClick={() => setVersionCatalogo(version => version + 1)}
              style={{ padding:'10px 18px', borderRadius:10, border:'none', background:'#b05080', color:'#fff', fontWeight:700, cursor:'pointer' }}
            >
              Reintentar
            </button>
          )}
        </div>
      </Contenedor>
    )
  }

        const servicioSeleccionado = serviciosDisponibles.find(s => s.id === servicioId)
        const profesionalSeleccionada = profesionalId
          ? profesionalesDisponibles.find(p => p.id === profesionalId)
          : null
        const resumenFecha = fecha ? parseDate(fecha).toLocaleDateString('es-AR', { weekday:'long', day:'numeric', month:'long' }) : ''

        return (
          <Contenedor>
            <button
              type="button"
              onClick={() => {
                if (pasoReserva === 1) setVista('inicio')
                else setPasoReserva(paso => paso - 1)
              }}
              style={btnVolver}
            >
              ← {pasoReserva === 1 ? 'Volver a opciones' : 'Volver'}
            </button>

            <div style={reservaEncabezado}>
              <div style={progresoTexto}>Paso {pasoReserva} de 4</div>
              <div style={progresoBarra} aria-hidden="true"><span style={{ ...progresoActivo, width:`${pasoReserva * 25}%` }} /></div>
              <h1 style={reservaTitulo}>
                {pasoReserva === 1 && '¿Qué servicio querés reservar?'}
                {pasoReserva === 2 && '¿Con quién querés atenderte?'}
                {pasoReserva === 3 && 'Elegí día y horario'}
                {pasoReserva === 4 && 'Ya casi está'}
              </h1>
              {pasoReserva === 4 && <p style={reservaSubtitulo}>Dejanos tus datos para completar la reserva.</p>}
            </div>

            {pasoReserva === 1 && (
              <>
                <div style={opcionesPaso}>
                  {serviciosDisponibles.map(servicio => {
                    const seleccionado = servicio.id === servicioId
                    return (
                      <button
                        type="button"
                        key={servicio.id}
                        onClick={() => {
                          setServicioId(servicio.id)
                          setProfesionalId('')
                          setHora('')
                          setDisponibilidadHoraria([])
                          setCargandoDisponibilidad(true)
                          setError('')
                        }}
                        style={{ ...tarjetaServicio, ...(seleccionado ? tarjetaServicioActiva : {}) }}
                        aria-pressed={seleccionado}
                      >
                        {imagenesServicio[servicio.id] && (
                          <img src={imagenesServicio[servicio.id]} alt="" aria-hidden="true" style={tarjetaServicioImagen} />
                        )}
                        <span style={tarjetaServicioContenido}>
                          <span style={tarjetaServicioNombre}>{servicio.nombre}</span>
                          <span style={tarjetaServicioMeta}>{servicio.duracion} min · ${Number(servicio.precio).toLocaleString('es-AR')}</span>
                        </span>
                        {seleccionado && <span style={tarjetaServicioCheck} aria-hidden="true">✓</span>}
                      </button>
                    )
                  })}
                </div>
                <button type="button" onClick={() => { setError(''); setPasoReserva(2) }} disabled={!servicioId} style={botonContinuar}>
                  Continuar
                </button>
              </>
            )}

            {pasoReserva === 2 && (
              <>
                <div style={opcionesPaso}>
                  <button
                    type="button"
                    onClick={() => { setProfesionalId(''); setHora(''); setError('') }}
                    style={{ ...tarjetaProfesional, ...(!profesionalId ? tarjetaProfesionalActiva : {}) }}
                    aria-pressed={!profesionalId}
                  >
                    <span style={avatarProfesionalAutomatico} aria-hidden="true">✨</span>
                    <span style={tarjetaProfesionalContenido}>
                      <span style={tarjetaServicioNombre}>Asignación automática</span>
                      <span style={tarjetaServicioMeta}>Te asignamos la profesional con mejor disponibilidad</span>
                    </span>
                    {!profesionalId && <span style={tarjetaProfesionalCheck} aria-hidden="true">✓</span>}
                  </button>
                  {profesionalesDisponibles.map(profesional => {
                    const seleccionado = profesional.id === profesionalId
                    return (
                      <button
                        type="button"
                        key={profesional.id}
                        onClick={() => { setProfesionalId(profesional.id); setHora(''); setError('') }}
                        style={{ ...tarjetaProfesional, ...(seleccionado ? tarjetaProfesionalActiva : {}) }}
                        aria-pressed={seleccionado}
                      >
                        <span style={avatarProfesional} aria-hidden="true">{profesional.nombre?.trim()?.charAt(0)?.toUpperCase() || '?'}</span>
                        <span style={tarjetaProfesionalContenido}>
                          <span style={tarjetaServicioNombre}>{profesional.nombre}</span>
                          <span style={tarjetaServicioMeta}>Disponible para este servicio</span>
                        </span>
                        {seleccionado && <span style={tarjetaProfesionalCheck} aria-hidden="true">✓</span>}
                      </button>
                    )
                  })}
                </div>
                <button type="button" onClick={() => { setError(''); setPasoReserva(3) }} disabled={!servicioId} style={botonContinuar}>
                  Continuar
                </button>
              </>
            )}

            {pasoReserva === 3 && (
              <>
                <Campo label="Día *" labelStyle={etiquetaPaso3}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                    <button type="button" onClick={() => setMesActual(new Date(mesActual.getFullYear(), mesActual.getMonth()-1, 1))} style={btnNav}>‹</button>
                    <span style={{ fontWeight:700, color:'#7d354f', fontSize:14 }}>{MESES[mesActual.getMonth()]} {mesActual.getFullYear()}</span>
                    <button type="button" onClick={() => setMesActual(new Date(mesActual.getFullYear(), mesActual.getMonth()+1, 1))} style={btnNav}>›</button>
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(7, 1fr)', gap:3, marginBottom:3 }}>
                    {DIAS_SEMANA.map(d => <div key={d} style={{ textAlign:'center', fontSize:11, fontWeight:700, color:'#7d354f' }}>{d}</div>)}
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(7, 1fr)', gap:3 }}>
                    {getDiasDelMes(mesActual).map((dia, i) => {
                      if (!dia) return <div key={i} />
                      const fStr = formatDate(dia)
                      const pasado = fStr < hoy
                      const sel = fStr === fecha
                      return (
                        <button type="button" key={i} disabled={pasado} onClick={() => { setFecha(fStr); setHora(''); setDisponibilidadHoraria([]); setCargandoDisponibilidad(true); setError('') }}
                          style={{ padding:'6px 0', borderRadius:8, border:'none', cursor: pasado ? 'default':'pointer', background: sel ? '#7d354f' : pasado ? '#f7f3f5' : '#fdf6f8', color: sel ? '#fff' : pasado ? '#c9bdc1' : '#2d1f27', fontWeight:600, fontSize:13 }}>
                          {dia.getDate()}
                        </button>
                      )
                    })}
                  </div>
                </Campo>

                <Campo label="Horario *" labelStyle={etiquetaPaso3}>
                  {cargandoDisponibilidad ? (
                    <div style={estadoPaso}>Consultando disponibilidad...</div>
                  ) : disponibilidadHoraria.length === 0 ? (
                    <div style={estadoPaso}>No hay horarios disponibles para esta selección.</div>
                  ) : (
                    <div style={horariosGrid}>
                      {disponibilidadHoraria.map(item => {
                        const sel = hora === item.hora
                        return (
                          <button type="button" key={item.hora} onClick={() => setHora(item.hora)} style={{ ...chipHorario, ...(sel ? chipHorarioActivo : {}) }} aria-pressed={sel}>
                            {item.hora}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </Campo>
                {error && <div style={errorPaso}>⚠️ {error}</div>}
                <button type="button" onClick={() => { setError(''); setPasoReserva(4) }} disabled={!fecha || !hora || cargandoDisponibilidad} style={botonContinuar}>
                  Continuar
                </button>
              </>
            )}

            {pasoReserva === 4 && (
              <>
                <div style={resumenReserva}>
                  <h2 style={resumenReservaTitulo}>Tu reserva</h2>
                  <div style={resumenReservaFilas}>
                    <div style={resumenReservaFila}><span style={resumenReservaLabel}>Servicio</span><strong style={resumenReservaValor}>{servicioSeleccionado?.nombre}</strong></div>
                    <div style={resumenReservaFila}><span style={resumenReservaLabel}>Profesional</span><strong style={resumenReservaValor}>{profesionalSeleccionada?.nombre || 'Asignación automática'}</strong></div>
                    <div style={resumenReservaFila}><span style={resumenReservaLabel}>Fecha</span><strong style={resumenReservaValor}>{resumenFecha}</strong></div>
                    <div style={resumenReservaFila}><span style={resumenReservaLabel}>Hora</span><strong style={resumenReservaValor}>{hora}</strong></div>
                    <div style={resumenReservaFila}><span style={resumenReservaLabel}>Total</span><strong style={resumenReservaValor}>${Number(servicioSeleccionado?.precio || 0).toLocaleString('es-AR')}</strong></div>
                  </div>
                </div>
                <Campo label="Tu nombre *">
                  <input value={cliente} onChange={e => setCliente(e.target.value)} placeholder="Ej: Laura Pérez" style={inputStyle} />
                </Campo>
                <div className="reserva-whatsapp-compacto" style={campoWhatsappPaso4}>
                  <style>{whatsappCompactCss}</style>
                  <CampoTelefono pais={paisTelefono} numero={telefono} onChange={({ pais, numero }) => { setPaisTelefono(pais); setTelefono(numero) }} requerido disabled={cargando} label="Tu WhatsApp" />
                </div>
                <Campo label="Nota (opcional)">
                  <textarea value={nota} onChange={e => setNota(e.target.value)} rows={2} placeholder="Alguna preferencia o diseño en mente..." style={{ ...inputStyle, resize:'vertical' }} />
                </Campo>
                {error && <div style={errorPaso}>⚠️ {error}</div>}
                <button type="button" onClick={confirmarReserva} disabled={cargando} style={{ ...botonContinuar, opacity:cargando ? .7 : 1 }}>
                  {cargando ? 'Reservando...' : 'Reservar turno'}
                </button>
                <p style={{ textAlign:'center', fontSize:12, color:'#806d76', lineHeight:1.45, margin:'12px 4px 0' }}>Tu turno queda pendiente hasta que lo confirmemos por WhatsApp.</p>
              </>
            )}
          </Contenedor>
        )
      }

function InicioPublico({ avisoWhatsapp, onWhatsapp, onReservar }) {
  return (
    <Contenedor amplio>
      <div style={publicHeader}>
        <img src={logo} alt="Tamy Ayelén" style={publicLogo} />
        <p style={heroKicker}>Belleza, detalle y atención pensada para vos</p>
        <h1 style={heroTitle}>Elegí cómo querés vivir tu próxima visita</h1>
      </div>

      <div style={opcionesGrid}>
        <section style={opcionCard}>
          <img src={cabelloTamy} alt="" aria-hidden="true" style={tarjetaFotoCabello} />
          <div style={tarjetaOverlay} />
          <div style={tarjetaContenido}>
            <h2 style={opcionTituloClaro}>Cabello con Tamy</h2>
            <p style={opcionTextoClaro}>
              Cortes, color, tratamientos y más. Coordinamos tu visita de forma
              personalizada.
            </p>
            <button type="button" onClick={onWhatsapp} style={botonImagenClaro}>
              Consultar por WhatsApp <span aria-hidden="true">↗</span>
            </button>
            {avisoWhatsapp && (
              <p style={avisoContactoClaro}>
                Estamos preparando el contacto directo de Tamy. Por ahora, la
                consulta por WhatsApp estará disponible próximamente.
              </p>
            )}
          </div>
        </section>

        <section style={opcionCard}>
          <img src={unasPestanas} alt="" aria-hidden="true" style={tarjetaFotoUnas} />
          <div style={tarjetaOverlay} />
          <div style={tarjetaContenido}>
            <h2 style={opcionTituloClaro}>Uñas &amp; Pestañas</h2>
            <p style={opcionTextoClaro}>
              Manicura, esmaltado, diseño, extensiones y servicio de pestañas.
            </p>
            <button type="button" onClick={onReservar} style={botonImagenClaro}>
              Reservar online <span aria-hidden="true">→</span>
            </button>
          </div>
        </section>
      </div>
    </Contenedor>
  )
}

function Contenedor({ children, amplio = false }) {
  return (
    <div style={{ minHeight:'100vh', background:'linear-gradient(145deg, #fff8fb 0%, #fdf6f8 48%, #f9edf4 100%)', fontFamily:"'Segoe UI', sans-serif", display:'flex', justifyContent:'center', alignItems: amplio ? 'center' : 'flex-start', padding: amplio ? '28px 16px' : '24px 16px' }}>
      <div style={{ position:'relative', overflow:'hidden', width:'100%', maxWidth: amplio ? 860 : 520, background:'#fff', borderRadius:28, border:'1px solid #f1dce7', padding: amplio ? 'clamp(20px, 4vw, 42px) clamp(18px, 5vw, 56px)' : 24, boxShadow:'0 18px 55px rgba(139, 63, 99, .10)', height:'fit-content' }}>
        {children}
      </div>
    </div>
  )
}
function Campo({ label, children, labelStyle }) {
  return (
    <div style={{ marginBottom:16 }}>
      <label style={{ display:'block', fontSize:12, fontWeight:700, color:'#b05080', marginBottom:5, ...labelStyle }}>{label}</label>
      {children}
    </div>
  )
}

const confirmacionReserva = { textAlign:'center', padding:'30px 18px 24px' }
const confirmacionCheck = { width:58, height:58, display:'grid', placeItems:'center', margin:'0 auto 16px', borderRadius:'50%', background:'#f5e4ea', color:'#7d354f', fontSize:30, fontWeight:700 }
const confirmacionTitulo = { margin:'0 0 8px', color:'#3c202b', fontFamily:'Georgia, serif', fontSize:'clamp(28px, 7vw, 38px)', lineHeight:1.1, fontWeight:500 }
const confirmacionIntro = { margin:'0 0 22px', color:'#76656b', fontSize:14, lineHeight:1.5 }
const confirmacionResumen = { padding:'16px 17px', margin:'0 auto 20px', borderRadius:18, border:'1px solid #efd8e2', background:'#fdf5f7', textAlign:'left', color:'#3c202b' }
const confirmacionResumenTitulo = { margin:'0 0 12px', color:'#7d354f', fontFamily:'Georgia, serif', fontSize:18, fontWeight:600 }
const confirmacionResumenFilas = { display:'grid', gap:8 }
const confirmacionResumenFila = { display:'flex', alignItems:'baseline', justifyContent:'space-between', gap:16, borderBottom:'1px solid rgba(125,53,79,.10)', paddingBottom:6 }
const confirmacionResumenLabel = { color:'#977685', fontSize:12, fontWeight:700 }
const confirmacionResumenValor = { color:'#3c202b', fontSize:13, fontWeight:700, textAlign:'right' }
const confirmacionEstado = { display:'inline-block', marginTop:14, padding:'6px 11px', borderRadius:999, background:'#f3e2e9', color:'#7d354f', fontSize:12, fontWeight:800 }
const confirmacionMensaje = { margin:'0 auto 5px', color:'#5f4a53', fontSize:14, lineHeight:1.5 }
const confirmacionTelefono = { margin:'0 0 22px', color:'#987e88', fontSize:12 }
const confirmacionVolver = { width:'100%', padding:'12px 16px', borderRadius:999, border:'1px solid #7d354f', background:'#fffaf8', color:'#7d354f', fontWeight:800, fontSize:14, cursor:'pointer' }
const reservaEncabezado = { textAlign:'center', marginBottom:18 }
const progresoTexto = { color:'#7d354f', fontSize:11, fontWeight:800, letterSpacing:1.2, textTransform:'uppercase', marginBottom:7 }
const progresoBarra = { height:3, borderRadius:99, background:'#f1dce7', overflow:'hidden', margin:'0 auto 20px', maxWidth:260 }
const progresoActivo = { display:'block', height:'100%', background:'#7d354f', borderRadius:99, transition:'width .2s ease' }
const reservaTitulo = { margin:'0', color:'#3c202b', fontFamily:'Georgia, serif', fontSize:'clamp(27px, 6vw, 36px)', lineHeight:1.08, fontWeight:500 }
const etiquetaPaso3 = { color:'#8d5368', fontSize:12, fontWeight:700 }
const reservaSubtitulo = { margin:'8px 0 0', color:'#76656b', fontSize:14, lineHeight:1.5 }
const opcionesPaso = { display:'grid', gap:10, marginBottom:18 }
const tarjetaServicio = { width:'100%', minHeight:86, display:'flex', alignItems:'stretch', gap:13, padding:0, borderRadius:16, border:'1px solid #ead4df', background:'#fffaf8', color:'#3c202b', textAlign:'left', cursor:'pointer', overflow:'hidden', position:'relative' }
const tarjetaServicioActiva = { border:'2px solid #7d354f', background:'#fdf1f4' }
const tarjetaServicioImagen = { width:88, minWidth:88, height:86, objectFit:'cover', display:'block' }
const tarjetaServicioContenido = { display:'flex', flexDirection:'column', justifyContent:'center', alignItems:'flex-start', gap:4, padding:'8px 34px 8px 0', minWidth:0 }
const tarjetaServicioCheck = { position:'absolute', right:13, top:'50%', transform:'translateY(-50%)', color:'#7d354f', fontSize:18, fontWeight:800 }
const tarjetaProfesional = { width:'100%', minHeight:72, display:'flex', alignItems:'center', gap:13, padding:'10px 14px', borderRadius:16, border:'1px solid #ead4df', background:'#fffaf8', color:'#3c202b', textAlign:'left', cursor:'pointer', position:'relative', boxSizing:'border-box' }
const tarjetaProfesionalActiva = { border:'2px solid #7d354f', background:'#fdf1f4', padding:'9px 13px' }
const tarjetaProfesionalContenido = { display:'flex', flexDirection:'column', justifyContent:'center', alignItems:'flex-start', gap:4, minWidth:0, paddingRight:28 }
const avatarProfesional = { width:50, height:50, minWidth:50, display:'grid', placeItems:'center', borderRadius:'50%', background:'#f5e4ea', color:'#7d354f', fontFamily:'Georgia, serif', fontSize:20, fontWeight:700 }
const avatarProfesionalAutomatico = { ...avatarProfesional, fontFamily:'inherit', fontSize:19 }
const tarjetaProfesionalCheck = { position:'absolute', right:14, top:'50%', transform:'translateY(-50%)', color:'#7d354f', fontSize:18, fontWeight:800 }
const tarjetaServicioNombre = { display:'block', maxWidth:'100%', fontFamily:'Georgia, serif', fontSize:'clamp(15px, 4.2vw, 18px)', lineHeight:1.16, fontWeight:600 }
const tarjetaServicioMeta = { display:'block', color:'#76656b', fontSize:13, lineHeight:1.3 }
const botonContinuar = { width:'100%', padding:'13px 16px', borderRadius:999, border:'none', background:'#7d354f', color:'#fffaf6', fontWeight:800, fontSize:15, cursor:'pointer' }
const horariosGrid = { display:'grid', gridTemplateColumns:'repeat(3, minmax(0, 1fr))', gap:8 }
const chipHorario = { padding:'10px 8px', borderRadius:12, border:'1px solid #ead4df', background:'#fffaf8', color:'#3c202b', fontWeight:700, fontSize:14, cursor:'pointer' }
const chipHorarioActivo = { borderColor:'#7d354f', background:'#f8e8ee', color:'#64283f', fontWeight:800 }
const estadoPaso = { color:'#76656b', fontSize:13, lineHeight:1.5, padding:'8px 0' }
const errorPaso = { color:'#c0392b', fontSize:13, fontWeight:600, marginBottom:14 }
const resumenReserva = { padding:'16px 17px', marginBottom:20, borderRadius:18, border:'1px solid #efd8e2', background:'#fdf5f7', color:'#3c202b' }
const resumenReservaTitulo = { margin:'0 0 12px', color:'#7d354f', fontFamily:'Georgia, serif', fontSize:18, fontWeight:600 }
const resumenReservaFilas = { display:'grid', gap:8 }
const resumenReservaFila = { display:'flex', alignItems:'baseline', justifyContent:'space-between', gap:16, borderBottom:'1px solid rgba(125,53,79,.10)', paddingBottom:6 }
const resumenReservaLabel = { color:'#977685', fontSize:12, fontWeight:700 }
const resumenReservaValor = { color:'#3c202b', fontSize:13, fontWeight:700, textAlign:'right' }
const campoWhatsappPaso4 = { marginBottom:18, padding:'8px 13px', borderRadius:15, border:'1px solid #efd8e2', background:'#fffaf8' }
const whatsappCompactCss = '.reserva-whatsapp-compacto > div > div { gap: 4px !important; }'
const inputStyle = { width:'100%', padding:'10px 14px', borderRadius:10, border:'2px solid #f0d9e8', fontSize:14, outline:'none', boxSizing:'border-box', background:'#fff' }
const btnNav = { background:'#fce8f3', border:'none', borderRadius:8, width:28, height:28, fontSize:16, cursor:'pointer', color:'#b05080', fontWeight:700 }
const btnVolver = { background:'transparent', border:'none', color:'#b05080', padding:0, marginBottom:18, fontSize:13, fontWeight:700, cursor:'pointer' }
const publicHeader = { position:'relative', textAlign:'center', marginBottom:'clamp(2px, 1vw, 8px)' }
const publicLogo = { width:'clamp(112px, 30vw, 150px)', margin:'0 auto clamp(4px, 1vw, 8px)' }
const heroKicker = { color:'#7d354f', fontSize:'clamp(10px, 2.5vw, 11px)', lineHeight:1.2, fontWeight:800, letterSpacing:1.8, margin:'0 0 clamp(7px, 1.8vw, 12px)', textTransform:'uppercase' }
const heroTitle = { color:'#3c202b', fontFamily:'Georgia, serif', fontSize:'clamp(27px, 5vw, 46px)', lineHeight:1.04, margin:'0 auto clamp(10px, 2vw, 14px)', maxWidth:600, fontWeight:500, letterSpacing:'-.02em' }
const opcionesGrid = { display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap:18, position:'relative' }
const opcionCard = { position:'relative', overflow:'hidden', borderRadius:24, padding:'26px 24px', minHeight:320, display:'flex', flexDirection:'column', alignItems:'flex-start', boxSizing:'border-box', isolation:'isolate', backgroundColor:'#7d354f' }
const tarjetaFotoBase = { position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover', zIndex:0 }
const tarjetaFotoCabello = { ...tarjetaFotoBase, objectPosition:'60% 56%' }
const tarjetaFotoUnas = { ...tarjetaFotoBase, objectPosition:'60% 48%' }
const tarjetaOverlay = { position:'absolute', inset:0, zIndex:1, background:'linear-gradient(180deg, rgba(0,0,0,0) 46%, rgba(0,0,0,.08) 72%, rgba(0,0,0,.37) 100%)' }
const tarjetaContenido = { position:'relative', zIndex:2, marginTop:'auto', maxWidth:360 }
const opcionTituloClaro = { color:'#fffaf6', fontFamily:'Georgia, serif', fontSize:'clamp(27px, 4vw, 34px)', fontWeight:500, lineHeight:1.08, margin:'0 0 11px', textShadow:'0 1px 3px rgba(0,0,0,.35)' }
const opcionTextoClaro = { color:'#fff4ef', fontSize:14, fontWeight:500, lineHeight:1.6, margin:'0 0 22px', maxWidth:330, textShadow:'0 1px 3px rgba(0,0,0,.42)' }
const botonImagenClaro = { border:'1px solid rgba(125,53,79,.96)', borderRadius:999, padding:'12px 17px', background:'#7d354f', color:'#fffaf6', fontWeight:800, fontSize:14, cursor:'pointer' }
const avisoContactoClaro = { color:'#fff4ef', fontSize:12, lineHeight:1.5, margin:'14px 0 0', textShadow:'0 1px 3px rgba(0,0,0,.35)' }
