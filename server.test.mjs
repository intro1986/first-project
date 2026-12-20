import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExhibitionServer } from './server.mjs';

async function startServer(t, sendToTelegram) {
  const server = createExhibitionServer({
    telegramToken: 'test-token',
    organizerChatId: '12345',
    fetchTelegram: sendToTelegram,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function submitApplication(url, application) {
  return fetch(`${url}/api/applications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(application),
  });
}

test('заявка только с именем приходит одним сообщением в чат организатора', async (t) => {
  const messages = [];
  const url = await startServer(t, async (endpoint, request) => {
    assert.equal(endpoint, 'https://api.telegram.org/bottest-token/sendMessage');
    assert.equal(request.method, 'POST');
    messages.push(JSON.parse(request.body));
    return Response.json({ ok: true, result: { message_id: 1 } });
  });

  const response = await submitApplication(url, { name: 'Анна' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(messages, [{
    chat_id: '12345',
    text: 'Заявка на выставку «Улитки»\nИмя: Анна',
  }]);
});

test('заполненные поля доходят в исходном виде, пустые поля пропускаются', async (t) => {
  const messages = [];
  const url = await startServer(t, async (_endpoint, request) => {
    messages.push(JSON.parse(request.body).text);
    return Response.json({ ok: true });
  });

  assert.equal((await submitApplication(url, {
    name: ' Анна ', patronymic: 'Сергеевна', phone: '+7 (900) 123-45-67',
  })).status, 200);
  assert.equal((await submitApplication(url, {
    name: 'Анна', patronymic: ' ', phone: '8 900 123 45 67',
  })).status, 200);
  assert.equal((await submitApplication(url, { name: 'Анна', patronymic: 'Сергеевна' })).status, 200);
  assert.deepEqual(messages, [
    'Заявка на выставку «Улитки»\nИмя:  Анна \nОтчество: Сергеевна\nТелефон: +7 (900) 123-45-67',
    'Заявка на выставку «Улитки»\nИмя: Анна\nТелефон: 8 900 123 45 67',
    'Заявка на выставку «Улитки»\nИмя: Анна\nОтчество: Сергеевна',
  ]);
});

test('пустое имя отклоняется без обращения в Telegram', async (t) => {
  let telegramCalls = 0;
  const url = await startServer(t, async () => {
    telegramCalls += 1;
    return Response.json({ ok: true });
  });

  for (const name of ['', ' \t ', undefined]) {
    const response = await submitApplication(url, { name, phone: '900' });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'name_required' });
  }
  assert.equal(telegramCalls, 0);
});

test('ответ Telegram без подтверждения считается ошибкой и заявку можно повторить', async (t) => {
  const replies = [
    Response.json({ ok: false, description: 'Rejected' }),
    Response.json({ ok: true }),
  ];
  const url = await startServer(t, async () => replies.shift());
  const application = { name: 'Анна' };

  const failure = await submitApplication(url, application);
  assert.equal(failure.status, 502);
  assert.deepEqual(await failure.json(), { error: 'delivery_failed' });
  assert.equal((await submitApplication(url, application)).status, 200);
});
