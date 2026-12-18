# Organizador · Guía de instalación

Todo se hace desde Windows y el iPhone, y no cuesta dinero. Calcula una hora la primera vez.

Resumen de cómo funciona:

- La app es una página web que se instala en el iPhone como si fuera una app.
- Tus datos se guardan **en el propio iPhone**, con una copia automática en tu Google Drive.
- Los avisos te llegan desde la app de **Google Calendar**, porque la app crea ahí tus exámenes, entregas y tareas con hora, cada uno con sus avisos.
- Los widgets se hacen con la app gratuita **Scriptable**, que lee esos mismos calendarios.

---

## 1. Publicar la app en GitHub Pages (gratis)

1. Crea una cuenta en <https://github.com> si no tienes.
2. Arriba a la derecha, pulsa **+ → New repository**.
   - Nombre: `organizador`
   - Marca **Public**. Solo se ve el código; tus datos nunca están ahí.
   - Pulsa **Create repository**.
3. En el repositorio nuevo, pulsa **uploading an existing file**. Arrastra **el contenido** de la carpeta `organizador` (no la carpeta en sí): `index.html`, `sw.js`, `manifest.webmanifest` y las carpetas `css`, `js`, `icons` y `widget`. Pulsa **Commit changes**.
4. Ve a **Settings → Pages**:
   - En *Source*, elige **Deploy from a branch**.
   - En *Branch*, elige **main** y **/ (root)**, y pulsa **Save**.
5. Espera 1-2 minutos. Tu app estará en:
   `https://TU-USUARIO.github.io/organizador/`
   (cambia TU-USUARIO por tu nombre de usuario de GitHub, en minúsculas).

## 2. Dar permiso a la app en Google (Client ID)

1. Entra en <https://console.cloud.google.com> con tu cuenta de Gmail.
2. Arriba, en el selector de proyectos, pulsa **Proyecto nuevo**, ponle de nombre `Organizador` y créalo. Asegúrate de que queda seleccionado.
3. Activa las 3 APIs. En el buscador de arriba, busca cada una y pulsa **Habilitar**:
   - **Google Calendar API**
   - **Gmail API**
   - **Google Drive API**
4. Busca **Google Auth Platform** (o "Pantalla de consentimiento de OAuth") y pulsa **Comenzar**:
   - Nombre de la app: `Organizador`. Correo de asistencia: el tuyo.
   - Tipo de usuarios (*Audience*): **Externo**.
   - Datos de contacto: tu correo. Acepta y **Crear**.
5. En **Público** (*Audience*) → **Usuarios de prueba** → **Add users**: añade **tu propio Gmail**. Sin esto, Google no te dejará entrar.
6. En **Clientes** (*Clients*) → **Crear cliente**:
   - Tipo: **Aplicación web**.
   - **Orígenes de JavaScript autorizados**: `https://TU-USUARIO.github.io`
   - **URIs de redireccionamiento autorizados**: `https://TU-USUARIO.github.io/organizador/`
     (con la barra `/` del final; la app te muestra esta dirección exacta en Ajustes).
   - Pulsa **Crear** y copia el **ID de cliente** (termina en `.apps.googleusercontent.com`).

> La app queda en "modo prueba", que es lo normal para uso personal. Al conectar, Google te avisará de que "no ha verificado esta app": pulsa **Continuar**, porque la app es tuya. Por seguridad, el permiso dura 1 hora y la app lo renueva sola al abrirla; no tienes que volver a dar permisos.

## 3. Instalarla en el iPhone

1. Abre `https://TU-USUARIO.github.io/organizador/` en **Safari** (tiene que ser Safari).
2. Pulsa **Compartir** (cuadrado con flecha) → **Añadir a pantalla de inicio** → **Añadir**.
3. Ábrela **siempre desde el icono**. La versión de Safari guarda sus datos aparte.
4. Dentro de la app, pulsa ⚙️ (arriba a la derecha en "Hoy"):
   - Pega el **Client ID** y pulsa fuera del campo para que se guarde.
   - Pulsa **Conectar con Google**, elige tu cuenta y acepta los permisos (Calendar, Gmail para leer y Drive para la copia).
   - Pon las fechas de **inicio y fin del cuatrimestre**, para que las clases se repitan en Calendar.

Si al conectar te quedas en una pantalla de Google sin volver a la app, ciérrala del todo (desliza hacia arriba), ábrela otra vez desde el icono y vuelve a pulsar Conectar.

## 4. Gmail: la etiqueta "Uni"

La app solo lee los correos que tengan la etiqueta **Uni**, que se pone sola con un filtro de Gmail.

1. En el ordenador, abre Gmail y en el buscador escribe, por ejemplo:
   `from:(@umh.es)`
   o los correos concretos: `from:(profe1@umh.es OR profe2@umh.es)`
2. Pulsa el icono de filtros (a la derecha del buscador) → **Crear filtro**.
3. Marca **Aplicar la etiqueta** → **Nueva etiqueta** → `Uni`. Marca también **Aplicar el filtro también a las conversaciones que coincidan**. Pulsa **Crear filtro**.

Consejo: pon el correo de cada profesor en su asignatura. Así, al convertir un correo en entrega o examen, la app elige la asignatura sola.

## 5. Avisos (notificaciones)

1. Instala **Google Calendar** desde la App Store e inicia sesión con tu cuenta.
2. Acepta las notificaciones.

Los avisos ya vienen configurados:

- **Exámenes:** 7 días antes y el día antes.
- **Entregas:** el día antes y 1 hora antes. Cuando la marcas como "Entregada", los avisos se quitan.
- **Tareas con hora:** un aviso a esa hora. Las tareas sin hora no avisan.
- **Gimnasio:** sin avisos.

Si también tienes Google añadido al Calendario del iPhone y te llegan avisos repetidos, quita las alertas del Calendario del iPhone en *Ajustes → Notificaciones → Calendario*.

## 6. Widgets (Scriptable)

**a) Que el iPhone vea los calendarios de la app**

1. *Ajustes del iPhone → Calendario → Cuentas → Añadir cuenta → Google*. Entra y activa **Calendarios**.
2. En el ordenador, abre <https://calendar.google.com/calendar/syncselect> y marca los tres: **Organizador · Uni**, **Organizador · Tareas** y **Organizador · Gimnasio**. Pulsa **Guardar**.
   Sin este paso, el iPhone solo ve tu calendario principal.

   Esos calendarios aparecen después de la primera sincronización de la app.

**b) Instalar el widget**

1. Instala **Scriptable** (gratis) desde la App Store.
2. En el iPhone, abre en Safari:
   `https://TU-USUARIO.github.io/organizador/widget/Organizador-widget.js`
   Selecciona todo el texto y **cópialo**.
3. En Scriptable, pulsa **+**, pega el texto y cambia el nombre del script (arriba) a `Organizador`. Pulsa ▶️ una vez y acepta el permiso de **Calendario**.
4. Mantén pulsada la pantalla de inicio → **+** → busca **Scriptable**:
   - Añade el **pequeño**. Mantenlo pulsado → *Editar widget* → *Script*: **Organizador**.
   - Añade el **mediano** y haz lo mismo.

El widget se actualiza solo cada 15 minutos aproximadamente (lo decide el iPhone).

## 7. Primeros pasos en la app

1. **Ajustes:** fechas del cuatrimestre.
2. **Uni → +:** crea tus asignaturas con color, profesor, correo, horario y ponderación (partes, % y nota mínima).
3. **Gimnasio:** elige tus días. El objetivo del mes se calcula solo, pero puedes cambiarlo.
4. Usa el botón azul **+** para añadir tareas, entregas y exámenes.
5. En **Tareas**, desliza a la derecha para completar y a la izquierda para borrar.

## 8. Copias de seguridad

- Con Google conectado, se guarda una copia en tu Drive (en una carpeta oculta que solo ve esta app), como mucho una vez por hora.
- *Ajustes → Exportar archivo* guarda una copia en tu iPhone cuando quieras.
- Si cambias de móvil: instala la app, conecta Google y pulsa *Restaurar de Drive*.

## 9. Si algún día cambias algo del código

1. Sube los archivos cambiados a GitHub (*Add file → Upload files*).
2. En `sw.js`, cambia `VERSION` (por ejemplo, `org-1.0.1`). En `js/app.js`, cambia `APP_VERSION`.
3. Abre la app dos veces: la primera descarga la versión nueva y la segunda ya la usa.

## Problemas frecuentes

| Problema | Solución |
|---|---|
| "Error 400: redirect_uri_mismatch" | La dirección del paso 2.6 no es exactamente la que muestra Ajustes. Cópiala tal cual, con la `/` final. |
| "Acceso bloqueado / app no verificada" sin botón de continuar | No te has añadido como usuario de prueba (paso 2.5). |
| Sale "Toca para sincronizar con Google" | La sesión caducó y la app no pudo renovarla sola. Tócalo y listo. |
| Correo: "No existe la etiqueta Uni" | Crea el filtro del paso 4, o cambia el nombre de la etiqueta en Ajustes. |
| El widget dice que no encuentra los calendarios | Revisa el paso 6a (syncselect) y espera unos minutos a que el iPhone sincronice. |
| No llegan los avisos | Revisa que la app Google Calendar tiene permiso de notificaciones y tu sesión iniciada. |
