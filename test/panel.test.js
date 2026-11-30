// Pruebas del panel GET / levantando la app en un puerto libre.
// Usa DRY_RUN y el clasificador por reglas: no llama a GHL ni a Claude.
// Se asignan vacías (no se borran) para que dotenv no cargue las claves reales del .env.
process.env.DRY_RUN = 'true';
process.env.ANTHROPIC_API_KEY = '';
process.env.GHL_TOKEN = '';

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const leadCaliente = require('../ejemplos/lead-caliente.json');
const leadFrio = require('../ejemplos/lead-frio.json');
const { crearApp } = require('../src/server');
const panel = require('../src/panel');

let servidor;
let base;

before(async () => {
  // Silencia los logs del servidor durante las pruebas
  console.log = () => {};
  console.warn = () => {};
  await new Promise((ok) => {
    servidor = crearApp().listen(0, '127.0.0.1', ok);
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(() => servidor.close());

beforeEach(() => panel.reiniciar());

function enviarLead(lead) {
  return fetch(`${base}/webhook/lead`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(lead),
  });
}

// Espera a que todos los leads en memoria terminen de procesarse en segundo plano
async function esperarProcesados() {
  for (let i = 0; i < 100; i++) {
    if (panel.leadsRecientes().every((l) => l.estado !== 'procesando')) return;
    await new Promise((ok) => setTimeout(ok, 10));
  }
  throw new Error('Los leads no terminaron de procesarse');
}

async function leerPanel() {
  const respuesta = await fetch(`${base}/`);
  assert.equal(respuesta.status, 200);
  assert.match(respuesta.headers.get('content-type'), /text\/html/);
  return respuesta.text();
}

describe('GET /', () => {
  test('sin leads muestra el estado del servidor y un aviso', async () => {
    const html = await leerPanel();
    assert.match(html, /en línea/);
    assert.match(html, /DRY_RUN/);
    assert.match(html, /Clasificador: <strong>reglas/);
    assert.match(html, /Token de GHL: <strong>falta/);
    assert.match(html, /Todavía no ha llegado ningún lead/);
  });

  test('muestra categoría, motivo y respuesta sugerida de cada lead', async () => {
    await enviarLead(leadCaliente);
    await enviarLead(leadFrio);
    await esperarProcesados();

    const html = await leerPanel();
    assert.match(html, /class="cat caliente">caliente/);
    assert.match(html, /class="cat frio">frio/);
    assert.match(html, /presupuesto alto/);
    assert.match(html, /¡Hola Laura!/);
    assert.match(html, /Leads recibidos: <strong>2/);
  });

  test('enmascara email y teléfono', async () => {
    await enviarLead(leadCaliente);
    await esperarProcesados();

    const html = await leerPanel();
    assert.ok(!html.includes(leadCaliente.email), 'no debe mostrar el email completo');
    assert.ok(!html.includes(leadCaliente.phone), 'no debe mostrar el teléfono completo');
    assert.match(html, /la\*\*\*@ejemplo\.com/);
    assert.match(html, /\*\*\*0001/);
  });

  test('no guarda en memoria el email ni el teléfono completos', async () => {
    await enviarLead(leadCaliente);
    await esperarProcesados();
    const guardado = JSON.stringify(panel.leadsRecientes());
    assert.ok(!guardado.includes(leadCaliente.email));
    assert.ok(!guardado.includes(leadCaliente.phone));
  });

  test('muestra solo los últimos 10, el más nuevo primero', async () => {
    for (let i = 1; i <= 12; i++) {
      await enviarLead({ ...leadFrio, contact_id: `TEST_PANEL_${String(i).padStart(2, '0')}` });
    }
    await esperarProcesados();

    const html = await leerPanel();
    const ids = [...html.matchAll(/TEST_PANEL_\d+/g)].map((m) => m[0]);
    assert.equal(ids.length, panel.MAX_LEADS);
    assert.equal(ids[0], 'TEST_PANEL_12');
    assert.equal(ids.at(-1), 'TEST_PANEL_03');
    assert.match(html, /Leads recibidos: <strong>12/);
  });

  test('escapa el HTML que venga en los datos del lead', async () => {
    await enviarLead({ ...leadCaliente, first_name: '<script>alert(1)</script>' });
    await esperarProcesados();

    const html = await leerPanel();
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  });

  test('un body sin contact_id no aparece en el panel', async () => {
    const respuesta = await enviarLead({ email: 'sin.id@ejemplo.com' });
    assert.equal(respuesta.status, 400);
    const html = await leerPanel();
    assert.match(html, /Todavía no ha llegado ningún lead/);
  });
});
