# Paso a paso: Lead Assistant

Tiempo estimado: 3 a 4 horas en total. Usa solo datos ficticios.

---

## Parte A · Subcuenta de GoHighLevel (≈1,5 h)

Si no tienes cuenta, abre la prueba gratis de GoHighLevel (14 días) y crea una subcuenta llamada **"Agencia Demo"**.

1. **Campos personalizados** (Configuración > Campos personalizados):
   - `Servicio` (desplegable): Página web, App móvil, Automatización con IA, Ciberseguridad
   - `Presupuesto` (desplegable): Menos de 1 millón, 1 a 10 millones, Más de 10 millones
   - `Mensaje` (texto largo)
2. **Formulario** (Sitios > Formularios): "Cotiza tu proyecto" con nombre, email, teléfono y los 3 campos anteriores.
3. **Pipeline** (Oportunidades > Pipelines): "Ventas" con las etapas:
   Nuevo lead → Contactado → Propuesta enviada → Ganado / Perdido
4. **Calendario** (opcional): "Reunión de diagnóstico", 30 minutos.
5. **Workflow 1: "Nuevo lead → Claude"**
   - Disparador: *Form Submitted* (formulario "Cotiza tu proyecto")
   - Acción: *Add Tag* `nuevo-lead`
   - Acción: *Webhook* → URL de tu servidor + `/webhook/lead` (ver parte C). Agrega en el body: contact_id, first_name, email, phone y los 3 campos personalizados.
   - Acción: *Send Email* de agradecimiento al lead.
6. **Workflow 2: "Lead caliente"**
   - Disparador: *Contact Tag Added* = `lead-caliente`
   - Acción: *Create/Update Opportunity* en "Ventas", etapa "Nuevo lead"
   - Acción: *Internal Notification* al asesor (tu correo).
7. **Private Integration** (Configuración > Private Integrations): crea una con permisos de contactos (ver y editar) y copia el token. **No lo muestres en el video.**

---

## Parte B · Construirlo con Claude Code (≈1,5 h)

1. Crea una carpeta `lead-assistant`, copia dentro `CLAUDE.md` y la carpeta `ejemplos/`, y ejecuta:
   ```bash
   git init
   claude
   ```
2. Dale a Claude Code estas peticiones **una por una**. Revisa lo que propone antes de aceptar y haz un commit después de cada una:

   **Petición 1**
   > Lee el CLAUDE.md. Crea el package.json, el .gitignore (incluye .env y node_modules), un .env.example y el servidor Express en src/server.js con GET /salud y POST /webhook/lead que valide contact_id.

   **Petición 2**
   > Crea src/clasificador.js. Si hay ANTHROPIC_API_KEY, que use la API de Claude para devolver JSON con categoria (caliente/tibio/frio), motivo y respuesta_sugerida. Si no hay clave, que use reglas por palabras clave, urgencia y presupuesto.

   **Petición 3**
   > Crea src/ghl.js con funciones para agregar etiqueta y nota a un contacto usando la API v2 de GHL. Respeta DRY_RUN. Conéctalo al webhook.

   **Petición 4**
   > Escribe pruebas con node --test para el clasificador usando los JSON de ejemplos/. Ejecútalas y corrige lo que falle.

   **Petición 5**
   > Agrega un README.md en español con qué hace el proyecto, cómo instalarlo, cómo probarlo con curl y cómo conectarlo al workflow de GHL.

3. Prueba local con `DRY_RUN=true`:
   ```bash
   npm install
   npm start
   # en otra terminal:
   curl -X POST http://localhost:3000/webhook/lead \
     -H "Content-Type: application/json" \
     -d @ejemplos/lead-caliente.json
   ```

---

## Parte C · Conectarlo de verdad (opcional, ≈30 min)

1. Pon `DRY_RUN=false` y tu `GHL_TOKEN` en `.env`.
2. Expón tu servidor con `ngrok http 3000` o `cloudflared tunnel --url http://localhost:3000`, y pega esa URL en la acción Webhook del Workflow 1.
3. Llena el formulario con un contacto ficticio y revisa que en GHL aparezcan la etiqueta, la nota y la oportunidad.

---

## Guion del video (2 videos de ≈4 min)

**Video 1 · GoHighLevel**
1. Quién eres y qué es la subcuenta (20 s)
2. Campos personalizados → formulario → pipeline (1 min)
3. Workflow 1 y Workflow 2, explicando el disparador y cada acción (1,5 min)
4. Un contacto de prueba con su etiqueta, su nota y su oportunidad (1 min)
5. Qué mejorarías (20 s)

**Video 2 · Claude Code**
1. Qué problema resuelve el proyecto (20 s)
2. Abre el `CLAUDE.md` y explica por qué le das contexto a Claude (40 s)
3. Abre `claude` en la terminal y haz una petición pequeña en vivo, por ejemplo: "agrega un log que muestre cuánto tardó la clasificación" (1,5 min)
4. Muestra `git log --oneline`, el código y el curl funcionando (1 min)
5. Cómo trabajas: revisas lo que propone, pruebas y haces commit (20 s)

**Antes de grabar:** cierra el `.env`, oculta los tokens y usa solo los contactos ficticios.
