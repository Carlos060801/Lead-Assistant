# Lead Assistant

Servidor pequeño en Node.js que conecta **GoHighLevel (GHL)** con **Claude** para clasificar los leads que llegan por un formulario y sugerir una respuesta.

## Qué hace

1. Un lead llena el formulario "Cotiza tu proyecto" en una subcuenta de GHL.
2. Un workflow de GHL envía los datos del contacto por webhook a `POST /webhook/lead`.
3. El servidor responde `200` de inmediato y procesa el lead en segundo plano:
   - Lo clasifica como **caliente**, **tibio** o **frio**, con un motivo y una respuesta sugerida en español.
     - Con `ANTHROPIC_API_KEY` usa la API de Claude (`claude-opus-5-5`).
     - Sin clave, o si Claude falla, usa reglas por presupuesto, urgencia, intención de compra y señales de desinterés (sin costo).
   - Con la API v2 de GHL agrega al contacto la etiqueta `lead-caliente`, `lead-tibio` o `lead-frio`.
   - Agrega una nota con la clasificación, el motivo y la respuesta sugerida.
4. Un segundo workflow de GHL usa la etiqueta para seguir: si es `lead-caliente`, crea una oportunidad y avisa al asesor.

```
Formulario GHL ──> Workflow 1 ──webhook──> Lead Assistant ──> Claude o reglas
                                                 │
                       etiqueta + nota  <────────┘
                             │
                 Workflow 2 (lead-caliente) ──> oportunidad + aviso al asesor
```

## Estructura

| Archivo | Responsabilidad |
|---|---|
| `src/server.js` | Servidor Express: `GET /`, `GET /salud`, `POST /webhook/lead` y las rutas del panel (`GET /panel/datos`, `POST /panel/lead-prueba`) |
| `src/panel.js` | Panel HTML con el estado, los últimos 10 leads (en memoria) y el formulario de lead de prueba |
| `src/clasificador.js` | Clasificación con Claude o por reglas |
| `src/ghl.js` | Etiquetas y notas con la API v2 de GHL (respeta `DRY_RUN`) |
| `test/` | Pruebas con `node --test` del clasificador y del panel |
| `ejemplos/` | Leads de prueba **ficticios** |

## Instalación

Requisitos: **Node.js 20 o superior**.

```bash
git clone https://github.com/Carlos060801/Lead-Assistant.git
cd Lead-Assistant
npm install
cp .env.example .env      # en PowerShell: Copy-Item .env.example .env
```

Edita `.env`:

| Variable | Para qué sirve |
|---|---|
| `PORT` | Puerto del servidor (por defecto `3000`) |
| `GHL_TOKEN` | Token de la Private Integration de la subcuenta, con permisos de contactos |
| `ANTHROPIC_API_KEY` | Opcional. Si está vacío se usa el clasificador por reglas |
| `DRY_RUN` | `true`: no llama a GHL, solo muestra en consola lo que haría |

> El archivo `.env` está en `.gitignore`. Nunca lo subas a git ni lo muestres en pantalla.

Inicia el servidor:

```bash
npm start          # o npm run dev para reiniciar solo al guardar cambios
```

## Cómo probarlo con curl

Con `DRY_RUN=true` en el `.env` puedes probar todo sin tocar GHL.

```bash
# ¿Está vivo?
curl http://localhost:3000/salud

# Lead caliente de ejemplo
curl -X POST http://localhost:3000/webhook/lead \
  -H "Content-Type: application/json" \
  -d @ejemplos/lead-caliente.json

# Lead tibio de ejemplo
curl -X POST http://localhost:3000/webhook/lead \
  -H "Content-Type: application/json" \
  -d @ejemplos/lead-tibio.json

# Lead frío de ejemplo
curl -X POST http://localhost:3000/webhook/lead \
  -H "Content-Type: application/json" \
  -d @ejemplos/lead-frio.json

# Sin contact_id: responde 400
curl -X POST http://localhost:3000/webhook/lead \
  -H "Content-Type: application/json" \
  -d '{"email":"sin.id@ejemplo.com"}'
```

> En PowerShell usa `curl.exe` en lugar de `curl` y escribe cada comando en una sola línea.

El webhook responde enseguida:

```json
{ "ok": true, "recibido": true, "contact_id": "TEST_CONTACT_001", "dry_run": true }
```

La clasificación se ve en la consola del servidor (el email y el teléfono salen enmascarados):

```
[webhook] Lead recibido contact_id=TEST_CONTACT_001 email=la***@ejemplo.com tel=***0001
[webhook] TEST_CONTACT_001 clasificado como caliente (reglas, 2 ms)
[ghl] DRY_RUN: POST /contacts/TEST_CONTACT_001/tags {"tags":["lead-caliente"]}
[ghl] DRY_RUN: POST /contacts/TEST_CONTACT_001/notes con una nota de 365 caracteres: ...
[webhook] TEST_CONTACT_001 terminado en 3 ms (etiqueta: ok, nota: ok)
```

### Panel en el navegador

Abre [http://localhost:3000/](http://localhost:3000/) para ver un panel oscuro con tarjetas del total de leads y cuántos hay calientes, tibios y fríos, el estado del servidor (modo DRY_RUN, si hay token de GHL, si se usa Claude o reglas) y los **últimos 10 leads** con su categoría, motivo, respuesta sugerida y si la etiqueta y la nota se agregaron. La tabla y las tarjetas se actualizan solas cada 10 segundos, sin recargar la página.

- Los leads se guardan solo en memoria: al reiniciar el servidor, el panel queda vacío.
- El email y el teléfono se guardan y se muestran enmascarados; nunca se muestran tokens ni claves.

#### Registrar lead de prueba

En el mismo panel hay un formulario con nombre, email, teléfono, servicio, presupuesto y mensaje (mismas opciones que el formulario de GHL). Al enviarlo:

1. El servidor valida los campos y genera un `contact_id` de prueba, por ejemplo `TEST_UI_MX2M0ZA26EN6`.
2. El lead pasa por **el mismo flujo del webhook**: clasificación, etiqueta y nota (simuladas con `DRY_RUN=true`).
3. La tabla y las tarjetas se actualizan sin recargar la página y la fila nueva se resalta.

Usa solo datos ficticios. El formulario llama a `POST /panel/lead-prueba`, y la página refresca sus datos con `GET /panel/datos`.

> Si expones el servidor con ngrok o cloudflared, el panel también queda público para quien tenga la URL. Muestra nombres y datos enmascarados de tus leads, y cualquiera podría usar el formulario (con `ANTHROPIC_API_KEY`, cada envío es una llamada a Claude con costo). Compártela con cuidado.
>
> Con `DRY_RUN=false`, los leads de prueba también intentan escribir en GHL; como su `contact_id` no existe allí, la etiqueta y la nota fallarán (✕) y quedará el error en el log.

### Pruebas automáticas

```bash
npm test
```

Prueban el clasificador con los JSON de `ejemplos/` y el panel (enmascarado, límite de 10, HTML escapado). El modo Claude se prueba contra un servidor local falso, así que no gastan dinero ni necesitan internet.

## Cómo conectarlo al workflow de GHL

### 1. Crea el token

En la subcuenta: **Configuración > Private Integrations** > nueva integración con permisos de contactos (ver y editar). Copia el token en `GHL_TOKEN` y pon `DRY_RUN=false` en el `.env`.

### 2. Expón tu servidor a internet

GHL necesita una URL pública. Para pruebas locales:

```bash
ngrok http 3000
# o
cloudflared tunnel --url http://localhost:3000
```

Copia la URL `https://...` que te muestra.

### 3. Workflow 1: "Nuevo lead → Claude"

- **Disparador:** *Form Submitted*, formulario "Cotiza tu proyecto".
- **Acción:** *Add Tag* `nuevo-lead`.
- **Acción:** *Webhook* (o *Custom Webhook*):
  - Método: `POST`
  - URL: `https://TU-URL-PUBLICA/webhook/lead`
  - Body en JSON. Inserta los valores con el selector de campos de GHL:

    ```json
    {
      "contact_id": "{{contact.id}}",
      "first_name": "{{contact.first_name}}",
      "email": "{{contact.email}}",
      "phone": "{{contact.phone}}",
      "servicio": "<campo personalizado Servicio>",
      "presupuesto": "<campo personalizado Presupuesto>",
      "mensaje": "<campo personalizado Mensaje>"
    }
    ```

  `contact_id` es obligatorio; si falta, el servidor responde `400`. Las claves `servicio`, `presupuesto` y `mensaje` deben llamarse exactamente así.
- **Acción:** *Send Email* de agradecimiento al lead.

### 4. Workflow 2: "Lead caliente"

- **Disparador:** *Contact Tag Added* = `lead-caliente`.
- **Acción:** *Create/Update Opportunity* en el pipeline "Ventas", etapa "Nuevo lead".
- **Acción:** *Internal Notification* al asesor.

### 5. Prueba de punta a punta

Llena el formulario con un contacto **ficticio** y revisa en GHL que el contacto tenga la etiqueta, la nota y, si es caliente, la oportunidad. En la consola del servidor verás cada paso.

## Comportamiento ante errores

- Si el body es válido, GHL siempre recibe `200` al instante, para que no reintente sin fin.
- Si Claude falla (red, error HTTP, negativa o JSON inválido), se registra el error y se usan las reglas.
- Si GHL falla (token inválido, contacto inexistente, red), se registra el error y se sigue con el siguiente paso.
- Los logs nunca muestran tokens y enmascaran el email y el teléfono.
- A Claude solo se le envían nombre, servicio, presupuesto y mensaje.

Limitación: el lead se procesa en memoria después de responder; si el servidor se reinicia en ese momento, ese lead no se reintenta.
