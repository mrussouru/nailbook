export const accesosPrincipalesDueno = [
    ["dashboard", "📊 Dashboard"],
    ["calendario", "📅 Calendario"],
    ["listado", "📋 Turnos"],
    ["clientes", "👥 Clientes"],
    ["nuevo", "➕ Nuevo turno"]
  ];

export const equipoDueno = [
    ["profesionales", "👩‍🎨 Profesionales"],
    ["servicios", "💅 Servicios"],
    ["disponibilidad", "🗓 Disponibilidad"],
    ["atencion", "🚶 Atención"]
  ];

export const tamaraDueno = [
    ["dashboard-tamara", "📊 Mi dashboard"],
    ["agenda-tamara", "📅 Mi agenda"],
    ["servicios-tamara", "💇‍♀️ Mis servicios"],
    ["clientes-tamara", "👩 Mis clientas"],
    ["gastos-tamara", "💸 Gastos"],
    ["tinturas-tamara", "🎨 Tinturas"],
    ["productos", "🛍️ Productos"]
  ];

export const finanzasDueno = [
    ["liquidaciones", "💰 Producción"],
    ["rendiciones", "📋 Rendiciones"],
    ["gastos-salon", "💰 Gastos del salón"]
  ];

  // =========================
  // MENÚ PROFESIONAL
  // =========================

export const opcionesProfesional = [
    ["calendario", "📅 Mi agenda"],
    ["listado", "📋 Mis turnos"],
    ["atencion", "🚶 Atención"],
    ["liquidaciones", "💰 Mi producción"],
    ["rendiciones", "📋 Mis rendiciones"]
  ];


// Estado de navegación solamente: no concede ni modifica permisos.
export function inicioPanel(rol, modo = 'mi-espacio') {
  return rol === 'dueno'
    ? (modo === 'administracion' ? 'dashboard' : 'agenda-tamara')
    : 'calendario';
}

export function vistaEnModo(vista, modo) {
  const opciones = modo === 'mi-espacio'
    ? tamaraDueno
    : [...accesosPrincipalesDueno, ...equipoDueno, ...finanzasDueno];
  return opciones.some(([id]) => id === vista);
}

export function destinoCambioModo(vista, modo) {
  return vistaEnModo(vista, modo) ? vista : inicioPanel('dueno', modo);
}
