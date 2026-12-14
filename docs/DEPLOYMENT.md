# Despliegue de SisPasantías

Guía para poner SisPasantías en producción. Arquitectura objetivo:

```
   Navegador
      │  https://<frontend>.vercel.app
      ▼
  ┌─────────────┐   /api/*  (rewrite same-origin, vercel.json)
  │   Vercel    │ ───────────────────────────────►  ┌──────────────┐
  │  (frontend  │                                   │    Render    │
  │   Vite SPA) │   /uploads/public/*  (transición) │  (backend    │
  └─────────────┘ ─────────────────────────────────►│   Express)   │
                                                    └──────┬───────┘
                                          DATABASE_URL     │      S3 API
                                          (pooled, SSL)    │
                                                    ┌──────▼───────┐   ┌───────────────────────┐
                                                    │     Neon     │   │  Cloudflare R2        │
                                                    │  PostgreSQL  │   │  bucket privado (CV)  │
                                                    └──────────────┘   │  bucket público (img) │
                                                                       └───────────────────────┘
```

**Por qué el proxy de Vercel:** la sesión va en una cookie `HttpOnly` y el CSRF es
double-submit (el frontend lee la cookie `csrf_token` con `document.cookie`). Si el
navegador llamara directo de `*.vercel.app` a `*.onrender.com`, ese JS no podría leer
la cookie de otro dominio y **todo POST/PUT/PATCH daría 403**; además varios navegadores
bloquean cookies de terceros. Con el rewrite `/api/*` → Render, el navegador ve la API
como **same-origin**: `SameSite=Lax` alcanza y el CSRF funciona sin cambios.

---

## 1. Requisitos previos

- Cuenta en Neon, Render, Vercel y Cloudflare (R2 activado).
- Node 22 local (`.nvmrc` → `22`) para correr comandos y tests.
- El repo en GitHub (Render y Vercel se conectan al repo).

---

## 2. Orden exacto de despliegue

### (a) Cloudflare R2 — dos buckets

1. R2 → **Create bucket** → `sispasantias-privado` (CV, cartas). **NO** habilitar acceso
   público.
2. R2 → **Create bucket** → `sispasantias-publico` (fotos de perfil, logos).
   → *Settings* → **Public access** → habilitar el dominio `r2.dev` **o** conectar un
   dominio propio (`cdn.tudominio.edu`). Esa URL es `S3_PUBLIC_BASE_URL` (sin barra final).
3. R2 → **Manage R2 API Tokens** → **Create API token** → permiso *Object Read & Write*
   sobre **ambos** buckets. Anotar *Access Key ID* y *Secret Access Key*.
4. El endpoint es `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` (aparece en la pantalla
   del token). Ese es `S3_ENDPOINT`.
5. **Versionado / retención:** configurarlo en cada bucket por separado (R2 → *Settings*).
   Un backup de PostgreSQL **no** incluye los objetos de R2.

### (b) Neon — PostgreSQL

1. Crear proyecto + base (`sispasantias`).
2. Copiar la **connection string _pooled_** (la que dice `-pooler` en el host y termina
   en `?sslmode=require`). Esa es `DATABASE_URL`.
   ```
   postgresql://usuario:password@ep-xxxx-pooler.<region>.aws.neon.tech/sispasantias?sslmode=require
   ```
3. Extensiones: las crean las migraciones (`003` → `pgcrypto`, `010` → `pg_trgm`). El rol
   por defecto de Neon tiene permiso `CREATE EXTENSION`. Si por algún motivo no, correr
   una vez en el SQL Editor de Neon:
   ```sql
   CREATE EXTENSION IF NOT EXISTS pgcrypto;
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   ```
4. **No** importar `schema.sql` a mano — la base arranca vacía y las migraciones la
   construyen (paso d).

### (c) Render — backend

1. Render → **New** → **Blueprint** → conectar el repo. Render lee `render.yaml`.
2. Render pide los valores de las variables `sync: false` — cargarlas (ver
   [tabla de variables](#4-tabla-de-variables)). Para `CLIENT_URL` / `ALLOWED_ORIGINS`
   se puede poner un placeholder temporal (`https://example.vercel.app`) y corregirlo en
   el paso (g).
3. **Primer deploy — cargar el admin:** cambiar temporalmente el *Build Command* del
   servicio a:
   ```
   npm ci && npm run db:migrate && npm run db:seed:admin
   ```
   Requiere `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` seteadas (el seed aborta si
   faltan). Es **idempotente** (no duplica el admin).
4. Deploy. Verificar en los logs: "Conexión a PostgreSQL establecida" y
   "Servidor escuchando".
5. **Volver el Build Command a:**
   ```
   npm ci && npm run db:migrate
   ```
   (así los deploys siguientes solo migran).
6. Anotar la URL pública del servicio: `https://sispasantias-api.onrender.com`. Setear
   `PUBLIC_URL` con ese valor.

> **Shell de Render:** si el plan no da acceso a Shell, la única forma de correr
> comandos one-off es a través del Build Command (como arriba). **No** crear un endpoint
> HTTP de seed ni rutas administrativas ocultas.

### (d) Migraciones

Corren solas en el Build Command (`npm run db:migrate` → runner Umzug con
`pg_advisory_lock`). Para verificar el estado desde tu máquina apuntando a Neon:

```bash
cd backend
DATABASE_URL='postgresql://...-pooler...?sslmode=require' DB_SSL=true \
  npm run db:migrate:status
```

### (e) Admin

Ya cargado en el paso (c.3). Para verificar: intentar login en el frontend (paso h) con
`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.

### (f) Vercel — frontend

1. Vercel → **Add New Project** → importar el repo.
2. **Root Directory:** `frontend`.
3. Framework preset: **Vite** (Install `npm ci`, Build `npm run build`, Output `dist` —
   ya está en `frontend/vercel.json`).
4. **Environment Variables → Production:** `VITE_API_URL` = `/api`.
   (En Preview/Development podés dejarlo sin setear o `/api`.)
5. **No** poner secretos en variables `VITE_*` — quedan embebidas en el bundle y son
   públicas.
6. Deploy. Anotar la URL: `https://<proyecto>.vercel.app`.

### (g) URL definitiva del backend en `vercel.json`

1. Editar `frontend/vercel.json` y reemplazar **las dos** ocurrencias de
   `https://REEMPLAZAR-URL-DE-RENDER.onrender.com` por la URL real de Render del
   paso (c.6). **Sin barra final.**
2. Commit + push.
3. En Render, corregir `CLIENT_URL` y `ALLOWED_ORIGINS` con la URL real de Vercel del
   paso (f.6) (sin barra final).

### (h) Redeploy final

1. Vercel redeploya solo con el push del paso (g). Si no, **Redeploy** manual.
2. En Render, **Manual Deploy** → *Deploy latest commit* (para tomar `CLIENT_URL` /
   `ALLOWED_ORIGINS` nuevas).

### (i) Smoke tests

Ver [checklist](#10-checklist-de-smoke-tests).

---

## 3. Flujo de instalación resumido

**Deploys de rutina (después del primer deploy):**
```
npm ci
npm run db:migrate
```

### A. Crear el administrador real

1. En Render, configurar `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` (Environment).
2. Ejecutar **una vez** `npm run db:seed:admin` (en el primer deploy, ver §2(c).3 —
   temporalmente en el `buildCommand`, después revertirlo).
3. Verificar: `npm run db:admin:status -- --email=<el email configurado>` — confirma
   que existe, rol `admin`, `activo`/`habilitado` en `true`. Nunca muestra el hash.
4. `SEED_ADMIN_PASSWORD` puede quedar seteada en Render (no se vuelve a usar
   automáticamente — `db:seed:admin` nunca modifica una contraseña existente) o
   retirarse si operativamente es preferible no dejarla persistida; cualquiera de
   las dos opciones es segura.
5. Para cambiar la contraseña del admin más adelante: **no** editar
   `SEED_ADMIN_PASSWORD` y re-correr el seed (no tiene efecto). Usar el flujo normal
   de recuperación — "¿Olvidaste tu contraseña?" en `/login` — o `/cambiar-password`
   ya logueado.
6. La contraseña del admin real **nunca** se muestra en ninguna pantalla de demo.

### A.1 Segundo administrador (opcional)

Para dar de alta un segundo admin (p. ej. un compañero de equipo, con su propia
cuenta — nunca se comparte contraseña entre personas):

1. En Render, configurar `SEED_SECOND_ADMIN_EMAIL` y `SEED_SECOND_ADMIN_PASSWORD`
   (y opcionalmente `SEED_SECOND_ADMIN_NAME` / `SEED_SECOND_ADMIN_LASTNAME`).
   Si `SEED_SECOND_ADMIN_EMAIL` queda vacía, no se crea ningún segundo admin — es
   puramente opcional.
2. Ejecutar `npm run db:seed:admin` de nuevo (mismo mecanismo que el primero — build
   command temporal si no hay Shell, ver arriba). Es **transaccional**: si algo está
   mal configurado (por ejemplo, `SEED_SECOND_ADMIN_EMAIL` seteada sin su password, o
   el email ya pertenece a un usuario con otro rol), el script aborta **sin crear ni
   modificar nada**, ni siquiera el admin primario si ya existía.
3. Verificar con `npm run db:admin:status -- --email=<primario> --email=<segundo>`
   (acepta varios `--email`, o coma-separados).
4. El segundo admin, igual que el primero, **nunca** aparece en `LoginPage` ni en
   `GET /api/demo/status` — esas listas son fijas (3 cuentas demo) y no consultan la
   tabla de usuarios por rol.
5. Si el email ya existe con un rol distinto de `admin`, el script aborta con un error
   claro — **nunca** eleva privilegios automáticamente. Para eso hace falta una acción
   explícita de otro admin desde el panel (`Admin → Usuarios`).

### B. Datos de demostración (solo staging/demo — opcional)

Todos los datos ficticios salen de **dos seeds** y se administran con cinco comandos:

| Comando | Para qué |
|---|---|
| `npm run db:seed:presentacion` | Escenario **dirigido**: la historia navegable de NovaBridge (las 3 cuentas de `LoginPage`). |
| `npm run db:seed:institucional` | **Volumen**: 20 empresas, 80 alumnos, ofertas y postulaciones para estadísticas, filtros, paginación, auditoría y exportaciones. |
| `npm run db:seed:showcase` | Los dos anteriores juntos. |
| `npm run db:showcase:reset` | **Reconstruye**: limpia todos los datos ficticios conocidos (incluidos residuos viejos), vuelve a sembrar y valida. |
| `npm run db:seed:showcase:status` | **Verifica** (solo lectura): conteos + chequeos de coherencia. Sale con código 1 si algo no cumple. |

> El antiguo `db:seed:demo` (`seedDemo.js`) **ya no existe**: fue reemplazado por estos
> seeds. No hay que usarlo ni buscarlo; `db:showcase:reset` limpia los datos que haya
> dejado en una base donde corrió alguna vez.

Los administradores del sistema **no** forman parte de ningún seed de demo: se crean
únicamente con `db:seed:admin` (paso A).

#### B.1 Cargar o reconstruir el showcase

**Nunca en la producción real** salvo una necesidad puntual y consciente:

1. Desplegar el código y correr las migraciones: `npm run db:migrate`. Los seeds **no
   migran**: si falta la migración 020 abortan con un mensaje claro, antes de tocar datos.
2. Confirmar que el admin real ya existe (paso A).
3. Agregar temporalmente `ALLOW_PRODUCTION_DEMO_SEED=true` en las variables de entorno.
4. Ejecutar `npm run db:showcase:reset` (o `db:seed:showcase` si la base nunca tuvo
   datos de demo).
5. Leer el informe final: tiene que terminar en `SHOWCASE COHERENTE`.
6. **Eliminar `ALLOW_PRODUCTION_DEMO_SEED` inmediatamente** — no debe quedar seteada.
7. Confirmar que `SEED_PRESENTACION_ON_BOOT` sigue en `false` (default en `render.yaml`).
8. Verificar `GET /api/demo/status` → `{ enabled: true, accounts: [...3 cuentas...] }` y
   probar el login con las 3 cuentas desde `LoginPage`.

Sin Shell en Render: cambiar temporalmente el *Build Command* a
```
npm ci && npm run db:migrate && npm run db:showcase:reset
```
(con `ALLOW_PRODUCTION_DEMO_SEED=true` seteada), leer el resultado en el log del deploy y
después restaurar el Build Command normal y quitar la variable. Para solo verificar, usar
`npm run db:seed:showcase:status` en su lugar (no necesita la variable: no escribe nada).

#### B.2 Qué limpia el reset — y qué no

`db:showcase:reset` borra **solo** namespaces ficticios explícitos. No usa `DROP`,
`TRUNCATE` ni `DELETE` sin `where`:

| Origen | Cómo se identifica |
|---|---|
| Presentación | `empresa@demo.com`, `reclutador@demo.com`, `alumno@demo.com`, `federico.romero@demo.invalid`, `santiago.herrera@demo.invalid`, los 10 candidatos `@demo.invalid` (lista exacta), la empresa "NovaBridge Soluciones IT" con el CUIT ficticio del seed y la solicitud de empresa demo. También los escenarios **anteriores** por identificadores exactos (`LEGACY_PRESENTACION`): "Delta Innovación IT" y "S.H.I.E.L.D." (solo con ese mismo CUIT), `lucia.ferrari@demo.invalid`, `candidato01..10@demo.invalid`, los 12 emails exactos del elenco anterior de S.H.I.E.L.D. (p. ej. `thor.odinson@demo.invalid`) y la cuenta legacy `sistema@demo.com` (rol admin). Una empresa homónima creada a mano (otro CUIT) nunca se toca. |
| Institucional | Usuarios `@institucional.invalid` y empresas con CUIT `307000000NN`. |
| Antiguo `seedDemo` | Lista **exacta y cerrada** (`backend/src/utils/seedLegacy.js`): 50 emails `nombre.apellido@<empresa>.demo`, 20 alumnos `3700000N@itbeltran.com.ar` (tienen que coincidir email **y** nombre **y** apellido) y 20 razones sociales (solo si todos sus miembros son de esa lista). |

De cada uno borra además lo que cuelga: ofertas, postulaciones, historial, mensajes,
notificaciones, auditoría, perfiles y membresías.

**Nunca borra**: administradores del sistema reales, alumnos importados (aunque su email
sea `@itbeltran.com.ar`), empresas reales (aunque compartan razón social con la lista
legacy, si tienen miembros reales) ni ningún usuario fuera de esos namespaces. Cada
limpieza y cada siembra es transaccional por dataset e idempotente: correrlo dos veces
deja los mismos conteos.

#### B.3 Escenario de presentación — NovaBridge Soluciones IT

Todas las identidades son **ficticias** (nombres y apellidos habituales en Argentina)
y el contenido (ofertas, perfiles, chats, notificaciones) es el de una bolsa de empleo
profesional y realista. La marca de la aplicación sigue siendo SisPasantías.

**Identidad visual de los datos ficticios** (`backend/src/utils/demoIdentidad.js`,
compartido por los dos seeds):

- **Fotos de personas**: toda cuenta que representa a una persona (alumnos,
  egresados, reclutadores y responsables de cuenta) tiene una foto distinta. Salen
  del catálogo de retratos de Random User Generator (`https://randomuser.me/api/portraits/{men|women}/N.jpg`;
  según https://randomuser.me/copyright, "hand picked from the authorized section of
  UI Faces"). Son URLs estáticas: la misma URL devuelve siempre la misma foto. La
  presentación (masculina/femenina) de cada foto viene de la carpeta del catálogo, y
  la de cada persona, de una asignación explícita por nombre de pila
  (`GENERO_POR_NOMBRE`); nunca se infiere nada de la imagen. El elenco de
  presentación tiene cada foto asignada a mano; el dataset institucional usa un
  asignador determinístico que no repite fotos ni usa las del elenco. En alumnos y
  egresados la misma URL va a `Usuario.fotoPerfil` y `Perfil.fotoPerfil`. No se
  crea ninguna fila `Archivo` ni objeto en R2.
- **Logos de empresas**: diseños SVG originales (sin marcas reales), uno por
  empresa, en `frontend/public/demo/logos/<slug>.svg`. `Empresa.logo` guarda la
  ruta relativa `/demo/logos/<slug>.svg`, servida por el mismo origen del frontend
  (Vite en local, Vercel en producción; CSP `img-src 'self'`). Por eso **el frontend
  tiene que estar desplegado con esos archivos** antes (o a la vez) de resembrar.
- La cuenta `admin_empresa` se sigue mostrando como la empresa (logo + razón
  social); su foto personal solo aparece donde se lista a la persona (p. ej. el panel
  de usuarios del admin del sistema). El Avatar conserva el fallback de iniciales.

| | |
|---|---|
| Cuentas públicas (`LoginPage`, password `Demo1234!`) | `empresa@demo.com` (Marcelo Fernández, admin_empresa) · `reclutador@demo.com` (Nicolás Martínez, reclutador) · `alumno@demo.com` (Tomás González, alumno) |
| Resto del elenco (sin login público) | `federico.romero@demo.invalid` (Federico Romero) y `santiago.herrera@demo.invalid` (Santiago Herrera), reclutadores activos · 10 candidatos `@demo.invalid`: Sofía Ramírez, Joaquín Morales, Valentina Chávez, Camila Benítez, Martina Castro, Lucía Navarro, Mateo Álvarez, Lautaro Acosta, Bruno Álvarez, Julieta Medina |
| Equipo | 1 cuenta administradora (Marcelo Fernández) + 3 reclutadores activos (Nicolás, Federico, Santiago) + 1 solicitud de reclutador pendiente (Sebastián Torres, sin cuenta todavía) |
| Empresa | NovaBridge Soluciones IT — Tecnología, seguridad e innovación, Buenos Aires. Aprobada, **nivel de confianza estándar** (explícito) |

Las 7 ofertas cubren todo el ciclo de vida y la moderación:

| Oferta | Responsable | Estado | Moderación |
|---|---|---|---|
| Pasante en Desarrollo Frontend (React) | Nicolás | activa | aprobada |
| Pasante en Desarrollo Backend (Node.js) | Nicolás | activa | aprobada |
| Pasante en Análisis de Datos | Nicolás | activa | pendiente |
| Trainee en QA y Automatización de Pruebas | Federico (reasignada desde Nicolás) | activa | aprobada |
| Pasante en Soporte y Administración de Redes | Federico | pausada | aprobada |
| Pasante en Diseño UX/UI | Santiago | cerrada | aprobada |
| Pasante en Ciberseguridad | **sin responsable** (histórica, a propósito) | activa | rechazada |

El responsable de una oferta (`creadaPorUsuarioId`) es siempre un reclutador activo,
nunca el admin_empresa. La de Ciberseguridad queda sin responsable **a propósito**, para
mostrar "Sin responsable asignado" y la acción de asignar responsable.

**Historia principal de la exposición — Nicolás → Frontend → Tomás → contratado.**
Marcelo Fernández administra NovaBridge; Nicolás Martínez (reclutador) crea "Pasante en Desarrollo
Frontend (React)" → el instituto la aprueba → Tomás González la ve y se postula → Nicolás
recibe la postulación y lo lleva por en revisión → preseleccionado → entrevista →
contratado. El historial de estados, el chat Nicolás ↔ Tomás (coordinación de la
entrevista y aviso de la incorporación), las notificaciones de ambos y la auditoría
cuentan esa misma historia con fechas relativas coherentes (oferta hace 25 días,
aprobada hace 24, postulación hace 14, contratado hace 5).

16 postulaciones (3 del alumno demo + 13 de candidatos sintéticos): 5 en revisión, 3
preseleccionados, 2 en entrevista, 3 contratados y 3 no seleccionados. Tomás tiene
Frontend (Nicolás) → **contratado**, Backend (Nicolás) → en revisión y UX/UI (Santiago) → no
seleccionado: no está contratado en ninguna otra oferta. Federico contrata a Lautaro Acosta
en QA (y tiene a Lucía Navarro en entrevista); Santiago contrató a Julieta Medina en UX/UI.

Chats y notificaciones respetan las reglas reales: hay conversación interna Marcelo ↔ Nicolás
y conversaciones reclutador ↔ candidato (Nicolás ↔ Tomás, Nicolás ↔ Sofía Ramírez, Federico ↔
Lautaro Acosta); **no** hay ninguna admin_empresa ↔ candidato. "Nueva postulación
recibida" y los cambios de estado son de los reclutadores y del alumno; Marcelo recibe
avisos de moderación de ofertas, altas del equipo y mensajes internos.

**Conteos exactos** (migración desde vacío + `db:seed:presentacion` únicamente):

| Tabla | Conteo |
|---|---|
| usuarios | 15 (3 login + Federico + Santiago + 10 candidatos sintéticos) |
| empresas | 1 |
| empresa_usuarios | 4 (1 admin_empresa + 3 reclutadores) |
| ofertas | 7 (6 con responsable + 1 sin responsable) |
| postulaciones | 16 |
| postulacion_historial_estados | 35 |
| mensajes | 22 (4 conversaciones) |
| notificaciones | 38 |
| activity_logs | 20 |
| solicitudes_empresa | 1 (pendiente) |
| solicitudes_reclutador | 4 (3 aprobadas + 1 pendiente) |
| archivos | 0 |

Los usuarios `@demo.invalid` no aparecen en `LoginPage` ni en `GET /api/demo/status` (esa
lista es fija: 3 emails). El dominio `.invalid` está reservado por la RFC 2606 para que
nunca resuelva; las IPs de auditoría usan el rango de documentación `203.0.113.0/24`
(RFC 5737). No se crean filas `Archivo` ni se sube nada a R2: el logo es un SVG estático
del frontend y las fotos, URLs estáticas del catálogo de retratos.

#### B.4 Dataset institucional

Namespace `@institucional.invalid`. Ninguna de sus 139 cuentas tiene login público:
comparten una password **aleatoria por corrida** que el script nunca imprime.

| Tabla | Conteo |
|---|---|
| usuarios | 139 (20 admin_empresa + 39 reclutadores + 80 alumnos/egresados) |
| usuarios rol admin | 0 |
| empresas | 20 (**15 estándar + 5 de confianza**) |
| empresa_usuarios | 59 (2 reclutadores suspendidos) |
| solicitudes_reclutador pendientes | 3 (todas en empresas estándar) |
| ofertas | 39 (una por reclutador; **9 de publicación automática**) |
| postulaciones | 137 |
| postulacion_historial_estados | 305 |
| mensajes | 138 |
| notificaciones | 274 |
| activity_logs | 279 |
| archivos | 0 |

Reglas de diseño (detalle en la cabecera de `backend/src/utils/seedInstitucional.js`):

- Todo determinístico por índice (nunca `Math.random()`): la misma corrida da siempre el
  mismo dataset. 1 de cada 4 empresas es de confianza, siempre las mismas.
- Las ofertas de empresas de confianza nacen `auto_aprobada` (el filtro "Publicación
  automática" de Admin → Ofertas devuelve resultados reales); las de empresas estándar
  mezclan `aprobada` / `pendiente` / `rechazada`.
- El responsable de cada oferta es un reclutador de esa empresa, nunca el admin_empresa.
- Solo hay postulaciones a ofertas visibles (moderación resuelta); el embudo tiene forma
  realista (34 en revisión, 27 preseleccionados, 33 en entrevista, 16 contratados, 27 no
  seleccionados).
- Cronología garantizada por un "reloj lógico" que solo avanza: nunca una postulación
  anterior a su oferta.
- Unos pocos casos especiales: 2 reclutadores suspendidos, 6 usuarios que nunca
  ingresaron y 3 solicitudes de reclutador pendientes.

`npm run db:seed:institucional:clean` limpia este dataset sin volver a sembrarlo.

#### B.5 Verificar — `db:seed:showcase:status`

Solo lectura, sin secretos. Cuenta y además valida la coherencia con las reglas reales:

```
SHOWCASE SISPASANTÍAS

PRESENTACIÓN

✓ Admin empresa demo: 1
✓ Reclutadores activos: 2
✓ Solicitud reclutador pendiente: 1
✓ Candidatos sintéticos: 10
✓ Ofertas: 7 (activas: 5, pausadas: 1, cerradas: 1)
✓ Ofertas con responsable: 6
✓ Ofertas sin responsable intencional: 1
✓ Postulaciones: 16
✓ Chat admin_empresa ↔ alumno/candidatos: 0
✓ Notificación "nueva postulación" al admin_empresa: 0
…
✓ Empresa demo: NovaBridge Soluciones IT
✓ Marcelo Fernández es admin_empresa activo (rol global empresa)
✓ Nicolás Martínez es reclutador activo
✓ Federico Romero es reclutador activo
✓ Santiago Herrera es reclutador activo
✓ Sebastián Torres: solicitud de reclutador pendiente (sin cuenta todavía)
✓ Alumno principal: Tomás González
✓ Historia: "Pasante en Desarrollo Frontend (React)" pertenece a Nicolás Martínez
✓ Historia: estado actual de Tomás González en Frontend = contratado
✓ Historia: historial de Tomás González/Frontend = en_revision → preseleccionado → entrevista → contratado
✓ Historia: chat Nicolás Martínez ↔ Tomás González: 10 mensaje/s
✓ Chat interno Marcelo Fernández ↔ Nicolás Martínez: 6 mensaje/s
✓ Chat Marcelo Fernández (admin_empresa) ↔ Tomás González: 0
✓ Tomás González no recibe notas internas (vista: 0, notificaciones: 0)
✓ Presentación: personas con foto de perfil: 15/15
✓ Presentación: alumnos/egresados con la misma foto en Usuario y Perfil: 11/11
✓ Presentación: empresas con logo: 1/1
…

INSTITUCIONAL

✓ Empresas: 20
✓ Estándar: 15
✓ Confiables: 5
✓ Ofertas publicación automática: 9
…
RESULTADO:
SHOWCASE COHERENTE
```

Un chequeo que no cumple se muestra con `✗` (error) o `⚠` (advertencia) y el resultado
pasa a `SHOWCASE INCOHERENTE`. Chequea, entre otras cosas: que ninguna oferta tenga al
admin_empresa como responsable, que no haya chats admin_empresa ↔ alumno, que el
admin_empresa no reciba "nueva postulación", que ninguna postulación sea anterior a su
oferta, que el historial de estados termine en el estado actual, que no haya ningún rol
`admin` en los namespaces ficticios y que existan empresas de confianza con ofertas de
publicación automática. Además valida la **historia principal** con checks semánticos
(no solo conteos), siempre por email / nombre / relación, nunca por id: NovaBridge Soluciones IT
existe; Marcelo Fernández es admin_empresa activo; Nicolás, Federico y Santiago son reclutadores activos;
Sebastián Torres tiene la solicitud pendiente; Nicolás es responsable de Frontend; Tomás está
postulado y contratado ahí, con el historial completo en orden; existen los chats
Nicolás ↔ Tomás (con mensajes posteriores a la entrevista) y Marcelo ↔ Nicolás; Tomás no recibe
notas internas; Nicolás tiene ofertas
activas, candidatos y avisos de "nueva postulación"; el admin_empresa no recibe
notificaciones operativas de postulaciones ni chatea con Tomás; y Federico y Santiago conservan
ofertas y candidatos propios. En los dos datasets verifica también la **identidad
visual**: toda persona con foto de perfil, la misma foto en `Usuario` y `Perfil` para
alumnos/egresados, y toda empresa con logo.

### C. Qué NO ejecutar contra Neon de producción

- `npm run db:reset:dev` — bloqueado salvo `NODE_ENV=development` + `DB_HOST` local.
- `npm run e2e:seed` (o `npm run e2e`) — bloqueado salvo `DB_HOST` local
  (localhost/127.0.0.1/::1); además siempre opera sobre una base cuyo nombre
  termina en `_e2e`, nunca sobre el nombre tal cual se le pase.
- Los seeds de demo (`db:seed:presentacion`, `db:seed:institucional`, `db:seed:showcase`,
  `db:showcase:reset`) están bloqueados en producción salvo `ALLOW_PRODUCTION_DEMO_SEED=true`.

---

## 4. Tabla de variables

Leyenda: **S** = secreta · **R** = requerida en producción · **O** = opcional.

| Variable | Servicio | R/O | Ejemplo seguro | Descripción | S |
|---|---|---|---|---|---|
| `NODE_ENV` | Render | R | `production` | Activa validación de config, HSTS, cookies Secure. | |
| `PORT` | — | — | *(lo inyecta Render)* | No setear en Render. Local: `5000`. | |
| `DATABASE_URL` | Render | R | `postgresql://u:p@ep-x-pooler.../db?sslmode=require` | Connection string **pooled** de Neon. | S |
| `DB_SSL` | Render | R | `true` | Fuerza TLS. Neon lo exige. | |
| `DB_SSL_NO_VERIFY` | Render | O | *(sin setear)* | `true` = no verificar el cert del server. Neon tiene cert válido → dejar sin setear. | |
| `DB_POOL_MAX` | Render | O | `5` | Máx. conexiones del pool. Default 5. | |
| `DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD` | local | — | `localhost` / `5432` / `pasantias_db` / `postgres` / … | Solo desarrollo local (si no hay `DATABASE_URL`). | S (password) |
| `JWT_SECRET` | Render | R | *(48 bytes hex aleatorios, ≥32 chars)* | Firma del JWT de sesión. **Nuevo, distinto del de dev.** | S |
| `JWT_EXPIRES_IN` | Render | O | `7d` | Vencimiento del JWT. | |
| `CLIENT_URL` | Render | R | `https://sispasantias.vercel.app` | URL del frontend. Links de emails + fallback CORS. HTTPS. Sin barra final. | |
| `ALLOWED_ORIGINS` | Render | R | `https://sispasantias.vercel.app` | Orígenes CORS (coma-separados, sin `*`, sin barra final). | |
| `PUBLIC_URL` | Render | R si `STORAGE_BACKEND=local` | `https://sispasantias-api.onrender.com` | URL pública del backend. Con `s3` no es obligatoria. | |
| `COOKIE_SECURE` | Render | R | `true` | Flag Secure en las cookies. | |
| `COOKIE_SAMESITE` | Render | R | `lax` | `lax` con el proxy same-origin. | |
| `COOKIE_DOMAIN` | Render | R | *(vacío)* | Vacío con el proxy. | |
| `TRUST_PROXY` | Render | R | `1` | 1 proxy delante (Render). Necesario para `req.ip` / rate limit / auditoría / `req.protocol`. | |
| `STORAGE_BACKEND` | Render | R | `s3` | `local` (disco) o `s3` (R2/S3). | |
| `S3_ENDPOINT` | Render | R si `s3` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` | Endpoint S3 de R2. | S (contiene el account id) |
| `S3_REGION` | Render | O | `auto` | R2: `auto`. | |
| `S3_BUCKET` | Render | R si `s3` | `sispasantias-privado` | Bucket privado (CV, cartas). | |
| `S3_PUBLIC_BUCKET` | Render | R si `s3` | `sispasantias-publico` | Bucket público (fotos, logos). | |
| `S3_ACCESS_KEY_ID` | Render | R si `s3` | *(del token R2)* | Credencial con acceso a ambos buckets. | S |
| `S3_SECRET_ACCESS_KEY` | Render | R si `s3` | *(del token R2)* | | S |
| `S3_FORCE_PATH_STYLE` | Render | O | `false` | `true` solo si el proveedor lo requiere. | |
| `S3_PUBLIC_BASE_URL` | Render | R si `s3` | `https://cdn.tudominio.edu` o `https://pub-xxxx.r2.dev` | Dominio público del bucket público. Sin barra final. | |
| `S3_KEY_PREFIX` | Render | O | `sispasantias` | Namespace de las keys. | |
| `EMAIL_PROVIDER` | Render | R | `brevo` | Proveedor de email: `brevo` (producción: API HTTPS), `smtp` (local) o `disabled`. Sin definir = `disabled` (no se envía nada). Ver §4.1. | |
| `EMAIL_REQUIRED` | Render | R | `true` | `true` = la config del proveedor elegido debe existir y ser válida: la API no arranca si faltan sus variables o si el proveedor rechaza las credenciales (no implica SMTP). | |
| `BREVO_API_KEY` | Render | R si `EMAIL_PROVIDER=brevo` | *(API key de Brevo)* | Brevo → SMTP & API → API Keys. Nunca al frontend ni a los logs. | S |
| `BREVO_SENDER_EMAIL` | Render | R si `EMAIL_PROVIDER=brevo` | `notificaciones@tudominio.edu` | Remitente **creado y verificado** en Brevo (Senders). Puede ser una Gmail verificada para la demo. | |
| `BREVO_SENDER_NAME` | Render | O | `SisPasantías` | Nombre visible del remitente. | |
| `EMAIL_HOST` | local | solo `smtp` | `smtp.gmail.com` | Servidor SMTP. | |
| `EMAIL_PORT` | local | solo `smtp` | `587` | 587 = STARTTLS, 465 = TLS implícito. | |
| `EMAIL_SECURE` | local | solo `smtp` | `false` | `true` para el puerto 465. | |
| `EMAIL_USER` | local | solo `smtp` | `cuenta@gmail.com` | Usuario SMTP. | S |
| `EMAIL_PASS` | local | solo `smtp` | *(App Password de Gmail)* | Con Gmail: **contraseña de aplicación**, no la del correo. | S |
| `EMAIL_FROM` | local | solo `smtp` | `"SisPasantías" <cuenta@gmail.com>` | Remitente SMTP. Default: `"SisPasantías" <EMAIL_USER>`. Con Brevo no se usa. | |
| `SEED_ADMIN_EMAIL` | Render | R (solo primer deploy) | `admin@tudominio.edu` | Email del admin primario. | |
| `SEED_ADMIN_PASSWORD` | Render | R (solo primer deploy) | *(fuerte, ≥8 chars)* | Contraseña del admin primario. Cambiarla tras el primer login. | S |
| `SEED_SECOND_ADMIN_EMAIL` | Render | O | `compañero@tudominio.edu` | Email del segundo admin (opcional). Vacío = no se crea ninguno. | |
| `SEED_SECOND_ADMIN_PASSWORD` | Render | R si `SEED_SECOND_ADMIN_EMAIL` está seteada | *(fuerte, ≥8 chars)* | Si falta con el email seteado, el seed aborta sin crear nada. | S |
| `SEED_SECOND_ADMIN_NAME` / `SEED_SECOND_ADMIN_LASTNAME` | Render | O | `Compa` / `Equipo` | Nombre/apellido del segundo admin. Default "Admin" / "Equipo". | |
| `SEED_PRESENTACION_ON_BOOT` | Render | R | `false` | Nunca `true` en producción. | |
| `ALLOW_PRODUCTION_DEMO_SEED` | Render | O | *(sin setear)* | `true` habilita los seeds de demo en prod (`db:seed:presentacion`, `db:seed:institucional`, `db:seed:showcase`, `db:showcase:reset`). Quitarla apenas terminen. | |
| `ENABLE_API_DOCS` | Render | O | `false` | `true` expone Swagger UI en `/api/docs`. | |
| `LOG_LEVEL` | Render | O | `info` | `debug` también logea el SQL. | |
| `NODE_VERSION` | Render | O | `22` | Versión de Node en Render. | |
| `CSV_IMPORT_MAX_BYTES` | Render | O | `2097152` | Tamaño máx. del CSV de importación de alumnos/egresados (bytes). Default 2 MB. | |
| `CSV_IMPORT_MAX_ROWS` | Render | O | `2000` | Filas máx. por archivo CSV de importación. | |
| `VITE_API_URL` | Vercel | R | `/api` | Con el proxy same-origin. Dev: `http://localhost:5000/api`. | |

### 4.1 Correo: proveedor, diagnóstico y política

**Producción (Render) usa Brevo por API HTTPS.** Desde el 26/09/2025 los web services
**gratuitos** de Render bloquean el tráfico saliente a los puertos SMTP 25, 465 y 587
([changelog de Render](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports)),
así que Gmail SMTP no funciona ahí. SMTP queda como alternativa para desarrollo local o
un hosting que lo permita.

| `EMAIL_PROVIDER` | Transporte | Variables |
|---|---|---|
| `brevo` | `POST https://api.brevo.com/v3/smtp/email` (header `api-key`) | `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` |
| `smtp` | Nodemailer (`transporter.sendMail`) | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM` |
| `disabled` (o sin definir) | ninguno: se registra en el log | — |

El proveedor es **explícito** (no se deduce de qué variables existan). Con `brevo` no se
exigen ni se advierten las variables SMTP, y Nodemailer ni se inicializa.

**Arquitectura:** todos los flujos llaman a `enviarEmail()` (`backend/src/utils/mailer.js`,
la fachada), que delega en `backend/src/services/email/providers/{brevo,smtp}.provider.js`.
Los templates HTML están en el código (no en el dashboard de Brevo).

**Al arrancar** el backend verifica el proveedor **sin enviar ningún email**:
`brevo` → `GET https://api.brevo.com/v3/account`; `smtp` → `transporter.verify()`.

| Log | Qué significa | ¿Arranca? |
|---|---|---|
| `email_provider_verificado` `{ provider }` | El proveedor responde y acepta las credenciales. | Sí |
| `email_provider_verificacion_fallo` con `categoria: "auth"` (Brevo 401/403, SMTP EAUTH/535) o `"config"` (faltan variables) | API key inválida/revocada, remitente faltante, App Password inválida. | **No**, si `EMAIL_REQUIRED=true` (Render conserva el deploy anterior). Sí, si es `false`. |
| `email_provider_verificacion_fallo` con `categoria: "red"` (timeout, DNS, 5xx) | Problema transitorio de red o del proveedor. | Sí (error crítico en el log): no se tumba la API por algo transitorio. Sin reintentos en bucle. |

Los logs incluyen el proveedor, el tipo de email, el destinatario **redactado**
(`ju***@gmail.com`), el `messageId` y el código de error / HTTP status. **Nunca** la API
key, la contraseña SMTP, tokens, contraseñas generadas ni el cuerpo del email.

**Comandos de diagnóstico** (desde `backend/`, con el entorno cargado — `.env` local, o el
Shell del servicio en Render):

```bash
npm run email:verify                            # proveedor + sender redactado + "API key: configurada";
                                                # verifica SIN enviar (Brevo: GET /v3/account).
                                                # exit 0 = OK · != 0 = falló (con código y pista)
npm run email:test -- destinatario@dominio.com  # envía UN email de prueba real por el proveedor
                                                # configurado (un único destinatario por comando)
```

No hay endpoint HTTP de prueba de email (a propósito).

**Contrato en el código** (`enviarEmail` nunca lanza; devuelve `{ ok, messageId }` o
`{ ok: false, errorCode, categoria }` y siempre loguea `email_enviado` / `email_envio_fallo`):

- **Recuperación de contraseña**: respuesta pública idéntica exista o no la cuenta (y sin
  esperar al proveedor); si el envío falla queda `recupero_password_email_fallo` (ERROR,
  con requestId). Nunca se loguea el token ni el link.
- **Solicitud de empresa**: email "Recibimos tu solicitud" al responsable (con copia al
  contacto institucional), sin credenciales.
- **Aprobación de empresa / reclutador**: la cuenta se crea igual aunque falle el email; la
  respuesta trae `emailCredencialesEnviado` y el admin ve un aviso. El usuario entra con
  "Olvidé mi contraseña" cuando el correo funcione.
- **Importación CSV**: los emails de activación salen de a uno, en segundo plano, y al
  final queda un resumen (`activacion_csv_emails_resumen` / `..._con_fallos`).

**Brevo con un remitente Gmail (demo):** Brevo permite usar como sender una dirección
Gmail **verificada**, pero como no hay un dominio propio autenticado (DKIM/DMARC), Brevo
puede mostrar o reescribir el remitente con un dominio propio de Brevo y algunos correos
pueden caer en spam. **No es un bug de SisPasantías.** Con dominio propio: autenticar el
dominio en Brevo (DKIM + DMARC) y usar un remitente como `notificaciones@dominio.edu`.
El plan gratuito de Brevo tiene un **cupo diario** de envíos (ver tu cuenta): alcanza para
la demo, pero una importación CSV grande puede agotarlo (los envíos que falten quedan
registrados en el log; el alumno puede usar "Olvidé mi contraseña").

---

## 5. Migraciones y seeds

```bash
cd backend

npm run db:migrate            # aplica las pendientes (Umzug, pg_advisory_lock)
npm run db:migrate:status     # ejecutadas + pendientes
npm run db:seed:admin         # crea el/los admin(es) — SOLO si no existen; si un email ya
                               # existe, NO actualiza la contraseña ni el rol (correr de
                               # nuevo con otra password no la cambia). Transaccional: si
                               # SEED_SECOND_ADMIN_* está mal configurada, no crea nada, ni
                               # siquiera el primario. Para resetear una contraseña, usá
                               # "Olvidé mi contraseña" en /login.
npm run db:admin:status -- --email=admin@tudominio.edu --email=compañero@tudominio.edu
                               # diagnóstico de solo lectura, acepta uno o varios --email:
                               # existe/no existe, rol, activo, habilitado, deletedAt.
                               # Nunca muestra el hash. No modifica nada.

# Solo staging/demo — nunca en la producción real:
ALLOW_PRODUCTION_DEMO_SEED=true npm run db:seed:presentacion     # escenario dirigido (NovaBridge, 3 cuentas de LoginPage)
ALLOW_PRODUCTION_DEMO_SEED=true npm run db:seed:institucional    # volumen (sin login público)
ALLOW_PRODUCTION_DEMO_SEED=true npm run db:seed:showcase         # los dos anteriores juntos
ALLOW_PRODUCTION_DEMO_SEED=true npm run db:showcase:reset        # limpia TODO lo ficticio, resiembra y valida
npm run db:seed:showcase:status                                   # solo lectura: conteos + coherencia, sin secretos
npm run db:seed:institucional:clean                               # limpia el dataset de volumen sin resembrar
```

Contra Neon desde tu máquina: exportar `DATABASE_URL` (pooled) y `DB_SSL=true` antes del
comando.

Detalle del runner y reglas de migraciones nuevas: `backend/migrations/README.md`.

---

## 6. Advertencias

- **No** correr `npm run db:reset:dev` contra Neon (dropea y recrea la base — tiene doble
  guard: `NODE_ENV=development` + `DB_HOST` localhost).
- `npm run db:seed:demo` **ya no existe** (se eliminó `seedDemo.js`). Para datos de demo usar
  `db:seed:showcase` / `db:showcase:reset` (ver §3.B).
- **No** poner `SEED_PRESENTACION_ON_BOOT=true` en producción. Aunque se ponga, el seed
  de demo no corre sin `ALLOW_PRODUCTION_DEMO_SEED=true`.
- El **admin real nunca forma parte** del seed de presentación — se crea exclusivamente
  con `db:seed:admin`, nunca usa la contraseña `Demo1234!`, y no aparece en `LoginPage` ni
  en `GET /api/demo/status` (que solo refleja las 3 cuentas demo, nunca un admin).
- Después de correr un seed de demo en un entorno con `ALLOW_PRODUCTION_DEMO_SEED=true`,
  **eliminá esa variable** de inmediato — no debe quedar seteada de forma permanente.
- **No** guardar uploads en el filesystem de Render (efímero) → usar `STORAGE_BACKEND=s3`.
- **No** poner secretos en variables `VITE_*` (van al bundle público).
- **No** subir `.env` al repo (está gitignored).
- **No** importar `schema.sql` además de correr migraciones — la base nueva arranca vacía
  y las migraciones la construyen.

---

## 7. Rotación de secretos

| Secreto | Cómo rotar | Efecto |
|---|---|---|
| `JWT_SECRET` | Generar uno nuevo, actualizar en Render, redeploy. | Invalida **todas** las sesiones activas (todos re-login). |
| `SEED_ADMIN_PASSWORD` | Cambiar la contraseña del admin desde la app (`/cambiar-password`). La variable solo se usa en el primer seed. | La sesión del admin se cierra (`tokenVersion++`). |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Crear un token R2 nuevo, actualizar en Render, redeploy, revocar el viejo. | Sin downtime si se hace en ese orden. |
| `BREVO_API_KEY` | Crear una API key nueva en Brevo, actualizar en Render, redeploy, `npm run email:verify`, recién entonces borrar la vieja en Brevo. | Sin corte si se hace en ese orden. |
| SMTP (`EMAIL_PASS`, solo local) | Generar una App Password nueva, actualizar, revocar la vieja. | — |
| `DATABASE_URL` | Rotar la contraseña del rol en Neon, actualizar en Render, redeploy. | Breve corte de conexiones durante el redeploy. |

> El `.env` local de desarrollo tiene secretos reales (incluida una App Password de
> Gmail y un `JWT_SECRET`). **Producción debe usar valores nuevos y distintos** — nunca
> reutilizar el `JWT_SECRET` de dev.

---

## 8. Backups

- **PostgreSQL (Neon):** el backup primario son los **snapshots + PITR de Neon**
  (configurar retención en el proyecto; PITR ≥ 7 días recomendado). `npm run db:backup`
  (`pg_dump -Fc`) es una copia portable adicional — **requiere `pg_dump` en el PATH**, que
  puede no estar disponible en Render; correrlo desde una máquina con el cliente de
  PostgreSQL instalado.
- **Objetos de R2:** un backup de PostgreSQL **no** incluye los archivos (CV, fotos,
  logos). Configurar **versionado y retención en cada bucket de R2 por separado**. Para
  una copia externa, `rclone` o `aws s3 sync` contra el endpoint de R2.
- **Ejercicio de restore:** trimestralmente, restaurar un snapshot de Neon en una base
  scratch y correr `npm run db:migrate:status` para confirmar que el dump es válido.

---

## 9. Rollback

- **Nunca** correr `npm run db:migrate:down` automáticamente en producción.
- **App y migración son rollbacks separados:**
  | Situación | Acción |
  |---|---|
  | Migración OK, código nuevo falla | Rollback del **deploy de la app** en Render (*Rollback* al deploy anterior). La DB queda adelante — funciona por expand/contract. |
  | Migración recién aplicada, no destructiva, es mala | `npm run db:migrate:down` (una) + redeploy de la versión anterior. |
  | Cambio destructivo ya aplicado | **Restore desde snapshot / PITR de Neon.** |
- Toda migración nueva debe ser **backward-compatible** con la versión de app en
  producción (se migra **antes** de activar el código nuevo).

---

## 10. Checklist de smoke tests

Después del deploy final, contra la URL de Vercel:

- [ ] `GET https://<backend>/api/health` → `{ "status": "OK" }`.
- [ ] Login con el admin → entra al panel.
- [ ] Recargar la página estando logueado → la sesión persiste (cookie).
- [ ] Crear/editar algo (POST/PATCH) → funciona (CSRF OK). Sin el header
      `X-CSRF-Token` → 403.
- [ ] Logout → vuelve al login; recargar → sigue deslogueado (cookie borrada).
- [ ] Recuperación de contraseña → llega el email (o, sin SMTP, mensaje genérico
      **sin** token en la respuesta).
- [ ] Registrar una empresa (solicitud) → aprobarla como admin → crear una oferta →
      postularse como alumno.
- [ ] Subir un CV (PDF) como alumno → descargarlo desde el propio perfil.
- [ ] Subir foto de perfil y logo de empresa → se ven (URL de `S3_PUBLIC_BASE_URL`).
- [ ] Reemplazar la foto → la anterior deja de existir.
- [ ] Como alumno B, pedir `GET /api/archivos/<id-del-CV-de-A>` → **404** (sin autorización).
- [ ] Abrir directo `https://<frontend>/reset-password/xxx` (recarga de ruta React) →
      carga la SPA, no 404.
- [ ] En Render: **Manual Deploy** (o reiniciar el servicio) → volver a probar login y
      **descargar un CV subido antes** → la DB y los archivos de R2 **persisten**.
- [ ] `GET /api/demo/status` → `enabled:false` si no se cargó el escenario de presentación
      (o `true` con exactamente 3 cuentas, ninguna admin, si se cargó a propósito).
- [ ] Como admin, `GET /admin/importaciones` → descargar plantilla, previsualizar un CSV
      de prueba (dry-run) y confirmar → el usuario creado recibe el email de activación
      (o, sin SMTP, aparece en `devTokens` — nunca en producción).

---

## 11. Verificar que Vercel sirve el último commit (deployment viejo / caché)

Contexto: el código de `LoginPage`/`GET /api/demo/status` **no tiene** ningún dato
hardcodeado — el bloque de cuentas demo se arma 100% con lo que devuelve el backend
(ver `demoStatus.test.js` y `frontendDemoLeak.test.js`). Si una captura del frontend
muestra una cuenta que ya no existe (p. ej. una `sistema@demo.com` de una versión
vieja del seed), la causa casi siempre es una de estas tres — en ese orden de
probabilidad:

1. **El deployment que se está viendo no es el commit más nuevo.** Vercel puede
   tener un *Preview* viejo abierto en una pestaña, o el dominio de Production
   apuntando a un deploy anterior si un deploy más nuevo falló o no se promovió.
   - Vercel Dashboard → proyecto → pestaña **Deployments** → cada fila muestra el
     hash de commit y el mensaje. Confirmar que el deployment marcado **Production**
     (dominio real) corresponde al último commit de `main`.
   - Si no lo es: abrir el deployment correcto → **⋯** → **Promote to Production**.
2. **El navegador tiene el HTML/JS viejo en caché.** Los assets de Vite salen con
   hash en el nombre de archivo (`index-XXXXXXXX.js`) — un asset nunca cambia de
   contenido bajo el mismo nombre, así que cachearlo agresivamente es seguro. Lo que
   **no** debe quedar cacheado de forma larga es `index.html` (el único archivo que
   referencia el hash del bundle actual); Vercel ya lo sirve por default sin
   `Cache-Control` inmutable (no hay ninguna regla de ese tipo en `vercel.json`,
   confirmado). Igual, para descartarlo del todo: hard reload
   (`Ctrl+Shift+R` / `Cmd+Shift+R`) o DevTools → Network → *Disable cache* → recargar.
3. **El build de Vercel usó caché de una build anterior** (poco común, pero
   posible si cambiaron dependencias). Vercel Dashboard → el deployment → **⋯** →
   **Redeploy** → destildar **"Use existing Build Cache"**.

No hay Service Worker en el proyecto (nada que "desregistrar").

Como último chequeo, siempre verificable sin ambigüedad: `GET /api/demo/status`
contra el backend real (`https://sispasantias-api.onrender.com/api/demo/status`) —
si esa respuesta ya no trae la cuenta vieja, cualquier UI que siga mostrándola es
100% un problema de deployment/caché del lado de Vercel, no del código.

---

## Limitaciones conocidas

- **`vercel.json` lleva la URL de Render hardcodeada** (paso g). Vercel no permite
  variables de entorno en `destination` de un rewrite. Un valor sin reemplazar da **502
  ruidoso**, nunca falla en silencio.
- **Sin transacción distribuida DB + S3:** al subir una imagen se sube el objeto y luego
  se registra la fila; si la fila falla, se borra el objeto (compensación). Un crash
  entre ambos pasos puede dejar un objeto huérfano. El borrado del objeto **anterior** al
  reemplazar una imagen es best-effort (si falla, se logea, no rompe el request).
- **Rate limiting en memoria:** correcto para una instancia de Render. Escalar a varias
  instancias requiere un store compartido (Redis).
- **Plan free de Render:** el servicio hace *spin-down* tras inactividad → la primera
  request luego de dormir tarda unos segundos.
- **Email:** el plan gratuito de Brevo tiene un cupo diario de envíos; sin dominio propio
  autenticado, el remitente puede mostrarse con un dominio de Brevo (ver §4.1).
- El backend `s3` se probó contra el AWS SDK **mockeado** (`backend/tests/storage.test.js`),
  no contra un bucket R2 real.
- **Frontend sin suite de tests automatizada** (solo Playwright E2E, con su propio seed
  independiente en `e2e/`). Los cambios de UI (Navbar, LoginPage, panel de importación CSV)
  se verifican manualmente — ver checklist de la sección 10.
- **Identidad visual del admin_empresa en el Navbar:** mientras `EmpresaContext` resuelve su
  único fetch por sesión, hay un instante en que se muestran los datos personales del usuario
  en vez del logo/razón social de la empresa. Imperceptible en la práctica; no tiene skeleton
  dedicado.
- **Reporte de errores de la importación CSV** se genera en el cliente a partir del resultado
  del dry-run ya en memoria (no hay un endpoint dedicado para descargarlo aparte).
