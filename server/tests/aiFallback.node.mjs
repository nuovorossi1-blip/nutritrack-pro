import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiConfig, aiParse } from '../aiParse.mjs';
import { photoFoods } from '../photoFoods.mjs';

const image = 'data:image/jpeg;base64,' + Buffer.from([255, 216, 255, ...Array(64).fill(0)]).toString('base64');
const food = { nome: 'Banana', kcal_100g: 89 };
const suites = [
  { name: 'testo', run: aiParse, input: 'Una banana', valid: { alimenti: [food] }, empty: { alimenti: [] }, filtered: { alimenti: [{ nome: '', kcal_100g: 89 }] }, models: ['nvidia/nemotron-3.5-super-vl:free', 'openrouter/free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'openai/gpt-4o-mini'] },
  { name: 'foto', run: photoFoods, input: image, valid: { foods: ['Banana'] }, empty: { foods: [] }, filtered: { foods: ['100g riso'] }, models: ['nvidia/nemotron-3.5-super-vl:free', 'google/gemma-4-31b-it:free', 'openai/gpt-4o-mini'] },
];
let request = 0;
function response(value) {
  return { ok: true, json: async () => ({ choices: [{ message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }] }) };
}

for (const suite of suites) {
  async function invoke(t, steps, model) {
    const calls = [];
    const logs = [];
    t.mock.method(console, 'info', (...args) => logs.push(args));
    t.mock.method(console, 'error', (...args) => logs.push(args));
    const result = await suite.run(suite.input, {
      apiKey: 'test-placeholder', ip: `fallback-${++request}`, model,
      fetcher: async (_url, options) => {
        calls.push(JSON.parse(options.body));
        assert.equal(calls.at(-1).reasoning?.enabled, false, 'Ogni modello, inclusi override e riserva pagata, deve disabilitare il ragionamento');
        const step = steps[calls.length - 1];
        assert.ok(step, 'unexpected additional model request');
        if (step instanceof Error) throw step;
        return step;
      },
    });
    return { result, calls, logs };
  }

  test(`${suite.name}: primo gratis OK, un solo log senza dati utente`, async t => {
    const { result, calls, logs } = await invoke(t, [response(suite.valid)]);
    assert.equal(result.status, 200);
    assert.deepEqual(calls.map(c => c.model), suite.models.slice(0, 1));
    assert.equal(logs.length, 1);
    const log = JSON.parse(logs[0][1]);
    assert.equal(log.model, suite.models[0]);
    assert.equal(log.costo, 'gratis');
    assert.ok(log.durata_ms >= 0);
    assert.doesNotMatch(JSON.stringify(logs), /test-placeholder|Banana|base64/);
  });

  for (const status of [429, 400, 401, 503]) {
    test(`${suite.name}: HTTP ${status} passa al secondo gratis`, async t => {
      const { result, calls, logs } = await invoke(t, [{ ok: false, status }, response(suite.valid)]);
      assert.equal(result.status, 200);
      assert.deepEqual(calls.map(c => c.model), suite.models.slice(0, 2));
      assert.ok(calls.every(c => c.model === 'openrouter/free' || c.model.endsWith(':free')));
      assert.equal(JSON.parse(logs[0][1]).costo, 'gratis');
    });
  }

  test(`${suite.name}: gratis falliti, riserva a pagamento`, async t => {
    const { result, calls, logs } = await invoke(t, [...suite.models.slice(0, -1).map(() => ({ ok: false, status: 429 })), response(suite.valid)]);
    assert.equal(result.status, 200);
    assert.deepEqual(calls.map(c => c.model), suite.models);
    assert.equal(logs.length, 1);
    assert.equal(JSON.parse(logs[0][1]).costo, 'a pagamento');
  });

  test(`${suite.name}: 429 passa subito senza attese o lettura del corpo`, async t => {
    const timers = [];
    const cleared = [];
    t.mock.method(globalThis, 'setTimeout', (fn, delay) => {
      assert.equal(delay, suite.name === 'foto' ? 25000 : 12000);
      const timer = { fn, delay };
      timers.push(timer);
      return timer;
    });
    t.mock.method(globalThis, 'clearTimeout', timer => cleared.push(timer));
    const { result, calls } = await invoke(t, [
      { ok: false, status: 429, json: () => assert.fail('Il corpo 429 non deve essere letto') },
      response(suite.valid),
    ]);
    assert.equal(result.status, 200);
    assert.deepEqual(calls.map(c => c.model), suite.models.slice(0, 2));
    assert.equal(timers.length, 2, 'Solo i timer di scadenza: nessuna attesa fra tentativi');
    assert.deepEqual(cleared, timers);
  });

  test(`${suite.name}: tutto fallito, errore chiaro e lista nel log`, async t => {
    const { result, calls, logs } = await invoke(t, suite.models.map(() => ({ ok: false, status: 503 })));
    assert.equal(result.status, 502);
    assert.match(result.body.errore, /Riprova|riprova/);
    assert.deepEqual(calls.map(c => c.model), suite.models);
    assert.equal(logs.length, 1);
    assert.deepEqual(JSON.parse(logs[0][1]).modelli_provati, suite.models);
  });

  for (const [label, value] of [['JSON errato', '{'], ['HTTP 200 con contenuto vuoto', ''], ['risposta vuota', suite.empty], ['nessun alimento valido', suite.filtered], ['schema errato', {}]]) {
    test(`${suite.name}: ${label} passa al prossimo modello`, async t => {
      const { result, calls } = await invoke(t, [response(value), response(suite.valid)]);
      assert.equal(result.status, 200);
      assert.equal(calls.length, 2);
      assert.deepEqual(calls.map(c => c.model), suite.models.slice(0, 2));
    });
  }

  test(`${suite.name}: errore di rete passa al prossimo`, async t => {
    const { result, calls } = await invoke(t, [new Error('offline'), response(suite.valid)]);
    assert.equal(result.status, 200);
    assert.equal(calls.length, 2);
  });

  test(`${suite.name}: override in testa, senza duplicati`, async t => {
    const override = suite.models[1];
    const { result, calls } = await invoke(t, [...suite.models.slice(0, -1).map(() => ({ ok: false, status: 503 })), response(suite.valid)], override);
    assert.equal(result.status, 200);
    assert.deepEqual(calls.map(c => c.model), [override, ...suite.models.filter(model => model !== override)]);
  });

  test(`${suite.name}: override personalizzato resta in testa`, async t => {
    const { result, calls } = await invoke(t, [response(suite.valid)], ' custom/model:free ');
    assert.equal(result.status, 200);
    assert.equal(calls[0].model, 'custom/model:free');
  });

  test(`${suite.name}: openrouter/free e gratis anche come override`, async t => {
    const { result, calls, logs } = await invoke(t, [response(suite.valid)], 'openrouter/free');
    assert.equal(result.status, 200);
    assert.equal(calls[0].model, 'openrouter/free');
    assert.equal(JSON.parse(logs[0][1]).costo, 'gratis');
  });

  test(`${suite.name}: timeout interrompe fetch e prova il prossimo`, async t => {
    const realTimeout = globalThis.setTimeout;
    const waits = [];
    t.mock.method(globalThis, 'setTimeout', (fn, delay) => {
      waits.push(delay);
      return realTimeout(fn, 1);
    });
    t.mock.method(console, 'info', () => {});
    let attempts = 0;
    const result = await suite.run(suite.input, {
      apiKey: 'test-placeholder', ip: `timeout-${++request}`,
      fetcher: async (_url, { signal }) => {
        if (++attempts > 1) return response(suite.valid);
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('timeout'), { name: 'AbortError' })), { once: true }));
      },
    });
    assert.equal(result.status, 200);
    assert.equal(attempts, 2);
    assert.deepEqual(waits, [suite.name === 'foto' ? 25000 : 12000, suite.name === 'foto' ? 25000 : 12000]);
  });
}

test('aiConfig: default senza override, entrambi i nomi chiave e override esplicito', () => {
  assert.deepEqual(aiConfig({}), { apiKey: '', model: '' });
  assert.deepEqual(aiConfig({ OPENROUTER_API_KEY: 'primary-placeholder', OPENROUTER_KEY_NUOVOROSSI1_GMAIL_COM: 'secondary-placeholder' }), { apiKey: 'primary-placeholder', model: '' });
  assert.deepEqual(aiConfig({ OPENROUTER_KEY_NUOVOROSSI1_GMAIL_COM: 'secondary-placeholder', NUTRITRACK_AI_MODEL: 'custom/model:free' }), { apiKey: 'secondary-placeholder', model: 'custom/model:free' });
});
