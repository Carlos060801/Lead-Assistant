// Panel web en GET /: estado del servidor y últimos leads recibidos.
// Los leads se guardan solo en memoria (se pierden al reiniciar) y ya enmascarados:
// aquí nunca llega el email ni el teléfono completos.

const MAX_LEADS = 10;
const inicioServidor = Date.now();
const recientes = []; // el más nuevo primero
let totalRecibidos = 0;

// ---------------------------------------------------------------------------
// Memoria de leads
// ---------------------------------------------------------------------------

// Guarda un lead recién recibido y devuelve el registro para actualizarlo después
function registrarLead({ contact_id, nombre, email, telefono }) {
  totalRecibidos += 1;
  const registro = {
    recibido: new Date(),
    contact_id,
    nombre: nombre || '',
    email,
    telefono,
    estado: 'procesando',
  };
  recientes.unshift(registro);
  if (recientes.length > MAX_LEADS) recientes.length = MAX_LEADS;
  return registro;
}

// Completa el registro con el resultado del procesamiento
function completarLead(registro, { clasificacion, ghl }) {
  Object.assign(registro, {
    estado: 'listo',
    categoria: clasificacion.categoria,
    fuente: clasificacion.fuente,
    motivo: clasificacion.motivo,
    respuesta_sugerida: clasificacion.respuesta_sugerida,
    ghl,
  });
}

function marcarError(registro) {
  registro.estado = 'error';
}

function leadsRecientes() {
  return recientes;
}

// Solo para pruebas: deja la memoria vacía
function reiniciar() {
  recientes.length = 0;
  totalRecibidos = 0;
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

// Escapa el texto para que nada de lo que escriba un lead se interprete como HTML
function escapar(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatoHora(fecha) {
  return fecha.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'medium' });
}

function formatoDuracion(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : m > 0 ? `${m} min ${s % 60} s` : `${s} s`;
}

// Texto de la columna GHL: qué pasó con la etiqueta y la nota
function textoGhl(lead, dryRun) {
  if (!lead.ghl) return '—';
  const marca = (ok) => (ok ? '✔' : '✖');
  const prefijo = dryRun ? '(simulado) ' : '';
  return `${prefijo}etiqueta ${marca(lead.ghl.etiqueta)} · nota ${marca(lead.ghl.nota)}`;
}

function filaLead(lead, dryRun) {
  const categoria = lead.categoria
    ? `<span class="cat ${escapar(lead.categoria)}">${escapar(lead.categoria)}</span>`
    : `<span class="estado">${escapar(lead.estado)}</span>`;

  return `
      <tr>
        <td>${escapar(formatoHora(lead.recibido))}</td>
        <td>
          <strong>${escapar(lead.nombre || '(sin nombre)')}</strong><br>
          <small>${escapar(lead.contact_id)}<br>${escapar(lead.email)} · ${escapar(lead.telefono)}</small>
        </td>
        <td>${categoria}${lead.fuente ? `<br><small>${escapar(lead.fuente)}</small>` : ''}</td>
        <td>${escapar(lead.motivo || '—')}</td>
        <td>${escapar(lead.respuesta_sugerida || '—')}</td>
        <td><small>${escapar(textoGhl(lead, dryRun))}</small></td>
      </tr>`;
}

// Página completa. "estado" trae solo sí/no: nunca el valor de un token o clave.
function renderizarPanel({ dryRun, usaClaude, tieneTokenGhl }) {
  const filas = recientes.length
    ? recientes.map((lead) => filaLead(lead, dryRun)).join('')
    : '<tr><td colspan="6" class="vacio">Todavía no ha llegado ningún lead.</td></tr>';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="10">
  <title>Lead Assistant</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; color: #222; background: #fafafa; }
    h1 { margin-bottom: .25rem; }
    .estado-servidor { display: flex; flex-wrap: wrap; gap: .75rem; margin: 1rem 0 2rem; padding: 0; list-style: none; }
    .estado-servidor li { background: #fff; border: 1px solid #ddd; border-radius: 6px; padding: .5rem .9rem; }
    table { border-collapse: collapse; width: 100%; background: #fff; }
    th, td { border: 1px solid #ddd; padding: .5rem; text-align: left; vertical-align: top; }
    th { background: #f0f0f0; }
    small { color: #666; }
    .cat { font-weight: bold; padding: .1rem .5rem; border-radius: 4px; }
    .caliente { background: #fde2e1; color: #a01d17; }
    .tibio { background: #fff1d6; color: #8a5a00; }
    .frio { background: #dcebfb; color: #1b4f8a; }
    .estado { color: #666; font-style: italic; }
    .vacio { text-align: center; color: #666; padding: 1.5rem; }
  </style>
</head>
<body>
  <h1>Lead Assistant</h1>
  <small>Se actualiza cada 10 segundos. Los leads se guardan solo en memoria.</small>

  <ul class="estado-servidor">
    <li>Estado: <strong>en línea</strong></li>
    <li>Encendido hace: <strong>${escapar(formatoDuracion(Date.now() - inicioServidor))}</strong></li>
    <li>Modo GHL: <strong>${dryRun ? 'DRY_RUN (no escribe en GHL)' : 'real'}</strong></li>
    <li>Token de GHL: <strong>${tieneTokenGhl ? 'configurado' : 'falta'}</strong></li>
    <li>Clasificador: <strong>${usaClaude ? 'Claude' : 'reglas'}</strong></li>
    <li>Leads recibidos: <strong>${totalRecibidos}</strong></li>
  </ul>

  <h2>Últimos ${MAX_LEADS} leads</h2>
  <table>
    <thead>
      <tr>
        <th>Recibido</th><th>Contacto</th><th>Categoría</th>
        <th>Motivo</th><th>Respuesta sugerida</th><th>GHL</th>
      </tr>
    </thead>
    <tbody>${filas}
    </tbody>
  </table>
</body>
</html>`;
}

module.exports = {
  registrarLead,
  completarLead,
  marcarError,
  leadsRecientes,
  renderizarPanel,
  escapar,
  reiniciar,
  MAX_LEADS,
};
