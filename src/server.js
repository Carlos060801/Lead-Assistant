// Servidor Express de Lead Assistant.
// Recibe los leads que envía el workflow de GHL y responde rápido.
require('dotenv').config();

const express = require('express');
const { clasificarLead } = require('./clasificador');
const ghl = require('./ghl');
const panel = require('./panel');

const PORT = Number(process.env.PORT) || 3000;

// Enmascara un email para los logs: "laura.prueba@ejemplo.com" -> "la***@ejemplo.com"
function enmascararEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) return '(sin email)';
  const [usuario, dominio] = email.split('@');
  return `${usuario.slice(0, 2)}***@${dominio}`;
}

// Enmascara un teléfono para los logs: "+573000000001" -> "***0001"
function enmascararTelefono(telefono) {
  if (typeof telefono !== 'string' || telefono.length < 4) return '(sin teléfono)';
  return `***${telefono.slice(-4)}`;
}

// Valida el body del webhook. Devuelve un mensaje de error o null si es válido.
function validarLead(body) {
  if (!body || typeof body !== 'object') return 'El body debe ser un objeto JSON';
  const id = body.contact_id;
  if (typeof id !== 'string' || id.trim() === '') return 'Falta contact_id';
  return null;
}

// GET /salud: comprobación rápida de que el servidor está vivo
function salud(req, res) {
  res.json({ ok: true, dry_run: ghl.esDryRun() });
}

// Estado que muestra el panel: solo sí/no, nunca el valor de un token o clave
function estadoPanel() {
  return {
    dryRun: ghl.esDryRun(),
    usaClaude: Boolean(process.env.ANTHROPIC_API_KEY),
    tieneTokenGhl: Boolean(process.env.GHL_TOKEN),
  };
}

// GET /: panel HTML con el estado y los últimos leads
function mostrarPanel(req, res) {
  res.set('Cache-Control', 'no-store').type('html').send(panel.renderizarPanel(estadoPanel()));
}

// GET /panel/datos: partes del panel que cambian (tarjetas, estado y tabla), ya en HTML
function datosPanel(req, res) {
  res.set('Cache-Control', 'no-store').json(panel.fragmentos(estadoPanel()));
}

// Ejecuta un paso de GHL; si falla, registra el error y devuelve false sin lanzar
async function pasoGhl(nombre, accion) {
  try {
    await accion();
    return true;
  } catch (error) {
    console.error(`[ghl] Falló "${nombre}": ${error.message}`);
    return false;
  }
}

// Clasifica el lead y deja la etiqueta y la nota en el contacto de GHL
async function procesarLead(lead) {
  const inicio = Date.now();
  const clasificacion = await clasificarLead(lead);
  console.log(
    `[webhook] ${lead.contact_id} clasificado como ${clasificacion.categoria} ` +
      `(${clasificacion.fuente}, ${Date.now() - inicio} ms)`
  );

  const etiqueta = ghl.etiquetaPara(clasificacion.categoria);
  const etiquetaOk = await pasoGhl('etiqueta', () => ghl.agregarEtiqueta(lead.contact_id, etiqueta));
  const notaOk = await pasoGhl('nota', () => ghl.agregarNota(lead.contact_id, ghl.textoNota(clasificacion)));

  console.log(
    `[webhook] ${lead.contact_id} terminado en ${Date.now() - inicio} ms ` +
      `(etiqueta: ${etiquetaOk ? 'ok' : 'falló'}, nota: ${notaOk ? 'ok' : 'falló'})`
  );
  return { clasificacion, etiqueta, ghl: { etiqueta: etiquetaOk, nota: notaOk } };
}

// Lanza el procesamiento sin esperarlo. Cualquier error queda registrado
// y nunca se convierte en un rechazo de promesa sin manejar.
// El resultado se guarda en el panel.
function procesarEnSegundoPlano(lead, registro) {
  return procesarLead(lead)
    .then((resultado) => panel.completarLead(registro, resultado))
    .catch((error) => {
      panel.marcarError(registro);
      console.error(`[webhook] Error procesando ${lead.contact_id}: ${error.message}`);
    });
}

// Flujo común del webhook y del formulario de prueba: registra el lead en el panel
// (con email y teléfono ya enmascarados) y lanza el procesamiento.
// Devuelve el registro y una promesa que se cumple cuando termina (nunca falla).
function aceptarLead(lead) {
  const { contact_id, first_name, email, phone } = lead;
  const emailOculto = enmascararEmail(email);
  const telefonoOculto = enmascararTelefono(phone);
  console.log(`[webhook] Lead recibido contact_id=${contact_id} email=${emailOculto} tel=${telefonoOculto}`);

  const registro = panel.registrarLead({
    contact_id,
    nombre: typeof first_name === 'string' ? first_name : '',
    email: emailOculto,
    telefono: telefonoOculto,
  });
  return { registro, terminado: procesarEnSegundoPlano(lead, registro) };
}

// POST /webhook/lead: recibe el lead desde GHL.
// Si el body es válido responde 200 de inmediato y procesa el lead después,
// así GHL no corta por tiempo ni reintenta aunque Claude o GHL tarden o fallen.
function recibirLead(req, res) {
  const error = validarLead(req.body);
  if (error) {
    console.warn(`[webhook] Petición rechazada: ${error}`);
    return res.status(400).json({ ok: false, error });
  }

  res.status(200).json({ ok: true, recibido: true, contact_id: req.body.contact_id, dry_run: ghl.esDryRun() });
  aceptarLead(req.body);
}

// POST /panel/lead-prueba: lo usa el formulario del panel.
// Valida los campos, genera un contact_id de prueba y pasa por el mismo flujo del
// webhook. A diferencia del webhook, espera el resultado para mostrarlo enseguida.
// (Express 4 no captura errores de funciones async, por eso el try/catch.)
async function registrarLeadPrueba(req, res) {
  try {
    const { lead, error } = panel.crearLeadPrueba(req.body);
    if (error) return res.status(400).json({ ok: false, error });

    const { registro, terminado } = aceptarLead(lead);
    await terminado;

    return res.status(200).json({
      ok: true,
      contact_id: lead.contact_id,
      categoria: registro.categoria || null,
      estado: registro.estado,
      fragmentos: panel.fragmentos(estadoPanel()),
    });
  } catch (error) {
    console.error(`[panel] Error registrando lead de prueba: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error interno al registrar el lead.' });
  }
}

// Responde 400 si el JSON viene mal formado, en vez de un error 500
function manejarErrores(err, req, res, next) {
  if (err.type === 'entity.parse.failed') {
    console.warn('[webhook] JSON inválido en el body');
    return res.status(400).json({ ok: false, error: 'JSON inválido' });
  }
  console.error('[servidor] Error inesperado:', err.message);
  return res.status(500).json({ ok: false, error: 'Error interno' });
}

function crearApp() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.get('/', mostrarPanel);
  app.get('/panel/datos', datosPanel);
  app.post('/panel/lead-prueba', registrarLeadPrueba);
  app.get('/salud', salud);
  app.post('/webhook/lead', recibirLead);
  app.use(manejarErrores);
  return app;
}

// Solo escucha si se ejecuta directamente (permite importar la app en pruebas)
if (require.main === module) {
  crearApp().listen(PORT, () => {
    console.log(`Lead Assistant escuchando en http://localhost:${PORT} (DRY_RUN=${ghl.esDryRun()})`);
  });
}

module.exports = { crearApp, validarLead, enmascararEmail, enmascararTelefono };
