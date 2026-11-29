# Lead Assistant

Servidor pequeño que conecta **GoHighLevel (GHL)** con **Claude**.

## Qué hace
1. Un lead llena un formulario en una subcuenta de GHL.
2. Un workflow de GHL envía los datos del contacto por webhook a este servidor (`POST /webhook/lead`).
3. El servidor clasifica el lead como `caliente`, `tibio` o `frio` y redacta una respuesta corta en español.
   - Si existe `ANTHROPIC_API_KEY`, usa la API de Claude.
   - Si no existe, usa un clasificador simple por reglas (palabras clave y presupuesto), para que el proyecto funcione sin costo.
4. Usa la API v2 de GHL para:
   - agregar la etiqueta `lead-caliente`, `lead-tibio` o `lead-frio` al contacto
   - agregar una nota con la clasificación, el motivo y la respuesta sugerida
5. El workflow de GHL usa esa etiqueta para seguir: si es caliente, crea una oportunidad y avisa al asesor.

## Stack
- Node.js 20+, Express, sin TypeScript
- `fetch` nativo (sin axios)
- `dotenv` para variables de entorno
- Pruebas con `node --test`

## API de GoHighLevel (v2)
- Base: `https://services.leadconnectorhq.com`
- Headers: `Authorization: Bearer ${GHL_TOKEN}`, `Version: 2021-07-28`, `Content-Type: application/json`
- Etiquetas: `POST /contacts/{contactId}/tags` con `{ "tags": ["lead-caliente"] }`
- Notas: `POST /contacts/{contactId}/notes` con `{ "body": "texto" }`
- El token es de una Private Integration de la subcuenta (Configuración > Private Integrations), con permisos de contactos.

## Variables de entorno (.env, nunca se sube a git)
- `PORT=3000`
- `GHL_TOKEN=` token de la Private Integration
- `ANTHROPIC_API_KEY=` opcional
- `DRY_RUN=true` si es `true`, no llama a GHL; solo muestra en consola lo que haría

## Reglas para Claude Code
- Responder y comentar el código en español.
- Funciones pequeñas, un archivo por responsabilidad: `src/server.js`, `src/clasificador.js`, `src/ghl.js`.
- Nunca imprimir tokens ni datos personales completos en los logs; enmascarar el email y el teléfono.
- Validar el body del webhook: si falta `contact_id`, responder 400.
- Si GHL o Claude fallan, registrar el error y responder 200 a GHL para que no reintente sin fin.
- Solo datos de prueba ficticios en `ejemplos/`.
