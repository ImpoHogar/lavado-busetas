# Lavado de Busetas — Control de Pagos

Herramienta web para registrar las lavadas de busetas y carros, subir el video de evidencia, revisarlo y controlar los pagos.

## Quién usa qué

| Persona | Qué hace |
|---|---|
| **Milo** y **Jorge** | Anotan las lavadas y suben el video de evidencia |
| **David** | Revisa los videos y da el pase (al darlo, el video se borra) |
| **Mariela** | Ve solo el monto aprobado, lo que le toca a cada uno, y marca el pago |

Las ganancias se dividen 50% Jorge / 50% Milo.

## Precios

- Buseta: ₡8 000
- Carro pequeño: ₡6 000

## Cómo está armado

- **Página web** (`index.html`): GitHub Pages
- **Servidor** (`worker.js`): Cloudflare Worker
- **Base de datos** (`schema.sql`): Cloudflare D1 — `lavado-busetas-db`
- **Videos**: Cloudflare KV — `lavado-videos`

## PINs de acceso

Cada quien entra con su PIN. Están definidos arriba del archivo `worker.js`, en la lista `PINES`.
Para cambiar un PIN, se cambia el número ahí y se vuelve a guardar el Worker (Deploy).

## Configuración

En `index.html`, la línea del principio del script dice:

```js
const API = 'PEGAR_AQUI_LA_DIRECCION_DEL_WORKER';
```

Ahí va la dirección del Worker (algo como `https://lavado-busetas.tuusuario.workers.dev`), sin barra al final.

## Nota de seguridad

Este repositorio es **público**. El `worker.js` que está aquí tiene los PINs
reemplazados por marcadores (`PIN-DE-MILO`, etc.) a propósito.

Los PINs reales viven únicamente dentro del Worker en Cloudflare y no se
guardan en ningún archivo de este repositorio.
