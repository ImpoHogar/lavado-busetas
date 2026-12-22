// ============================================================
//  LAVADO DE BUSETAS — Servidor (Cloudflare Worker)
//  Necesita dos vinculaciones (bindings) en la configuración:
//    - DB     → base de datos D1 (lavado-busetas-db)
//    - VIDEOS → espacio KV (lavado-videos)
// ============================================================

// PINs de acceso — cada quien entra con su PIN y el sistema sabe quién es.
// LOS PINS REALES NO SE GUARDAN AQUÍ: este repositorio es público.
// Los PINs de verdad viven solo dentro del Worker en Cloudflare.
// Si algún día hay que rehacer el Worker, poné aquí los números reales
// antes de pegarlo en Cloudflare (y no los subas a GitHub).
const PINES = {
  'PIN-DE-MILO': 'milo',
  'PIN-DE-JORGE': 'jorge',
  'PIN-DE-DAVID': 'david',
  'PIN-DE-MARIELA': 'mariela',
};

const MAX_VIDEO = 24 * 1024 * 1024; // 24 MB por video (el máximo que aguanta KV)

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Pin',
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const err = (mensaje, status = 400) => json({ error: mensaje }, status);

// Fecha de hoy en hora de Costa Rica (UTC-6)
const hoyCR = () => new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10);
const nuevoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const metodo = request.method;
    const rol = PINES[request.headers.get('X-Pin') || ''] || null;

    try {
      // ---------- entrar con PIN ----------
      if (path === '/api/login' && metodo === 'POST') {
        const b = await request.json().catch(() => ({}));
        const r = PINES[String(b.pin || '').trim()];
        return r ? json({ rol: r }) : err('PIN incorrecto', 401);
      }

      if (!rol) return err('No autorizado. Entrá con tu PIN.', 401);

      // ---------- todos: leer los datos ----------
      if (path === '/api/datos' && metodo === 'GET') {
        const [v, l, p] = await Promise.all([
          env.DB.prepare('SELECT * FROM vehiculos').all(),
          env.DB.prepare('SELECT * FROM lavados').all(),
          env.DB.prepare('SELECT * FROM pagos').all(),
        ]);
        return json({ rol, vehiculos: v.results, lavados: l.results, pagos: p.results });
      }

      // ---------- Milo/Jorge: anotar lavada ----------
      if (path === '/api/lavadas' && metodo === 'POST') {
        if (rol !== 'milo' && rol !== 'jorge') return err('Solo Milo y Jorge pueden anotar lavadas.', 403);
        const b = await request.json().catch(() => ({}));
        const v = await env.DB.prepare('SELECT * FROM vehiculos WHERE id=?').bind(String(b.vehiculoId || '')).first();
        if (!v) return err('Elegí cuál vehículo se lavó.');
        const id = nuevoId('l');
        const fecha = /^\d{4}-\d{2}-\d{2}$/.test(b.fecha || '') ? b.fecha : hoyCR();
        await env.DB.prepare(
          'INSERT INTO lavados (id, vehiculo_id, nombre, placa, tipo, precio, fecha, creado) VALUES (?,?,?,?,?,?,?,?)'
        ).bind(id, v.id, v.nombre, v.placa, v.tipo, v.precio, fecha, Date.now()).run();
        return json({ ok: true, id });
      }

      // ---------- Milo/Jorge: agregar vehículo ----------
      if (path === '/api/vehiculos' && metodo === 'POST') {
        if (rol !== 'milo' && rol !== 'jorge') return err('Solo Milo y Jorge pueden agregar vehículos.', 403);
        const b = await request.json().catch(() => ({}));
        const nombre = String(b.nombre || '').trim(), placa = String(b.placa || '').trim();
        const tipo = b.tipo === 'carro' ? 'carro' : 'buseta';
        if (!nombre || !placa) return err('Poné el nombre y la placa.');
        await env.DB.prepare('INSERT INTO vehiculos (id, nombre, placa, tipo, precio) VALUES (?,?,?,?,?)')
          .bind(nuevoId('v'), nombre, placa, tipo, tipo === 'buseta' ? 8000 : 6000).run();
        return json({ ok: true });
      }

      // ---------- rutas de una lavada: /api/lavadas/:id/... ----------
      let m = path.match(/^\/api\/lavadas\/([\w-]+)(?:\/(video|pase|quitar-pase))?$/);
      if (m) {
        const id = m[1], sub = m[2] || '';
        const lav = await env.DB.prepare('SELECT * FROM lavados WHERE id=?').bind(id).first();
        if (!lav) return err('Esa lavada no existe (puede que alguien la borrara). Recargá.', 404);

        // subir video (Milo/Jorge)
        if (sub === 'video' && metodo === 'PUT') {
          if (rol !== 'milo' && rol !== 'jorge') return err('Solo Milo y Jorge suben videos.', 403);
          if (lav.pagado) return err('Esa lavada ya está pagada.');
          const buf = await request.arrayBuffer();
          if (!buf.byteLength) return err('El video llegó vacío. Intentá de nuevo.');
          if (buf.byteLength > MAX_VIDEO)
            return err('El video pesa ' + Math.round(buf.byteLength / 1048576) + ' MB y el máximo es 24 MB. Grabá uno más corto o bajale la calidad.', 413);
          const ct = request.headers.get('Content-Type') || 'video/mp4';
          await env.VIDEOS.put('vid:' + id, buf, { metadata: { ct } });
          await env.DB.prepare('UPDATE lavados SET video=1 WHERE id=?').bind(id).run();
          return json({ ok: true });
        }

        // ver video (Milo/Jorge/David — Mariela NO)
        if (sub === 'video' && metodo === 'GET') {
          if (rol === 'mariela') return err('Los videos solo los ven Milo, Jorge y David.', 403);
          const { value, metadata } = await env.VIDEOS.getWithMetadata('vid:' + id, 'arrayBuffer');
          if (!value) return err('El video ya no está (se borra al dar el pase).', 404);
          return new Response(value, { headers: { 'Content-Type': (metadata && metadata.ct) || 'video/mp4', ...CORS } });
        }

        // David: dar el pase (borra el video)
        if (sub === 'pase' && metodo === 'POST') {
          if (rol !== 'david') return err('Solo David puede dar el pase.', 403);
          if (lav.pagado) return err('Esa lavada ya está pagada.');
          await env.DB.prepare(
            'UPDATE lavados SET aprobado=1, aprobado_el=?, video_revisado=CASE WHEN video=1 THEN 1 ELSE video_revisado END, video=0 WHERE id=?'
          ).bind(Date.now(), id).run();
          await env.VIDEOS.delete('vid:' + id);
          return json({ ok: true });
        }

        // David: quitar el pase
        if (sub === 'quitar-pase' && metodo === 'POST') {
          if (rol !== 'david') return err('Solo David puede quitar el pase.', 403);
          if (lav.pagado) return err('Esa lavada ya está pagada.');
          await env.DB.prepare('UPDATE lavados SET aprobado=0, aprobado_el=NULL WHERE id=?').bind(id).run();
          return json({ ok: true });
        }

        // Milo/Jorge: borrar lavada (solo si no está pagada)
        if (!sub && metodo === 'DELETE') {
          if (rol !== 'milo' && rol !== 'jorge') return err('Solo Milo y Jorge pueden borrar lavadas.', 403);
          if (lav.pagado) return err('No se puede borrar una lavada ya pagada.');
          await env.DB.prepare('DELETE FROM lavados WHERE id=?').bind(id).run();
          await env.VIDEOS.delete('vid:' + id);
          return json({ ok: true });
        }
      }

      // ---------- Mariela: registrar el pago de lo aprobado ----------
      if (path === '/api/pago' && metodo === 'POST') {
        if (rol !== 'mariela') return err('Solo Mariela registra el pago.', 403);
        const ap = await env.DB.prepare('SELECT * FROM lavados WHERE aprobado=1 AND pagado=0').all();
        const filas = ap.results;
        if (!filas.length) return err('No hay lavadas aprobadas por pagar.');
        const total = filas.reduce((s, l) => s + l.precio, 0);
        const pid = nuevoId('p');
        const fecha = hoyCR();
        const detalle = JSON.stringify(filas.map(l => ({ nombre: l.nombre, placa: l.placa, fecha: l.fecha, precio: l.precio })));
        await env.DB.batch([
          env.DB.prepare('UPDATE lavados SET pagado=1, pago_id=?, fecha_pago=? WHERE aprobado=1 AND pagado=0').bind(pid, fecha),
          env.DB.prepare('INSERT INTO pagos (id, fecha, total, detalle, creado) VALUES (?,?,?,?,?)').bind(pid, fecha, total, detalle, Date.now()),
        ]);
        return json({ ok: true, total });
      }

      return err('Ruta no encontrada: ' + path, 404);
    } catch (e) {
      return err('Error del servidor: ' + (e && e.message ? e.message : e), 500);
    }
  },
};
