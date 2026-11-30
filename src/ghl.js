// Cliente mínimo de la API v2 de GoHighLevel: etiquetas y notas de contactos.
// Con DRY_RUN=true no llama a GHL; solo muestra en consola lo que haría.

const BASE_URL = 'https://services.leadconnectorhq.com';
const VERSION_API = '2021-07-28';
const TIEMPO_LIMITE_MS = 10_000;

// Se lee en cada llamada para que un cambio en el entorno (o en pruebas) se respete
function esDryRun() {
  return process.env.DRY_RUN === 'true';
}

function encabezados() {
  return {
    Authorization: `Bearer ${process.env.GHL_TOKEN}`,
    Version: VERSION_API,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

// Hace un POST a GHL. Lanza un error con el código HTTP si la respuesta no es 2xx.
// El mensaje de error nunca incluye el token.
async function postGhl(ruta, cuerpo) {
  if (!process.env.GHL_TOKEN) {
    throw new Error('Falta GHL_TOKEN en el .env');
  }

  const respuesta = await fetch(`${BASE_URL}${ruta}`, {
    method: 'POST',
    headers: encabezados(),
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
  });

  if (!respuesta.ok) {
    const detalle = (await respuesta.text()).slice(0, 300);
    throw new Error(`GHL respondió HTTP ${respuesta.status} en ${ruta}: ${detalle}`);
  }
  return respuesta.json().catch(() => ({}));
}

// Ruta segura: el contactId va codificado para que no altere la URL
function rutaContacto(contactId, recurso) {
  return `/contacts/${encodeURIComponent(contactId)}/${recurso}`;
}

// Agrega una etiqueta al contacto, por ejemplo "lead-caliente"
async function agregarEtiqueta(contactId, etiqueta) {
  const ruta = rutaContacto(contactId, 'tags');
  const cuerpo = { tags: [etiqueta] };

  if (esDryRun()) {
    console.log(`[ghl] DRY_RUN: POST ${ruta} ${JSON.stringify(cuerpo)}`);
    return { dryRun: true };
  }
  const resultado = await postGhl(ruta, cuerpo);
  console.log(`[ghl] Etiqueta "${etiqueta}" agregada a ${contactId}`);
  return resultado;
}

// Agrega una nota de texto al contacto
async function agregarNota(contactId, texto) {
  const ruta = rutaContacto(contactId, 'notes');
  const cuerpo = { body: texto };

  if (esDryRun()) {
    console.log(`[ghl] DRY_RUN: POST ${ruta} con una nota de ${texto.length} caracteres:\n${texto}`);
    return { dryRun: true };
  }
  const resultado = await postGhl(ruta, cuerpo);
  console.log(`[ghl] Nota agregada a ${contactId}`);
  return resultado;
}

// Etiqueta que dispara el workflow de GHL: lead-caliente, lead-tibio o lead-frio
function etiquetaPara(categoria) {
  return `lead-${categoria}`;
}

// Texto de la nota con la clasificación, el motivo y la respuesta sugerida
function textoNota(clasificacion) {
  return [
    `Clasificación: ${clasificacion.categoria.toUpperCase()} (${clasificacion.fuente})`,
    `Motivo: ${clasificacion.motivo}`,
    '',
    'Respuesta sugerida:',
    clasificacion.respuesta_sugerida,
  ].join('\n');
}

module.exports = { agregarEtiqueta, agregarNota, etiquetaPara, textoNota, esDryRun };
