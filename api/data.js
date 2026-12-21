// Almacenamiento compartido opcional en Upstash Redis (Vercel KV).
// Si no hay variables de entorno, responde 501 y la app usa localStorage.
// Variables necesarias en Vercel:
//   UPSTASH_REDIS_REST_URL
//   UPSTASH_REDIS_REST_TOKEN
// (se crean automáticamente si añades la integración "Upstash for Redis"
// desde el panel de Vercel > Storage.)

const KEY = 'tareitas:state';

async function redis(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || 'Redis error');
  return data.result;
}

module.exports = async (req, res) => {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    res.status(501).json({ error: 'Servidor compartido no configurado. Usa el modo local.' });
    return;
  }
  try {
    if (req.method === 'GET') {
      const raw = await redis(['GET', KEY]);
      if (!raw) { res.status(404).json({ error: 'Sin datos todavía' }); return; }
      res.status(200).json(JSON.parse(raw));
    } else if (req.method === 'POST' || req.method === 'PUT') {
      await redis(['SET', KEY, JSON.stringify(req.body)]);
      res.status(200).json({ ok: true });
    } else {
      res.status(405).json({ error: 'Método no permitido' });
    }
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
};
