import logo from './assets/logo.png'
import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from './supabaseClient'
import { DIAS_SEMANA, MESES, formatDate, parseDate } from './helpers'
import CampoTelefono from "./components/CampoTelefono";
import { normalizarTelefono } from "./utils/telefonos";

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
  const [enviado, setEnviado] = useState(false)
  const [error, setError] = useState('')
  const [relacionesServicios, setRelacionesServicios] = useState([]);
  const guardadoEnCurso = useRef(false);
  const solicitudActiva = useRef(null);
  const disponibilidadRequest = useRef(0);
  

  const hoy = formatDate(new Date())

  useEffect(() => {
    supabase.from('servicios').select('id,nombre,duracion,precio,activo,orden').eq('activo', true).order('orden')
      .then(({ data }) => {
        setServicios(data || [])
        if (data && data[0]) setServicioId(data[0].id)
      })
  
    // NUEVO ↓↓↓
    supabase
      .from('profesionales')
      .select('id,nombre,activa,reservable_publicamente')
      .eq('activa', true)
      .eq('reservable_publicamente', true)
      .order('nombre')
      .then(({ data }) => {
        setProfesionales(data || [])
      })

          supabase
      .from("profesionales_servicios")
      .select("profesional_id,servicio_id")
      .then(({ data }) => {
        setRelacionesServicios(data || []);
      });

  }, [])

  const servicioInfo = servicios.find(s => s.id === servicioId)

  const serviciosDisponibles = servicios.filter(servicio =>
    relacionesServicios.some(relacion =>
      relacion.servicio_id === servicio.id &&
      profesionales.some(
        profesional =>
          profesional.id === relacion.profesional_id &&
          profesional.activa
      )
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
    return (
      <Contenedor>
        <div style={{ textAlign:'center', padding:'40px 20px' }}>
          <div style={{ fontSize:48, marginBottom:12 }}>✅</div>
          <h2 style={{ color:'#b05080', margin:'0 0 8px' }}>¡Listo, {cliente}!</h2>
          <p style={{ color:'#555', fontSize:14, lineHeight:1.6 }}>
            Tu turno para <strong>{servicioInfo?.nombre}</strong> el {parseDate(fecha).toLocaleDateString('es-AR',{weekday:'long',day:'numeric',month:'long'})} a las <strong>{hora}</strong> quedó <strong>pendiente de confirmación</strong>.
            <br/><br/>
            Nos vamos a contactar por WhatsApp al <strong>{telefono}</strong> para confirmarlo. ¡Gracias! 🌸
          </p>
        </div>
      </Contenedor>
    )
  }

        return (
          <Contenedor>
            <div style={{ textAlign:'center', marginBottom: 20 }}>
            <img
        src={logo}
        alt="Tamy Ayelen"
        style={{
          width: 150,
          marginBottom: 12
        }}
      />

        <h1 style={{ margin:'4px 0 2px', fontSize: 22, color:'#b05080' }}>Reservá tu turno</h1>
        <p style={{ margin:0, fontSize:13, color:'#888' }}>Elegí servicio, día y horario</p>
      </div>

      {/* Servicio */}
      <Campo label="Servicio *">
        <select value={servicioId} onChange={e => { setServicioId(e.target.value); setHora(''); setDisponibilidadHoraria([]); setCargandoDisponibilidad(true); setError('') }} style={inputStyle}>
        {serviciosDisponibles.map(s => (
  <option key={s.id} value={s.id}>
    {s.nombre} · {s.duracion} min · ${Number(s.precio).toLocaleString('es-AR')}
  </option>
))}
        </select>
      </Campo>
      <Campo label="Profesional">
          <select
            value={profesionalId}
            onChange={e => {
              setProfesionalId(e.target.value);
              setHora("");
              setDisponibilidadHoraria([]);
              setCargandoDisponibilidad(true);
              setError('');
            }}
            style={inputStyle}
          >
            <option value="">
              ✨ Asignación automática (recomendado)
            </option>

            {profesionales.map(p => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </Campo>

      {/* Mini calendario */}
      <Campo label="Día *">
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
          <button onClick={() => setMesActual(new Date(mesActual.getFullYear(), mesActual.getMonth()-1, 1))} style={btnNav}>‹</button>
          <span style={{ fontWeight:700, color:'#b05080', fontSize:14 }}>{MESES[mesActual.getMonth()]} {mesActual.getFullYear()}</span>
          <button onClick={() => setMesActual(new Date(mesActual.getFullYear(), mesActual.getMonth()+1, 1))} style={btnNav}>›</button>
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(7, 1fr)', gap:3, marginBottom:3 }}>
          {DIAS_SEMANA.map(d => <div key={d} style={{ textAlign:'center', fontSize:11, fontWeight:700, color:'#b05080' }}>{d}</div>)}
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(7, 1fr)', gap:3 }}>
          {getDiasDelMes(mesActual).map((dia, i) => {
            if (!dia) return <div key={i} />
            const fStr = formatDate(dia)
            const pasado = fStr < hoy
            const sel = fStr === fecha
            return (
              <button key={i} disabled={pasado} onClick={() => { setFecha(fStr); setHora(''); setDisponibilidadHoraria([]); setCargandoDisponibilidad(true); setError('') }}
                style={{ padding:'6px 0', borderRadius:8, border:'none', cursor: pasado ? 'default':'pointer',
                  background: sel ? '#b05080' : pasado ? '#f5f5f5' : '#fdf6f8',
                  color: sel ? '#fff' : pasado ? '#ccc' : '#2d1f27', fontWeight:600, fontSize:13 }}>
                {dia.getDate()}
              </button>
            )
          })}
        </div>
      </Campo>

      {/* Horarios */}
      <Campo label="Horario *">
        {cargandoDisponibilidad ? (
          <div style={{ color:'#888', fontSize:13 }}>Consultando disponibilidad...</div>
        ) : disponibilidadHoraria.length === 0 ? (
          <div style={{ color:'#888', fontSize:13 }}>No hay horarios disponibles para esta selección.</div>
        ) : (
          <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
            {disponibilidadHoraria.map(item => {
              const sel = hora === item.hora;
              return (
                <button
                  key={item.hora}
                  onClick={() => setHora(item.hora)}
                  title="Horario disponible"
                  style={{
                    padding:'7px 11px',
                    borderRadius:10,
                    border: sel ? '2px solid #b05080' : '2px solid #f0d9e8',
                    background: sel ? '#b05080' : '#fff',
                    color: sel ? '#fff' : '#2d1f27',
                    fontWeight:600,
                    fontSize:13,
                    cursor:'pointer'
                  }}
                >
                  {item.hora}
                </button>
              );
            })}
          </div>
        )}
      </Campo>

      <Campo label="Tu nombre *">
        <input value={cliente} onChange={e => setCliente(e.target.value)} placeholder="Ej: Laura Pérez" style={inputStyle} />
      </Campo>

      <CampoTelefono
        pais={paisTelefono}
        numero={telefono}
        onChange={({ pais, numero }) => {
          setPaisTelefono(pais)
          setTelefono(numero)
        }}
        requerido
        disabled={cargando}
        label="Tu WhatsApp"
      />

      <Campo label="Nota (opcional)">
        <textarea value={nota} onChange={e => setNota(e.target.value)} rows={2} placeholder="Alguna preferencia o diseño en mente..." style={{...inputStyle, resize:'vertical'}} />
      </Campo>

      {error && <div style={{ color:'#c0392b', fontSize:13, fontWeight:600, marginBottom:14 }}>⚠️ {error}</div>}

      <button onClick={confirmarReserva} disabled={cargando}
        style={{ width:'100%', padding:13, borderRadius:14, border:'none', background:'#b05080', color:'#fff',
          fontWeight:700, fontSize:15, cursor: cargando ? 'default' : 'pointer', opacity: cargando ? 0.7 : 1 }}>
        {cargando ? 'Reservando...' : 'Reservar turno'}
      </button>
      <p style={{ textAlign:'center', fontSize:12, color:'#aaa', marginTop:10 }}>
        Tu turno queda pendiente hasta que lo confirmemos por WhatsApp.
      </p>
    </Contenedor>
  )
}

function Contenedor({ children }) {
  return (
    <div style={{ minHeight:'100vh', background:'#fdf6f8', fontFamily:"'Segoe UI', sans-serif", display:'flex', justifyContent:'center', padding:'24px 16px' }}>
      <div style={{ width:'100%', maxWidth:420, background:'#fff', borderRadius:20, border:'2px solid #f0d9e8', padding:24, height:'fit-content' }}>
        {children}
      </div>
    </div>
  )
}
function Campo({ label, children }) {
  return (
    <div style={{ marginBottom:16 }}>
      <label style={{ display:'block', fontSize:12, fontWeight:700, color:'#b05080', marginBottom:5 }}>{label}</label>
      {children}
    </div>
  )
}

const inputStyle = { width:'100%', padding:'10px 14px', borderRadius:10, border:'2px solid #f0d9e8', fontSize:14, outline:'none', boxSizing:'border-box', background:'#fff' }
const btnNav = { background:'#fce8f3', border:'none', borderRadius:8, width:28, height:28, fontSize:16, cursor:'pointer', color:'#b05080', fontWeight:700 }
