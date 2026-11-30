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

// Devuelve el número que muestra la tarjeta con ese título
function valorTarjeta(html, titulo) {
  const m = html.match(new RegExp(`stat-titulo">${titulo}</span>\\s*<span class="stat-valor">(\\d+)<`));
  assert.ok(m, `no se encontró la tarjeta "${titulo}"`);
  return Number(m[1]);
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
    assert.match(html, /<h1>Lead Assistant<\/h1>/);
    assert.match(html, /<svg/, 'el encabezado debe tener un ícono');
    assert.match(html, /En línea/);
    assert.match(html, /DRY_RUN/);
    assert.match(html, /<span>Clasificador<\/span><strong>Reglas/);
    assert.match(html, /<span>Token de GHL<\/span><strong>Falta/);
    assert.match(html, /Todavía no ha llegado ningún lead/);
    for (const titulo of ['Leads recibidos', 'Calientes', 'Tibios', 'Fríos']) {
      assert.equal(valorTarjeta(html, titulo), 0);
    }
  });

  test('muestra categoría, motivo y respuesta sugerida de cada lead', async () => {
    await enviarLead(leadCaliente);
    await enviarLead(leadFrio);
    await esperarProcesados();

    const html = await leerPanel();
    assert.match(html, /class="badge badge-caliente">Caliente/);
    assert.match(html, /class="badge badge-frio">Frío/);
    assert.match(html, /presupuesto alto/);
    assert.match(html, /¡Hola Laura!/);
    assert.equal(valorTarjeta(html, 'Leads recibidos'), 2);
  });

  test('las tarjetas cuentan calientes, tibios y fríos', async () => {
    const tibio = {
      ...leadFrio,
      contact_id: 'TEST_CONTACT_003',
      first_name: 'Ana',
      presupuesto: '1 a 10 millones',
      mensaje: 'Quisiera saber cómo trabajan.',
    };
    for (const lead of [leadCaliente, leadCaliente, tibio, leadFrio]) await enviarLead(lead);
    await esperarProcesados();

    const html = await leerPanel();
    assert.equal(valorTarjeta(html, 'Leads recibidos'), 4);
    assert.equal(valorTarjeta(html, 'Calientes'), 2);
    assert.equal(valorTarjeta(html, 'Tibios'), 1);
    assert.equal(valorTarjeta(html, 'Fríos'), 1);
    assert.match(html, /50% de los clasificados/);
    assert.match(html, /class="badge badge-tibio">Tibio/);
  });

  test('no carga librerías ni archivos externos y se adapta al celular', async () => {
    const html = await leerPanel();
    // Solo se permite un <script> en línea propio, nunca uno con src
    assert.doesNotMatch(html, /<link\b|<script\b[^>]*\bsrc=|@import|src="http|href="http/i);
    assert.equal(html.match(/<script\b/g).length, 1);
    assert.match(html, /name="viewport"/);
    assert.match(html, /@media \(max-width: 720px\)/);
    assert.match(html, /tbody tr:nth-child\(even\)/);
    assert.match(html, /tbody tr:hover/);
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
    const ids = [...html.matchAll(/data-contact-id="(TEST_PANEL_\d+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, panel.MAX_LEADS);
    assert.equal(ids[0], 'TEST_PANEL_12');
    assert.equal(ids.at(-1), 'TEST_PANEL_03');
    // Las tarjetas cuentan todos los leads, no solo los 10 visibles
    assert.equal(valorTarjeta(html, 'Leads recibidos'), 12);
    assert.equal(valorTarjeta(html, 'Fríos'), 12);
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

describe('Formulario "Registrar lead de prueba"', () => {
  // Campos como los envía el formulario del panel (datos ficticios)
  const camposCaliente = {
    nombre: 'Marta',
    email: 'marta.prueba@ejemplo.com',
    telefono: '+573000000009',
    servicio: 'Ciberseguridad',
    presupuesto: 'Más de 10 millones',
    mensaje: 'Necesitamos una cotización urgente esta semana.',
  };

  function enviarFormulario(campos) {
    return fetch(`${base}/panel/lead-prueba`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(campos),
    });
  }

  test('la página tiene el formulario con las opciones de GHL y ya no se recarga sola', async () => {
    const html = await leerPanel();
    assert.match(html, /Registrar lead de prueba/);
    assert.match(html, /<form id="form-prueba"/);
    for (const campo of ['nombre', 'email', 'telefono', 'servicio', 'presupuesto', 'mensaje']) {
      assert.match(html, new RegExp(`name="${campo}"`), `falta el campo ${campo}`);
    }
    for (const opcion of [...panel.SERVICIOS, ...panel.PRESUPUESTOS]) {
      assert.ok(html.includes(`<option value="${opcion}">`), `falta la opción ${opcion}`);
    }
    // Una recarga automática borraría lo que se está escribiendo
    assert.doesNotMatch(html, /http-equiv="refresh"/);
  });

  test('registra el lead con un contact_id de prueba y devuelve la tabla actualizada', async () => {
    const respuesta = await enviarFormulario(camposCaliente);
    assert.equal(respuesta.status, 200);
    const datos = await respuesta.json();

    assert.equal(datos.ok, true);
    assert.match(datos.contact_id, /^TEST_UI_[A-Z0-9]+$/);
    assert.equal(datos.categoria, 'caliente');
    assert.equal(datos.estado, 'listo');

    // La fila nueva viene en los fragmentos, para mostrarla sin recargar
    assert.ok(datos.fragmentos.filas.includes(`data-contact-id="${datos.contact_id}"`));
    assert.match(datos.fragmentos.filas, /badge-caliente/);
    assert.match(datos.fragmentos.filas, /¡Hola Marta!/);
    assert.equal(valorTarjeta(datos.fragmentos.tarjetas, 'Calientes'), 1);
  });

  test('pasa por el mismo flujo del webhook (panel y etiqueta/nota en GHL)', async () => {
    const datos = await (await enviarFormulario(camposCaliente)).json();
    const [registro] = panel.leadsRecientes();
    assert.equal(registro.contact_id, datos.contact_id);
    assert.equal(registro.fuente, 'reglas');
    assert.deepEqual(registro.ghl, { etiqueta: true, nota: true });
  });

  test('enmascara el email y el teléfono escritos en el formulario', async () => {
    const datos = await (await enviarFormulario(camposCaliente)).json();
    const todo = JSON.stringify(datos) + JSON.stringify(panel.leadsRecientes()) + (await leerPanel());
    assert.ok(!todo.includes(camposCaliente.email), 'no debe aparecer el email completo');
    assert.ok(!todo.includes(camposCaliente.telefono), 'no debe aparecer el teléfono completo');
    assert.match(datos.fragmentos.filas, /ma\*\*\*@ejemplo\.com · \*\*\*0009/);
  });

  test('cada lead de prueba recibe un contact_id distinto', async () => {
    const ids = new Set();
    for (let i = 0; i < 5; i++) ids.add((await (await enviarFormulario(camposCaliente)).json()).contact_id);
    assert.equal(ids.size, 5);
  });

  test('rechaza campos inválidos con 400 y un mensaje, sin registrar nada', async () => {
    const casos = [
      [{ ...camposCaliente, nombre: '  ' }, /nombre/],
      [{ ...camposCaliente, mensaje: '' }, /mensaje/],
      [{ ...camposCaliente, servicio: 'Otro' }, /servicio/],
      [{ ...camposCaliente, presupuesto: 'Infinito' }, /presupuesto/],
      [{ ...camposCaliente, email: 'no-es-email' }, /email/],
      [{ ...camposCaliente, telefono: 'abc' }, /teléfono/],
      [{ ...camposCaliente, mensaje: 'x'.repeat(1001) }, /largo/],
    ];
    for (const [campos, mensaje] of casos) {
      const respuesta = await enviarFormulario(campos);
      assert.equal(respuesta.status, 400);
      assert.match((await respuesta.json()).error, mensaje);
    }
    assert.equal(panel.leadsRecientes().length, 0);
  });

  test('email y teléfono son opcionales', async () => {
    const respuesta = await enviarFormulario({ ...camposCaliente, email: '', telefono: '' });
    assert.equal(respuesta.status, 200);
  });

  test('escapa el HTML escrito en el formulario', async () => {
    const datos = await (await enviarFormulario({ ...camposCaliente, nombre: '<img src=x onerror=alert(1)>' })).json();
    assert.ok(!datos.fragmentos.filas.includes('<img'));
    assert.match(datos.fragmentos.filas, /&lt;img src=x onerror=alert\(1\)&gt;/);
  });

  test('GET /panel/datos devuelve tarjetas, estado y tabla para refrescar sin recargar', async () => {
    await enviarLead(leadFrio);
    await esperarProcesados();
    const respuesta = await fetch(`${base}/panel/datos`);
    assert.equal(respuesta.status, 200);
    const f = await respuesta.json();
    assert.deepEqual(Object.keys(f).sort(), ['chips', 'filas', 'tarjetas']);
    assert.equal(valorTarjeta(f.tarjetas, 'Fríos'), 1);
    assert.match(f.filas, /TEST_CONTACT_002/);
    assert.match(f.chips, /DRY_RUN/);
  });
});
