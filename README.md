# 🏠 Tareitas

Web app móvil para que **Poli** y **Julita** lleven la cuenta de las tareas de casa, como un juego:

- **Hacer**: busca una tarea y pulsa **Añadir**. Cada tarea tiene puntos: cuanto más lenta o aburrida, más puntos.
- **Estadísticas**: qué ha hecho cada uno en la última **semana** o el último **mes**, con comparativa y detalle.
- **Catálogo**: entre los dos podéis añadir todas las tareas de casa y asignarles su puntuación (1–30).

## Acceso

Cada persona entra con su PIN:

| Usuario | PIN por defecto |
|---------|-----------------|
| Poli    | `1234` |
| Julita  | `5678` |

Cambiádlo en el ⚙️ (se guarda hasheado, no en texto plano).

> ⚠️ El PIN es una puerta de juego, no una seguridad real: es una app familiar. Los datos no están cifrados en tránsito si no usas el servidor compartido.

## Desplegar en Vercel

```bash
# Opción 1: desde el panel de Vercel
# New Project → importa este repositorio → Deploy

# Opción 2: CLI
npm i -g vercel
vercel deploy
```

No hace falta build: es HTML/CSS/JS estático + una función serverless opcional.

### Configurar Upstash (sincronización compartida)

1. En Vercel: **Settings → Environment Variables** (aplica a Production, Preview y Development).
2. Añade las dos variables (no pegues el token en el repo; usa `.env.example` como guía):
   - `UPSTASH_REDIS_REST_URL` = `https://exotic-fly-259194.upstash.io`
   - `UPSTASH_REDIS_REST_TOKEN` = el token de tu base de datos en Upstash
3. **Redeploy** el proyecto. La app leerá/escribirá en `/api/data` y Poli y Julita compartirán catálogo y estadísticas.

> Verificado: PING/SET/GET contra esa URL y el endpoint `api/data.js` han sido probados con un token real (sin guardarlo en el proyecto).

## Datos: ¿local o compartido?

Por defecto cada móvil guarda sus datos en su propio `localStorage`. La app funciona, pero **cada uno verá solo sus tareas**.

Para que Poli y Julita compartan un mismo catálogo y estadísticas:

1. En Vercel: **Storage → Create → Upstash for Redis**.
2. La integración añade automáticamente `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`.
3. Redesplegar. La app intentará leer/escribir en `/api/data`; si el servidor no responde, sigue en modo local sin romperse.

## Probar en local

```bash
python3 -m http.server 8000
# http://localhost:8000
```

(`api/data.js` solo funciona desplegado en Vercel; en local se usa el modo local.)

## PWA

`manifest.webmanifest` + `sw.js` permiten "Añadir a pantalla de inicio" en móvil y usar la app sin conexión (el cascarón se cachea; los datos quedan en local).

## Estructura

- `index.html` — interfaz (login, 3 pestañas, modal de PIN)
- `styles.css` — móvil-first, navegación inferior
- `app.js` — lógica: búsqueda, puntuaciones, estadísticas (7/30 días), catálogo
- `api/data.js` — endpoint opcional de sincronización (Upstash Redis)
- `sw.js`, `manifest.webmanifest`, `icon.svg` — PWA
