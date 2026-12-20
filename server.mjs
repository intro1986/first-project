import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/application.js', ['application.js', 'text/javascript; charset=utf-8']],
  ['/images/snail-on-moss.webp', ['images/snail-on-moss.webp', 'image/webp']],
  ['/images/snail-on-leaf.webp', ['images/snail-on-leaf.webp', 'image/webp']],
]);

const fieldLabels = [
  ['name', 'Имя'],
  ['patronymic', 'Отчество'],
  ['phone', 'Телефон'],
];

function respond(response, status, result) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(result));
}

async function acceptApplication(request, response, { telegramToken, organizerChatId, fetchTelegram }) {
  const contentType = request.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return respond(response, 415, { error: 'unsupported_format' });
  }

  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 8192) {
      response.setHeader('Connection', 'close');
      return respond(response, 413, { error: 'application_too_large' });
    }
    chunks.push(chunk);
  }

  let application;
  try {
    application = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return respond(response, 400, { error: 'invalid_application' });
  }

  if (typeof application?.name !== 'string' || !application.name.trim()) {
    return respond(response, 400, { error: 'name_required' });
  }

  const lines = ['Заявка на выставку «Улитки»'];
  for (const [field, label] of fieldLabels) {
    const value = application[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 200) {
      return respond(response, 400, { error: 'invalid_application' });
    }
    if (value.trim()) lines.push(`${label}: ${value}`);
  }

  if (!telegramToken || !organizerChatId) {
    console.error('Telegram delivery is missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID.');
    return respond(response, 503, { error: 'delivery_unavailable' });
  }

  try {
    const telegram = await fetchTelegram(`https://api.telegram.org/bot${telegramToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: organizerChatId, text: lines.join('\n') }),
      signal: AbortSignal.timeout(8000),
    });
    if (telegram.ok && (await telegram.json())?.ok === true) {
      return respond(response, 200, { ok: true });
    }
    console.error('Telegram did not confirm application delivery. HTTP status:', telegram.status);
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? 'Request timed out.' : 'Request or response failed.';
    console.error('Could not send application to Telegram.', reason);
  }
  return respond(response, 502, { error: 'delivery_failed' });
}

export function createExhibitionServer({
  telegramToken = process.env.TELEGRAM_BOT_TOKEN,
  organizerChatId = process.env.TELEGRAM_CHAT_ID,
  fetchTelegram = fetch,
} = {}) {
  return createServer(async (request, response) => {
    try {
      const path = request.url.split('?')[0];
      if (path === '/api/applications') {
        if (request.method !== 'POST') {
          response.setHeader('Allow', 'POST');
          return respond(response, 405, { error: 'method_not_allowed' });
        }
        return await acceptApplication(request, response, { telegramToken, organizerChatId, fetchTelegram });
      }

      const file = publicFiles.get(path);
      if (!file || !['GET', 'HEAD'].includes(request.method)) {
        return respond(response, 404, { error: 'not_found' });
      }
      const [filename, contentType] = file;
      const contents = await readFile(new URL(filename, import.meta.url));
      response.writeHead(200, { 'Content-Type': contentType });
      response.end(contents);
    } catch {
      if (!response.destroyed) respond(response, 500, { error: 'server_error' });
    }
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  createExhibitionServer().listen(port, host, () => {
    console.log(`Выставка «Улитки» — http://${host}:${port}`);
  });
}
