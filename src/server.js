// Servidor Express de Lead Assistant.
// Recibe los leads que envía el workflow de GHL y responde rápido.
require('dotenv').config();

const express = require('express');

const PORT = Number(process.env.PORT) || 3000;
const DRY_RUN = process.env.DRY_RUN === 'true';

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
  res.json({ ok: true, dry_run: DRY_RUN });
}

// POST /webhook/lead: recibe el lead desde GHL
function recibirLead(req, res) {
  const error = validarLead(req.body);
  if (error) {
    console.warn(`[webhook] Petición rechazada: ${error}`);
    return res.status(400).json({ ok: false, error });
  }

  const { contact_id, email, phone } = req.body;
  console.log(
    `[webhook] Lead recibido contact_id=${contact_id} ` +
      `email=${enmascararEmail(email)} tel=${enmascararTelefono(phone)}`
  );

  // Aquí se conectarán el clasificador (src/clasificador.js) y GHL (src/ghl.js).
  return res.status(200).json({ ok: true, contact_id });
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
  app.get('/salud', salud);
  app.post('/webhook/lead', recibirLead);
  app.use(manejarErrores);
  return app;
}

// Solo escucha si se ejecuta directamente (permite importar la app en pruebas)
if (require.main === module) {
  crearApp().listen(PORT, () => {
    console.log(`Lead Assistant escuchando en http://localhost:${PORT} (DRY_RUN=${DRY_RUN})`);
  });
}

module.exports = { crearApp, validarLead, enmascararEmail, enmascararTelefono };
