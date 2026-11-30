// Pruebas del clasificador con node --test.
// No llaman a la API real de Claude: el modo Claude se prueba contra un servidor
// local falso que imita la respuesta de /v1/messages.
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const leadCaliente = require('../ejemplos/lead-caliente.json');
const leadFrio = require('../ejemplos/lead-frio.json');
const { clasificarLead, clasificarPorReglas, normalizar } = require('../src/clasificador');

// Lead tibio ficticio: presupuesto medio, sin urgencia ni desinterés
const leadTibio = {
  contact_id: 'TEST_CONTACT_003',
  first_name: 'Ana',
  servicio: 'App móvil',
  presupuesto: '1 a 10 millones',
  mensaje: 'Quisiera saber cómo trabajan para una app.',
};

// Comprueba la forma del resultado que espera el resto del proyecto
function verificarForma(resultado) {
  assert.ok(['caliente', 'tibio', 'frio'].includes(resultado.categoria));
  assert.equal(typeof resultado.motivo, 'string');
  assert.ok(resultado.motivo.length > 0);
  assert.equal(typeof resultado.respuesta_sugerida, 'string');
  assert.ok(resultado.respuesta_sugerida.length > 0);
}

describe('normalizar', () => {
  test('quita tildes y pasa a minúsculas', () => {
    assert.equal(normalizar('Cotización URGENTE, Mañana'), 'cotizacion urgente, manana');
  });

  test('acepta valores vacíos', () => {
    assert.equal(normalizar(undefined), '');
    assert.equal(normalizar(null), '');
  });
});

describe('clasificador por reglas', () => {
  test('ejemplos/lead-caliente.json es caliente', () => {
    const r = clasificarPorReglas(leadCaliente);
    verificarForma(r);
    assert.equal(r.categoria, 'caliente');
    assert.equal(r.fuente, 'reglas');
    assert.match(r.motivo, /presupuesto alto/);
    assert.match(r.motivo, /urgencia/);
  });

  test('ejemplos/lead-frio.json es frio', () => {
    const r = clasificarPorReglas(leadFrio);
    verificarForma(r);
    assert.equal(r.categoria, 'frio');
    assert.match(r.motivo, /poco interés/);
  });

  test('un lead con presupuesto medio y sin señales es tibio', () => {
    const r = clasificarPorReglas(leadTibio);
    verificarForma(r);
    assert.equal(r.categoria, 'tibio');
  });

  test('la respuesta sugerida saluda al lead por su nombre y menciona el servicio', () => {
    const r = clasificarPorReglas(leadCaliente);
    assert.match(r.respuesta_sugerida, /Laura/);
    assert.match(r.respuesta_sugerida, /Automatización con IA/);
  });

  test('la respuesta sugerida no incluye email ni teléfono', () => {
    for (const lead of [leadCaliente, leadFrio]) {
      const r = clasificarPorReglas(lead);
      assert.ok(!r.respuesta_sugerida.includes(lead.email));
      assert.ok(!r.respuesta_sugerida.includes(lead.phone));
    }
  });

  test('detecta palabras escritas sin tildes ni mayúsculas', () => {
    const r = clasificarPorReglas({
      ...leadTibio,
      mensaje: 'NECESITO una COTIZACION urgente',
    });
    assert.equal(r.categoria, 'caliente');
  });

  test('no se confunde con palabras parecidas ("hoyo" no es "hoy")', () => {
    const r = clasificarPorReglas({ ...leadTibio, presupuesto: '', mensaje: 'Tengo un hoyo en el jardín' });
    assert.equal(r.categoria, 'frio');
    assert.doesNotMatch(r.motivo, /urgencia/);
  });

  test('un lead sin campos opcionales no rompe el clasificador', () => {
    const r = clasificarPorReglas({ contact_id: 'TEST_CONTACT_004' });
    verificarForma(r);
    assert.equal(r.categoria, 'frio');
  });
});

describe('clasificarLead sin ANTHROPIC_API_KEY', () => {
  let claveOriginal;
  before(() => {
    claveOriginal = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });
  after(() => {
    if (claveOriginal !== undefined) process.env.ANTHROPIC_API_KEY = claveOriginal;
  });

  test('usa las reglas', async () => {
    const r = await clasificarLead(leadCaliente);
    assert.equal(r.fuente, 'reglas');
    assert.equal(r.categoria, 'caliente');
  });
});

describe('clasificarLead con Claude (servidor falso local)', () => {
  let servidor;
  let respuestaFalsa; // (body) => { status, json }
  let ultimoBody;
  const entornoOriginal = {};

  // Respuesta con la forma de un mensaje de la API de Claude
  function mensajeClaude(texto, stopReason = 'end_turn') {
    return {
      status: 200,
      json: {
        id: 'msg_prueba',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: texto === null ? [] : [{ type: 'text', text: texto }],
        stop_reason: stopReason,
        usage: { input_tokens: 10, output_tokens: 10 },
      },
    };
  }

  before(async () => {
    servidor = http.createServer((req, res) => {
      let datos = '';
      req.on('data', (c) => (datos += c));
      req.on('end', () => {
        ultimoBody = JSON.parse(datos || '{}');
        const { status, json } = respuestaFalsa(ultimoBody);
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(json));
      });
    });
    await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));

    for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']) entornoOriginal[k] = process.env[k];
    process.env.ANTHROPIC_API_KEY = 'sk-ant-prueba';
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${servidor.address().port}`;
  });

  const consoleErrorOriginal = console.error;

  after(() => {
    console.error = consoleErrorOriginal;
    servidor.close();
    for (const [k, v] of Object.entries(entornoOriginal)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  beforeEach(() => {
    ultimoBody = null;
    // Silencia el console.error esperado cuando se prueba el respaldo
    console.error = () => {};
  });

  test('devuelve la clasificación de Claude cuando el JSON es válido', async () => {
    respuestaFalsa = () =>
      mensajeClaude(JSON.stringify({
        categoria: 'tibio',
        motivo: 'Interés real sin urgencia.',
        respuesta_sugerida: 'Hola Laura, ¿agendamos una llamada?',
      }));
    const r = await clasificarLead(leadCaliente);
    assert.equal(r.fuente, 'claude');
    assert.equal(r.categoria, 'tibio');
    assert.equal(r.motivo, 'Interés real sin urgencia.');
  });

  test('envía solo nombre, servicio, presupuesto y mensaje (sin email ni teléfono)', async () => {
    respuestaFalsa = () =>
      mensajeClaude(JSON.stringify({ categoria: 'caliente', motivo: 'x', respuesta_sugerida: 'y' }));
    await clasificarLead(leadCaliente);
    const enviado = JSON.stringify(ultimoBody);
    assert.ok(!enviado.includes(leadCaliente.email), 'no debe enviar el email');
    assert.ok(!enviado.includes(leadCaliente.phone), 'no debe enviar el teléfono');
    assert.ok(enviado.includes(leadCaliente.mensaje.slice(0, 20)), 'debe enviar el mensaje');
    assert.equal(ultimoBody.output_config.format.type, 'json_schema');
  });

  test('usa reglas si Claude devuelve una categoría inválida', async () => {
    respuestaFalsa = () =>
      mensajeClaude(JSON.stringify({ categoria: 'templado', motivo: 'x', respuesta_sugerida: 'y' }));
    const r = await clasificarLead(leadCaliente);
    assert.equal(r.fuente, 'reglas');
    assert.equal(r.categoria, 'caliente');
  });

  test('usa reglas si Claude devuelve texto que no es JSON', async () => {
    respuestaFalsa = () => mensajeClaude('esto no es json');
    const r = await clasificarLead(leadFrio);
    assert.equal(r.fuente, 'reglas');
    assert.equal(r.categoria, 'frio');
  });

  test('usa reglas si Claude declina (stop_reason refusal)', async () => {
    respuestaFalsa = () => mensajeClaude(null, 'refusal');
    const r = await clasificarLead(leadFrio);
    assert.equal(r.fuente, 'reglas');
  });

  test('usa reglas si la API responde con error HTTP', async () => {
    respuestaFalsa = () => ({
      status: 400,
      json: { type: 'error', error: { type: 'invalid_request_error', message: 'mal' } },
    });
    const r = await clasificarLead(leadCaliente);
    assert.equal(r.fuente, 'reglas');
    assert.equal(r.categoria, 'caliente');
  });
});
