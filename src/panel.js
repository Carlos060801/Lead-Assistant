// Panel web en GET /: estado del servidor y últimos leads recibidos.
// Los leads se guardan solo en memoria (se pierden al reiniciar) y ya enmascarados:
// aquí nunca llega el email ni el teléfono completos.
// Todo el HTML, el CSS y el JavaScript están en este archivo, sin librerías externas.

const MAX_LEADS = 10;
const CATEGORIAS = ['caliente', 'tibio', 'frio'];
const ETIQUETAS = { caliente: 'Caliente', tibio: 'Tibio', frio: 'Frío' };

const inicioServidor = Date.now();
const recientes = []; // el más nuevo primero
let totalRecibidos = 0;
const conteo = { caliente: 0, tibio: 0, frio: 0 }; // desde que se encendió el servidor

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

// Completa el registro con el resultado del procesamiento y suma al conteo
function completarLead(registro, { clasificacion, ghl }) {
  Object.assign(registro, {
    estado: 'listo',
    categoria: clasificacion.categoria,
    fuente: clasificacion.fuente,
    motivo: clasificacion.motivo,
    respuesta_sugerida: clasificacion.respuesta_sugerida,
    ghl,
  });
  if (CATEGORIAS.includes(clasificacion.categoria)) conteo[clasificacion.categoria] += 1;
}

function marcarError(registro) {
  registro.estado = 'error';
}

function leadsRecientes() {
  return recientes;
}

// Totales desde que se encendió el servidor (no solo los 10 visibles)
function resumen() {
  return { total: totalRecibidos, ...conteo };
}

// Solo para pruebas: deja la memoria vacía
function reiniciar() {
  recientes.length = 0;
  totalRecibidos = 0;
  for (const c of CATEGORIAS) conteo[c] = 0;
}

// ---------------------------------------------------------------------------
// Formulario "Registrar lead de prueba"
// ---------------------------------------------------------------------------

// Mismas opciones que los desplegables del formulario de GHL
const SERVICIOS = ['Página web', 'App móvil', 'Automatización con IA', 'Ciberseguridad'];
const PRESUPUESTOS = ['Menos de 1 millón', '1 a 10 millones', 'Más de 10 millones'];

const LIMITES = { nombre: 60, email: 120, telefono: 20, mensaje: 1000 };

function textoLimpio(valor) {
  return typeof valor === 'string' ? valor.trim() : '';
}

// contact_id de prueba, fácil de reconocer: TEST_UI_<fecha><aleatorio>
function generarContactIdPrueba() {
  const aleatorio = Math.random().toString(36).slice(2, 6);
  return `TEST_UI_${Date.now().toString(36)}${aleatorio}`.toUpperCase();
}

// Valida los campos del formulario y arma un lead con la misma forma que manda GHL.
// Devuelve { lead } si todo está bien o { error } con un mensaje para mostrar.
function crearLeadPrueba(campos) {
  const datos = campos && typeof campos === 'object' ? campos : {};
  const nombre = textoLimpio(datos.nombre);
  const email = textoLimpio(datos.email);
  const telefono = textoLimpio(datos.telefono);
  const servicio = textoLimpio(datos.servicio);
  const presupuesto = textoLimpio(datos.presupuesto);
  const mensaje = textoLimpio(datos.mensaje);

  if (!nombre) return { error: 'Escribe el nombre.' };
  if (!mensaje) return { error: 'Escribe el mensaje.' };
  for (const [campo, valor] of Object.entries({ nombre, email, telefono, mensaje })) {
    if (valor.length > LIMITES[campo]) return { error: `El campo ${campo} es demasiado largo (máximo ${LIMITES[campo]}).` };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'El email no es válido.' };
  if (telefono && !/^\+?[\d\s-]{7,20}$/.test(telefono)) return { error: 'El teléfono no es válido.' };
  if (!SERVICIOS.includes(servicio)) return { error: 'Elige un servicio de la lista.' };
  if (!PRESUPUESTOS.includes(presupuesto)) return { error: 'Elige un presupuesto de la lista.' };

  return {
    lead: {
      contact_id: generarContactIdPrueba(),
      first_name: nombre,
      email,
      phone: telefono,
      servicio,
      presupuesto,
      mensaje,
    },
  };
}

// ---------------------------------------------------------------------------
// Formato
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
  return fecha.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
}

function formatoDuracion(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : m > 0 ? `${m} min ${s % 60} s` : `${s} s`;
}

// ---------------------------------------------------------------------------
// Piezas del HTML
// ---------------------------------------------------------------------------

// Ícono del encabezado (SVG en línea: un rayo dentro de un círculo)
const ICONO = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none"
      stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/></svg>`;

// Insignia de color según la categoría, o el estado si aún no tiene categoría
function insignia(lead) {
  if (lead.categoria && ETIQUETAS[lead.categoria]) {
    return `<span class="badge badge-${lead.categoria}">${ETIQUETAS[lead.categoria]}</span>`;
  }
  const texto = lead.estado === 'error' ? 'Error' : 'Procesando…';
  return `<span class="badge badge-${lead.estado === 'error' ? 'error' : 'pendiente'}">${texto}</span>`;
}

// Resultado en GHL: etiqueta y nota, con aviso si fue simulado (DRY_RUN)
function estadoGhl(lead, dryRun) {
  if (!lead.ghl) return '<span class="muted">—</span>';
  const paso = (nombre, ok) =>
    `<span class="paso ${ok ? 'ok' : 'falla'}">${ok ? '✓' : '✕'} ${nombre}</span>`;
  const simulado = dryRun ? '<span class="muted small">simulado</span>' : '';
  return `${paso('etiqueta', lead.ghl.etiqueta)} ${paso('nota', lead.ghl.nota)} ${simulado}`;
}

function filaLead(lead, dryRun) {
  const fuente = lead.fuente ? `<span class="muted small">${escapar(lead.fuente)}</span>` : '';
  return `
          <tr data-contact-id="${escapar(lead.contact_id)}">
            <td data-label="Recibido" class="nowrap">${escapar(formatoHora(lead.recibido))}</td>
            <td data-label="Contacto">
              <div class="nombre">${escapar(lead.nombre || '(sin nombre)')}</div>
              <div class="muted small mono">${escapar(lead.contact_id)}</div>
              <div class="muted small">${escapar(lead.email)} · ${escapar(lead.telefono)}</div>
            </td>
            <td data-label="Categoría">${insignia(lead)} ${fuente}</td>
            <td data-label="Motivo" class="texto">${escapar(lead.motivo || '—')}</td>
            <td data-label="Respuesta sugerida" class="texto">${escapar(lead.respuesta_sugerida || '—')}</td>
            <td data-label="GHL">${estadoGhl(lead, dryRun)}</td>
          </tr>`;
}

function tarjeta(clase, titulo, valor, detalle) {
  return `
      <article class="stat ${clase}">
        <span class="stat-titulo">${titulo}</span>
        <span class="stat-valor">${valor}</span>
        <span class="stat-detalle">${detalle}</span>
      </article>`;
}

// Porcentaje de una categoría sobre los leads ya clasificados
function porcentaje(valor, clasificados) {
  return clasificados ? `${Math.round((valor / clasificados) * 100)}% de los clasificados` : 'sin datos aún';
}

function tarjetas() {
  const r = resumen();
  const clasificados = r.caliente + r.tibio + r.frio;
  return [
    tarjeta('stat-total', 'Leads recibidos', r.total, 'desde que se encendió el servidor'),
    tarjeta('stat-caliente', 'Calientes', r.caliente, porcentaje(r.caliente, clasificados)),
    tarjeta('stat-tibio', 'Tibios', r.tibio, porcentaje(r.tibio, clasificados)),
    tarjeta('stat-frio', 'Fríos', r.frio, porcentaje(r.frio, clasificados)),
  ].join('');
}

// Datos del servidor: solo sí/no, nunca el valor de un token o clave
function chipsEstado({ dryRun, usaClaude, tieneTokenGhl }) {
  const chip = (etiqueta, valor, clase = '') =>
    `<li class="chip ${clase}"><span>${etiqueta}</span><strong>${valor}</strong></li>`;
  return [
    chip('Encendido hace', escapar(formatoDuracion(Date.now() - inicioServidor))),
    chip('Modo GHL', dryRun ? 'DRY_RUN (simulado)' : 'Real', dryRun ? 'aviso' : ''),
    chip('Token de GHL', tieneTokenGhl ? 'Configurado' : 'Falta', tieneTokenGhl ? '' : 'aviso'),
    chip('Clasificador', usaClaude ? 'Claude' : 'Reglas'),
  ].join('');
}

function filasTabla(dryRun) {
  return recientes.length
    ? recientes.map((lead) => filaLead(lead, dryRun)).join('')
    : '<tr><td colspan="6" class="vacio">Todavía no ha llegado ningún lead.</td></tr>';
}

// Partes de la página que cambian. La página las pide cada 10 s y al registrar
// un lead de prueba, y las reemplaza sin recargar. Todo va ya escapado.
function fragmentos(estado) {
  return {
    tarjetas: tarjetas(),
    chips: chipsEstado(estado),
    filas: filasTabla(estado.dryRun),
  };
}

function opciones(lista) {
  return lista.map((valor) => `<option value="${escapar(valor)}">${escapar(valor)}</option>`).join('');
}

// Formulario con el mismo diseño oscuro. Las opciones coinciden con las de GHL.
function formularioPrueba() {
  return `
    <section class="panel formulario" aria-labelledby="titulo-form">
      <div class="panel-titulo">
        <h2 id="titulo-form">Registrar lead de prueba</h2>
        <span class="muted small">Usa el mismo flujo del webhook con un contact_id de prueba</span>
      </div>
      <form id="form-prueba" class="form-grid" novalidate>
        <label>Nombre
          <input name="nombre" required maxlength="${LIMITES.nombre}" autocomplete="off" placeholder="Ej.: Nombre Prueba">
        </label>
        <label>Email
          <input name="email" type="email" maxlength="${LIMITES.email}" autocomplete="off" placeholder="nombre@ejemplo.com">
        </label>
        <label>Teléfono
          <input name="telefono" type="tel" maxlength="${LIMITES.telefono}" autocomplete="off" placeholder="+573000000000">
        </label>
        <label>Servicio
          <select name="servicio" required>
            <option value="" disabled selected>Elige un servicio</option>${opciones(SERVICIOS)}
          </select>
        </label>
        <label>Presupuesto
          <select name="presupuesto" required>
            <option value="" disabled selected>Elige un presupuesto</option>${opciones(PRESUPUESTOS)}
          </select>
        </label>
        <label class="ancho">Mensaje
          <textarea name="mensaje" required rows="3" maxlength="${LIMITES.mensaje}"
            placeholder="Ej.: Necesitamos una cotización para este mes."></textarea>
        </label>
        <div class="acciones ancho">
          <button type="submit" id="boton-prueba">Registrar lead</button>
          <p id="resultado-prueba" class="resultado" role="status" aria-live="polite"></p>
        </div>
      </form>
    </section>`;
}

// JavaScript en línea (sin librerías). Solo inserta HTML que generó el servidor;
// los mensajes de error se ponen con textContent.
const SCRIPT = `
    (function () {
      var form = document.getElementById('form-prueba');
      var boton = document.getElementById('boton-prueba');
      var resultado = document.getElementById('resultado-prueba');
      var ocupado = false;

      function aplicar(f) {
        document.getElementById('tarjetas').innerHTML = f.tarjetas;
        document.getElementById('chips').innerHTML = f.chips;
        document.getElementById('filas').innerHTML = f.filas;
      }

      function mostrar(texto, clase) {
        resultado.textContent = texto;
        resultado.className = 'resultado ' + (clase || '');
      }

      // Refresca tarjetas y tabla cada 10 s sin recargar (no borra lo que escribes)
      function refrescar() {
        if (ocupado) return;
        fetch('/panel/datos', { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (f) { if (f) aplicar(f); })
          .catch(function () {});
      }
      setInterval(refrescar, 10000);

      form.addEventListener('submit', function (evento) {
        evento.preventDefault();
        if (ocupado) return;
        ocupado = true;
        boton.disabled = true;
        mostrar('Clasificando…', 'pendiente');

        var datos = Object.fromEntries(new FormData(form));
        fetch('/panel/lead-prueba', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(datos)
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
          .then(function (res) {
            if (!res.ok) { mostrar(res.j.error || 'No se pudo registrar el lead.', 'error'); return; }
            aplicar(res.j.fragmentos);
            var fila = document.querySelector('#filas tr[data-contact-id="' + res.j.contact_id + '"]');
            if (fila) fila.classList.add('nueva');
            mostrar(res.j.categoria
              ? 'Registrado ' + res.j.contact_id + ' como ' + res.j.categoria + '.'
              : 'Registrado ' + res.j.contact_id + ', pero falló el procesamiento.', res.j.categoria ? 'ok' : 'error');
            form.reset();
          })
          .catch(function () { mostrar('No hay conexión con el servidor.', 'error'); })
          .then(function () { ocupado = false; boton.disabled = false; });
      });
    })();`;

// ---------------------------------------------------------------------------
// Estilos
// ---------------------------------------------------------------------------

const ESTILOS = `
    :root {
      color-scheme: dark;
      --fondo: #0b1120;
      --superficie: #111a2e;
      --superficie-2: #16213a;
      --borde: #23304d;
      --texto: #e2e8f0;
      --muted: #8b9bb8;
      --acento: #3b82f6;
      --acento-suave: rgba(59, 130, 246, .15);
      --caliente: #ef4444;
      --tibio: #f59e0b;
      --frio: #38bdf8;
      --ok: #22c55e;
      --radio: 14px;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(1200px 600px at 10% -10%, #13234a 0%, var(--fondo) 55%) fixed;
      color: var(--texto);
      line-height: 1.5;
    }
    .contenedor { max-width: 1200px; margin: 0 auto; padding: 24px 20px 48px; }

    /* Encabezado */
    header {
      display: flex; align-items: center; justify-content: space-between;
      gap: 16px; flex-wrap: wrap; margin-bottom: 28px;
    }
    .marca { display: flex; align-items: center; gap: 12px; }
    .icono {
      display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px;
      background: linear-gradient(135deg, var(--acento), #1d4ed8); color: #fff;
      box-shadow: 0 6px 20px rgba(59, 130, 246, .35);
    }
    h1 { margin: 0; font-size: 1.5rem; letter-spacing: -.02em; }
    .subtitulo { margin: 0; color: var(--muted); font-size: .875rem; }
    .en-linea {
      display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px;
      border: 1px solid var(--borde); border-radius: 999px; background: var(--superficie);
      font-size: .875rem;
    }
    .punto {
      width: 8px; height: 8px; border-radius: 50%; background: var(--ok);
      box-shadow: 0 0 0 4px rgba(34, 197, 94, .2);
    }

    /* Tarjetas de resumen */
    .stats {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 16px; margin-bottom: 16px;
    }
    .stat {
      display: flex; flex-direction: column; gap: 4px; padding: 20px;
      background: var(--superficie); border: 1px solid var(--borde); border-radius: var(--radio);
      border-top: 3px solid var(--color, var(--acento));
    }
    .stat-titulo { color: var(--muted); font-size: .875rem; }
    .stat-valor { font-size: 2.5rem; font-weight: 700; line-height: 1.1; color: var(--color, var(--texto)); }
    .stat-detalle { color: var(--muted); font-size: .8rem; }
    .stat-total { --color: var(--acento); }
    .stat-caliente { --color: var(--caliente); }
    .stat-tibio { --color: var(--tibio); }
    .stat-frio { --color: var(--frio); }

    /* Chips de estado */
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 32px; padding: 0; list-style: none; }
    .chip {
      display: inline-flex; gap: 8px; padding: 6px 12px; font-size: .8rem;
      background: var(--superficie); border: 1px solid var(--borde); border-radius: 999px;
    }
    .chip span { color: var(--muted); }
    .chip.aviso { border-color: rgba(245, 158, 11, .5); }
    .chip.aviso strong { color: var(--tibio); }

    /* Tabla */
    .panel {
      background: var(--superficie); border: 1px solid var(--borde);
      border-radius: var(--radio); overflow: hidden;
    }
    .panel-titulo {
      display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
      padding: 16px 20px; border-bottom: 1px solid var(--borde);
    }
    .panel-titulo h2 { margin: 0; font-size: 1rem; }
    .tabla-scroll { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: .875rem; }
    th {
      text-align: left; font-weight: 600; color: var(--muted); font-size: .75rem;
      text-transform: uppercase; letter-spacing: .05em;
      padding: 12px 16px; background: var(--superficie-2); border-bottom: 1px solid var(--borde);
    }
    td { padding: 14px 16px; vertical-align: top; border-bottom: 1px solid var(--borde); }
    tbody tr:last-child td { border-bottom: none; }
    tbody tr:nth-child(even) { background: rgba(255, 255, 255, .025); }
    tbody tr { transition: background-color .15s ease; }
    tbody tr:hover { background: var(--acento-suave); }
    td.texto { min-width: 220px; }
    .nowrap { white-space: nowrap; }
    .nombre { font-weight: 600; }
    .mono { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; }
    .muted { color: var(--muted); }
    .small { font-size: .75rem; }
    .vacio { text-align: center; color: var(--muted); padding: 48px 16px; }

    /* Insignias */
    .badge {
      display: inline-block; padding: 3px 10px; border-radius: 999px;
      font-size: .75rem; font-weight: 600; border: 1px solid transparent; white-space: nowrap;
    }
    .badge-caliente { color: #fca5a5; background: rgba(239, 68, 68, .15); border-color: rgba(239, 68, 68, .4); }
    .badge-tibio { color: #fcd34d; background: rgba(245, 158, 11, .15); border-color: rgba(245, 158, 11, .4); }
    .badge-frio { color: #7dd3fc; background: rgba(56, 189, 248, .15); border-color: rgba(56, 189, 248, .4); }
    .badge-pendiente { color: var(--muted); border-color: var(--borde); }
    .badge-error { color: #fca5a5; border-color: rgba(239, 68, 68, .4); }
    .paso { white-space: nowrap; font-size: .8rem; }
    .paso.ok { color: var(--ok); }
    .paso.falla { color: var(--caliente); }

    /* Formulario de prueba */
    .formulario { margin-bottom: 24px; }
    .form-grid {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px; padding: 20px;
    }
    .form-grid label { display: flex; flex-direction: column; gap: 6px; font-size: .8rem; color: var(--muted); }
    .form-grid .ancho { grid-column: 1 / -1; }
    input, select, textarea {
      font: inherit; font-size: .9rem; color: var(--texto);
      background: var(--fondo); border: 1px solid var(--borde); border-radius: 10px;
      padding: 10px 12px; width: 100%;
    }
    textarea { resize: vertical; min-height: 80px; }
    input::placeholder, textarea::placeholder { color: #55647f; }
    input:focus, select:focus, textarea:focus {
      outline: none; border-color: var(--acento); box-shadow: 0 0 0 3px var(--acento-suave);
    }
    .acciones { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    button {
      font: inherit; font-weight: 600; color: #fff; cursor: pointer;
      background: linear-gradient(135deg, var(--acento), #1d4ed8);
      border: none; border-radius: 10px; padding: 10px 20px;
      box-shadow: 0 6px 20px rgba(59, 130, 246, .3);
      transition: transform .1s ease, opacity .15s ease;
    }
    button:hover { transform: translateY(-1px); }
    button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }
    button:disabled { opacity: .6; cursor: wait; transform: none; }
    .resultado { margin: 0; font-size: .875rem; }
    .resultado.ok { color: var(--ok); }
    .resultado.error { color: #fca5a5; }
    .resultado.pendiente { color: var(--muted); }
    tbody tr.nueva { animation: resaltar 2.5s ease; }
    @keyframes resaltar { from { background: rgba(59, 130, 246, .35); } to { background: transparent; } }

    footer { margin-top: 24px; color: var(--muted); font-size: .75rem; text-align: center; }

    /* Celular: tarjetas en 2 columnas y cada fila de la tabla como tarjeta */
    @media (max-width: 860px) {
      .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 720px) {
      .contenedor { padding: 16px 12px 32px; }
      .form-grid { grid-template-columns: 1fr; padding: 16px; }
      .acciones button { width: 100%; }
      .stat { padding: 16px; }
      .stat-valor { font-size: 2rem; }
      thead { display: none; }
      table, tbody, tr, td { display: block; width: 100%; }
      tbody tr { padding: 12px 16px; border-bottom: 1px solid var(--borde); }
      tbody tr:last-child { border-bottom: none; }
      td { border: none; padding: 6px 0; }
      td.texto { min-width: 0; }
      td::before {
        content: attr(data-label); display: block; margin-bottom: 2px;
        color: var(--muted); font-size: .7rem; text-transform: uppercase; letter-spacing: .05em;
      }
      td.vacio::before { content: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      tbody tr, button { transition: none; }
      tbody tr.nueva { animation: none; }
    }`;

// ---------------------------------------------------------------------------
// Página completa
// ---------------------------------------------------------------------------

function renderizarPanel(estado) {
  const f = fragmentos(estado);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0b1120">
  <title>Lead Assistant</title>
  <style>${ESTILOS}
  </style>
</head>
<body>
  <div class="contenedor">
    <header>
      <div class="marca">
        <div class="icono">${ICONO}</div>
        <div>
          <h1>Lead Assistant</h1>
          <p class="subtitulo">Clasificación de leads de GoHighLevel</p>
        </div>
      </div>
      <span class="en-linea"><span class="punto"></span>En línea</span>
    </header>

    <section class="stats" id="tarjetas" aria-label="Resumen">${f.tarjetas}
    </section>

    <ul class="chips" id="chips" aria-label="Estado del servidor">${f.chips}</ul>
${formularioPrueba()}

    <section class="panel">
      <div class="panel-titulo">
        <h2>Últimos ${MAX_LEADS} leads</h2>
        <span class="muted small">Se actualiza cada 10 s</span>
      </div>
      <div class="tabla-scroll">
        <table>
          <thead>
            <tr>
              <th>Recibido</th><th>Contacto</th><th>Categoría</th>
              <th>Motivo</th><th>Respuesta sugerida</th><th>GHL</th>
            </tr>
          </thead>
          <tbody id="filas">${f.filas}
          </tbody>
        </table>
      </div>
    </section>

    <footer>Los leads se guardan solo en memoria y se borran al reiniciar el servidor. Email y teléfono enmascarados.</footer>
  </div>
  <script>${SCRIPT}
  </script>
</body>
</html>`;
}

module.exports = {
  registrarLead,
  completarLead,
  marcarError,
  leadsRecientes,
  resumen,
  renderizarPanel,
  fragmentos,
  crearLeadPrueba,
  escapar,
  reiniciar,
  MAX_LEADS,
  SERVICIOS,
  PRESUPUESTOS,
};
