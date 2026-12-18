import { inicioPanel, destinoCambioModo } from './utils/navegacionPanel'
import logo from './assets/logo.png'
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from './supabaseClient'
import { normalizarTelefono } from './utils/telefonos'
import Calendario from "./components/Calendario"
import ListadoTurnos from "./components/ListadoTurnos"
import NuevoTurno from "./components/NuevoTurno"
import DetalleTurno from "./components/DetalleTurno"
import Recordatorios from "./components/Recordatorios"
import Header from './components/Header'
import Profesionales from './components/Profesionales'
import { ejecutarMDI } from "./motores/MDI";
import Liquidaciones from "./components/Liquidaciones";
import Disponibilidad from "./components/Disponibilidad";
import { useUsuario } from "./context/UsuarioContext";
import Rendiciones from "./components/Rendiciones";
import Servicios from "./components/Servicios";
import AtencionEspontanea from "./components/AtencionEspontanea";
import Dashboard from "./components/Dashboard";
import Clientes from "./components/Clientes";
import ProductosVentas from "./components/ProductosVentas";
import TinturasTamara from "./components/TinturasTamara";
import AgendaTamara from "./components/AgendaTamara";
import ServiciosTamara from "./components/ServiciosTamara";
import ClientesTamara from "./components/ClientesTamara";
import DashboardTamara from "./components/DashboardTamara";
import GastosTamara from "./components/GastosTamara";
import GastosSalon from "./components/GastosSalon";

import {
  HORARIOS, DIAS_SEMANA, MESES, formatDate, parseDate, addDays, horaAMinutos,
  generarMensajeWA, abrirWhatsApp, estadoColor, estadoLabel,
} from './helpers'


export default function PanelInterno() {
  const { usuario } = useUsuario();
  const [modo, setModo] = useState('mi-espacio')
  const [vista, setVista] = useState(() => inicioPanel(usuario?.rol))
  const [servicios, setServicios] = useState([])
  const [turnos, setTurnos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [fechaSeleccionada, setFechaSeleccionada] = useState(formatDate(new Date()))
  const [mesActual, setMesActual] = useState(new Date())
  const [turnoSeleccionado, setTurnoSeleccionado] = useState(null)
  const [form, setForm] = useState({ cliente_id: null, cliente:'', pais_telefono:'UY', telefono:'', servicio:'',profesional_id:'', fecha: formatDate(new Date()), hora:'10:00', nota:'' })
  const [guardandoTurno, setGuardandoTurno] = useState(false)
  const guardadoTurnoEnCurso = useRef(false)
  const [filtroEstado, setFiltroEstado] = useState('todos')
  const [busqueda, setBusqueda] = useState('')
  const [msgPreview, setMsgPreview] = useState(null)
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [profesionales, setProfesionales] = useState([]);
  const [relacionesServicios, setRelacionesServicios] = useState([]);
  const [licencias, setLicencias] = useState([]);
  const [esMovil, setEsMovil] = useState(() => window.innerWidth < 768)
  useEffect(() => {
    const actualizarEsMovil = () => setEsMovil(window.innerWidth < 768)
    window.addEventListener('resize', actualizarEsMovil)
    return () => window.removeEventListener('resize', actualizarEsMovil)
  }, [])
  const [profesionalSeleccionada, setProfesionalSeleccionada] = useState("todas");
  const hoy = formatDate(new Date())
  const manana = addDays(hoy, 1)
  const esDuenoActual = usuario?.rol === "dueno";
  const esProfesionalActual = usuario?.rol === "profesional";

  function cambiarModo(nuevoModo) {
    if (!esDuenoActual || !['mi-espacio', 'administracion'].includes(nuevoModo)) return;
    setModo(nuevoModo);
    setVista(actual => destinoCambioModo(actual, nuevoModo));
    setTurnoSeleccionado(null);
    setMsgPreview(null);
  }

  const turnosVisibles = useMemo(() => {

    if (!usuario) return [];
  
    if (usuario.rol === "dueno") {
      return turnos;
    }
  
    if (usuario.rol === "profesional") {
      return turnos.filter(
        t => t.profesional_id === usuario.profesional_id
      );
    }
  
    return [];
  
  }, [turnos, usuario]);

  const cargarTodo = useCallback(async () => {
    setCargando(true)
    let consultaTurnos = supabase
    .from("turnos")
    .select("*");

if (usuario?.rol === "profesional") {

    consultaTurnos = consultaTurnos.eq(
        "profesional_id",
        usuario.profesional_id
    );

}

consultaTurnos = consultaTurnos
    .order("fecha")
    .order("hora");
    const [
      { data: s },
      { data: t },
      { data: p },
      { data: ps },
      { data: l }
    ] = await Promise.all([
      supabase
        .from("servicios")
        .select("*")
        .order("orden"),
    
        consultaTurnos,
    
      supabase
        .from("profesionales")
        .select("*")
        .eq("activa", true)
        .order("nombre"),
    
      supabase
        .from("profesionales_servicios")
        .select("*"),

      supabase
        .from("licencias_profesionales")
        .select("*")
    ])
    setServicios(s || [])
    setTurnos((t || []).map(x => ({ ...x, hora: x.hora.slice(0,5) })))
    setProfesionales(p || [])
    setRelacionesServicios(ps || [])
    setLicencias(l || []);
    if (s && s[0] && !form.servicio) setForm(f => ({ ...f, servicio: s[0].id }))
    setCargando(false)
  }, []) // eslint-disable-line

  useEffect(() => { cargarTodo() }, [cargarTodo])

  // Suscripción en tiempo real: si otra persona del salón agenda algo, se actualiza solo
  useEffect(() => {
    const canal = supabase.channel('turnos-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'turnos' }, () => cargarTodo())
      .subscribe()
    return () => supabase.removeChannel(canal)
  }, [cargarTodo])

  const servicioInfo = (id) => servicios.find(s => s.id === id)
  const turnosManana = useMemo(
    () => turnosVisibles.filter(
      t => t.fecha === manana && t.estado !== "cancelado"
    ),
    [turnosVisibles, manana]
  );

  function getDiasDelMes(mes) {
    const año = mes.getFullYear(), m = mes.getMonth()
    const primero = new Date(año, m, 1), ultimo = new Date(año, m+1, 0)
    const dias = []
    for (let i=0; i<primero.getDay(); i++) dias.push(null)
    for (let d=1; d<=ultimo.getDate(); d++) dias.push(new Date(año, m, d))
    return dias
  }

  function turnoQueChoca(fecha, hora, servicioId, ignorarId) {
    const s = servicioInfo(servicioId)
    const inicioNuevo = horaAMinutos(hora)
    const finNuevo = inicioNuevo + (s?.duracion || 0)
    return turnos.find(t => {
      if (t.id === ignorarId) return false
      if (t.fecha !== fecha) return false
      if (t.estado === 'cancelado') return false
      const sOtro = servicioInfo(t.servicio)
      const inicioOtro = horaAMinutos(t.hora)
      const finOtro = inicioOtro + (sOtro?.duracion || 0)
      return inicioNuevo < finOtro && inicioOtro < finNuevo
    })
  }

  async function agregarTurno() {
    if (guardadoTurnoEnCurso.current) return;

    if (!form.cliente?.trim()) {
      alert("Ingresá el nombre de la clienta.");
      return;
    }
    
    if (!form.telefono?.trim()) {
      alert("Ingresá el teléfono / WhatsApp de la clienta.");
      return;
    }

    let telefono = form.telefono;
    let telefonoNormalizado = null;
    if (!form.cliente_id) {
      const resultado = normalizarTelefono({
        pais: form.pais_telefono || "UY",
        numero: form.telefono
      });
      if (!resultado.valido) {
        alert("El teléfono no es válido. Revisá el número y el país seleccionado.");
        return;
      }
      telefono = resultado.telefono;
      telefonoNormalizado = resultado.telefono_normalizado;
    }
    
    if (!form.fecha) {
      alert("Seleccioná una fecha.");
      return;
    }
    
    if (!form.servicio) {
      alert("Seleccioná un servicio.");
      return;
    }
    
    if (!form.hora) {
      alert("Seleccioná un horario.");
      return;
    }
  
    let profesionalId = form.profesional_id;
  
    // ==========================================
    // CONSULTAR AL MDI
    // ==========================================
  

    const resultadoMDI = ejecutarMDI({

      servicioId: form.servicio,

      profesionalId: form.profesional_id,
  
      fecha: form.fecha,
  
      hora: form.hora,
  
      profesionales,
  
      relaciones: relacionesServicios,
  
      turnos,
  
      servicios,

      licencias
  
  });
  
  
  if (!resultadoMDI.disponible) {

    alert(resultadoMDI.motivoDisponibilidad || resultadoMDI.motivo);

    return;

}
  
  if (!profesionalId) {

    profesionalId = resultadoMDI.profesional.id;

    if (!resultadoMDI.disponible) {

      alert(resultadoMDI.motivoDisponibilidad || resultadoMDI.motivo);

        return;

    }

    profesionalId = resultadoMDI.profesional.id;

}
  

    // La disponibilidad ya fue validada por el MDI
// if (turnoQueChoca(form.fecha, form.hora, form.servicio)) return;

const servicioSeleccionado = servicios.find(
  s => s.id === form.servicio
);

const precioTurno = servicioSeleccionado?.precio ?? null;
  
    guardadoTurnoEnCurso.current = true;
    setGuardandoTurno(true);
    try {
      const { data, error } = await supabase.rpc("crear_turno_interno", {
        p_cliente_id: form.cliente_id || null,
        p_cliente: form.cliente.trim(),
        p_telefono: telefono,
        p_telefono_normalizado: telefonoNormalizado,
        p_servicio: form.servicio,
        p_profesional_id: profesionalId,
        p_fecha: form.fecha,
        p_hora: form.hora,
        p_estado: "pendiente",
        p_origen: "interno",
        p_nota: form.nota || "",
        p_precio: precioTurno
      });

      if (error) throw error;
      const resultado = Array.isArray(data) ? data[0] : data;
      if (!resultado?.turno_id || !resultado?.cliente_id) {
        throw new Error("No se pudo confirmar el guardado: faltan los identificadores del turno o la clienta. Revisá la agenda antes de reintentar.");
      }
  
    await cargarTodo();
  
    setVista("calendario");
    setFechaSeleccionada(form.fecha);
  
    setForm({
      cliente_id: null,
      cliente: "",
      pais_telefono: "UY",
      telefono: "",
      servicio: servicios[0]?.id || "",
      profesional_id: "",
      fecha: hoy,
      hora: "10:00",
      nota: "",
    });
    } catch (error) {
      alert("No se pudo guardar: " + (error?.message || "Error desconocido"));
    } finally {
      guardadoTurnoEnCurso.current = false;
      setGuardandoTurno(false);
    }
  
  }

  

  async function cambiarEstado(id, estado) {
    const { error } = await supabase.from('turnos').update({ estado }).eq('id', id)
    if (error) {
      alert('No se pudo cambiar el estado del turno: ' + error.message)
      return
    }
    setTurnos(turnos.map(t => t.id === id ? { ...t, estado } : t))
    if (turnoSeleccionado?.id === id) setTurnoSeleccionado({ ...turnoSeleccionado, estado })
  }

  async function eliminarTurno(id) {
    await supabase.from('turnos').delete().eq('id', id)
    setTurnos(turnos.filter(t => t.id !== id))
    setTurnoSeleccionado(null)
    setVista('calendario')
  }

  async function marcarRecordatorio(id, valor) {
    await supabase.from('turnos').update({ recordatorio_enviado: valor }).eq('id', id)
    setTurnos(turnos.map(t => t.id === id ? { ...t, recordatorio_enviado: valor } : t))
    if (turnoSeleccionado?.id === id) setTurnoSeleccionado({ ...turnoSeleccionado, recordatorio_enviado: valor })
  }

  function enviarRecordatorio(turno) {
    const s = servicioInfo(turno.servicio)
    const msg = generarMensajeWA(turno, s)
    if (!turno.telefono) { alert('Esta cliente no tiene teléfono cargado.'); return }
    abrirWhatsApp(turno.telefono, msg)
    marcarRecordatorio(turno.id, true)
    setMsgPreview(null)
  }

 
  async function salir() {
    await supabase.auth.signOut()
    window.location.reload()
  }

  const turnosDelDia = turnosVisibles.filter(t => {

    const mismaFecha = t.fecha === fechaSeleccionada
  
    const mismaProfesional =
      profesionalSeleccionada === "todas" ||
      t.profesional_id === profesionalSeleccionada
  
    return mismaFecha && mismaProfesional
  
  })
  const turnosFiltrados = turnosVisibles.filter(t => {
    const estadoOk = filtroEstado === 'todos' || t.estado === filtroEstado
    const busOk = t.cliente.toLowerCase().includes(busqueda.toLowerCase()) || (t.telefono || '').includes(busqueda)
    return estadoOk && busOk
  }).sort((a,b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora))

  if (cargando) {
    return <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', background:'#fdf6f8', color:'#b05080', fontWeight:700 }}>Cargando agenda...</div>
  }

  return (
            <div style={{ fontFamily:"'Segoe UI', sans-serif", background:'#fdf6f8', minHeight:'100vh', color:'#2d1f27' }}>
              <Header
              logo={logo}
              modo={modo}
              cambiarModo={cambiarModo}
              esMovil={esMovil}
              menuAbierto={menuAbierto}
              setMenuAbierto={setMenuAbierto}
              vista={vista}
              setVista={setVista}
              setTurnoSeleccionado={setTurnoSeleccionado}
              salir={salir}
            />
      <main style={{ maxWidth:900, margin:'0 auto', padding:'24px 16px' }}>

      {vista === "recordatorios" && (

            <Recordatorios

            manana={manana}

            turnosManana={turnosManana}

            servicioInfo={servicioInfo}

            generarMensajeWA={generarMensajeWA}

            setMsgPreview={setMsgPreview}

            parseDate={parseDate}

            />

      )}

        {msgPreview && (
          <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.45)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }} onClick={() => setMsgPreview(null)}>
            <div style={{ background:'#fff', borderRadius:20, padding:28, maxWidth:420, width:'100%' }} onClick={e => e.stopPropagation()}>
              <h3 style={{ margin:'0 0 4px', fontWeight:800, color:'#25d366' }}>📲 Enviar por WhatsApp</h3>
              <p style={{ margin:'0 0 16px', fontSize:13, color:'#888' }}>Para: <strong>{msgPreview.turno.cliente}</strong> · {msgPreview.turno.telefono}</p>
              <div style={{ background:'#dcf8c6', borderRadius:14, padding:'14px 16px', marginBottom:20, fontSize:14, whiteSpace:'pre-line', lineHeight:1.6 }}>{msgPreview.mensaje}</div>
              <div style={{ display:'flex', gap:10 }}>
                <button onClick={() => setMsgPreview(null)} style={{ flex:1, padding:11, borderRadius:12, border:'2px solid #f0d9e8', background:'#fff', fontWeight:700, cursor:'pointer' }}>Cancelar</button>
                <button onClick={() => enviarRecordatorio(msgPreview.turno)} style={{ flex:2, padding:11, borderRadius:12, border:'none', background:'#25d366', color:'#fff', fontWeight:700, cursor:'pointer' }}>Abrir WhatsApp →</button>
              </div>
            </div>
          </div>
        )}

{vista === "dashboard" && usuario?.rol === "dueno" && (
  <Dashboard
    turnos={turnosVisibles}
    servicios={servicios}
    profesionales={profesionales}
  />
)}

{vista === "calendario" && !turnoSeleccionado && (

<Calendario

mesActual={mesActual}
setMesActual={setMesActual}

fechaSeleccionada={fechaSeleccionada}
setFechaSeleccionada={setFechaSeleccionada}

hoy={hoy}
manana={manana}

turnos={turnosVisibles}
turnosDelDia={turnosDelDia}

getDiasDelMes={getDiasDelMes}

servicioInfo={servicioInfo}

profesionales={profesionales}
profesionalSeleccionada={profesionalSeleccionada}
setProfesionalSeleccionada={setProfesionalSeleccionada}

setVista={setVista}

form={form}
setForm={setForm}

setTurnoSeleccionado={setTurnoSeleccionado}

/>

)}
        {turnoSeleccionado && (
          <DetalleTurno
            turnoSeleccionado={turnoSeleccionado}
            setTurnoSeleccionado={setTurnoSeleccionado}
            servicioInfo={servicioInfo}
            cambiarEstado={cambiarEstado}
            eliminarTurno={eliminarTurno}
            manana={manana}
            setMsgPreview={setMsgPreview}
            generarMensajeWA={generarMensajeWA}
            estadoColor={estadoColor}
            estadoLabel={estadoLabel}
            parseDate={parseDate}
          />
)}

        


          {vista === 'listado' && (
            <ListadoTurnos
              busqueda={busqueda}
              setBusqueda={setBusqueda}
              filtroEstado={filtroEstado}
              setFiltroEstado={setFiltroEstado}
              turnosFiltrados={turnosFiltrados}
              servicioInfo={servicioInfo}
              estadoLabel={estadoLabel}
              estadoColor={estadoColor}
              parseDate={parseDate}
              setVista={setVista}
              setFechaSeleccionada={setFechaSeleccionada}
              setTurnoSeleccionado={setTurnoSeleccionado}
            />
          )}

          {vista === "nuevo" && (

          <NuevoTurno

          form={form}
          setForm={setForm}

          servicios={servicios.filter(s => s.activo)}

          profesionales={profesionales}

          servicioInfo={servicioInfo}

          turnoQueChoca={turnoQueChoca}

          agregarTurno={agregarTurno}
          guardandoTurno={guardandoTurno}

          setVista={setVista}

          Campo={Campo}

          inputStyle={inputStyle}

          horarios={HORARIOS}

          turnos={turnosVisibles}

          relacionesServicios={relacionesServicios}

          usuario={usuario}

          />

          )}

          {vista === "profesionales" && (
            <Profesionales />
          )} 

          {vista === "clientes" && (
            <Clientes />
          )}

          {vista === "dashboard-tamara" && usuario?.rol === "dueno" && (
            <DashboardTamara />
          )}

          {vista === "agenda-tamara" && usuario?.rol === "dueno" && (
            <AgendaTamara />
          )}

          {vista === "servicios-tamara" && usuario?.rol === "dueno" && (
            <ServiciosTamara />
          )}

          {vista === "clientes-tamara" && usuario?.rol === "dueno" && (
            <ClientesTamara />
          )}

          {vista === "productos" && usuario?.rol === "dueno" && <ProductosVentas />}

          {vista === "tinturas-tamara" && usuario?.rol === "dueno" && <TinturasTamara />}

          {vista === "gastos-tamara" && usuario?.rol === "dueno" && (
            <GastosTamara />
          )}

          {vista === "gastos-salon" && usuario?.rol === "dueno" && (
            <GastosSalon />
          )}

          {vista === "servicios" && usuario?.rol === "dueno" && (
            <Servicios
              onServiciosActualizados={cargarTodo}
            />
          )}

          {vista === "atencion" && (
            <AtencionEspontanea
              servicios={servicios}
              profesionales={profesionales}
              relacionesServicios={relacionesServicios}
              usuario={usuario}
              onAtencionRegistrada={cargarTodo}
            />
          )}

          {vista === "liquidaciones" && (

          <Liquidaciones
          turnos={turnosVisibles}
          servicios={servicios}
          profesionales={profesionales}
          />

          )}

          {vista === "disponibilidad" && usuario?.rol === "dueno" && (

          <Disponibilidad
            profesionales={profesionales}
          />

          )}

          {vista === "rendiciones" && (

          <Rendiciones />

          )}

      </main>
    </div>
  )
}

function Campo({ label, children }) {
  return <div style={{ marginBottom:16 }}><label style={{ display:'block', fontSize:12, fontWeight:700, color:'#b05080', marginBottom:5 }}>{label}</label>{children}</div>
}
const inputStyle = { width:'100%', padding:'10px 14px', borderRadius:10, border:'2px solid #f0d9e8', fontSize:14, outline:'none', boxSizing:'border-box', background:'#fff' }
const btnNav = { background:'#fce8f3', border:'none', borderRadius:8, width:32, height:32, fontSize:18, cursor:'pointer', color:'#b05080', fontWeight:700 }
