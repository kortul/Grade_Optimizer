# CHECKPOINT · Grade Optimizer Multiplayer Network Diagnostics
**Дата:** 2026-11-28  
**Репозиторий:** `kortul/Grade_Optimizer`  
**Статус:** диагностика сохранена; код клиента и Worker не меняли.

## Контекст
Продолжаем расследование периодических обрывов Multiplayer WebSocket. Клиент использует `multiplayer.v16.js`, сервер — Cloudflare Worker / Durable Object. Симптом: браузер остаётся некоторое время в `connected: true`, перестаёт получать Pong и сообщения, затем WebSocket закрывается с кодом `1006` (`wasClean: false`). Параллельно HTTPS `/status` иногда отвечает нормально, иногда с таймаутом около 3.5–5 секунд.

**Новая важная информация от пользователя:** на одном компьютере включён VPN с выходом в Израиле; второй компьютер находится в Санкт-Петербурге и работает без VPN. Пока не установлено, какой из двух clientId ниже соответствует VPN-компьютеру, а какой — компьютеру в СПб. Это нужно уточнить перед выводами.

## Данные двух компьютеров из последнего сравнения

### Компьютер A — стабильный в момент теста
Client ID заканчивается на `77122404` (server `idSuffix: 77122404`).

Два HTTPS-запроса к Worker с интервалом примерно 3 секунды:

| Метрика | Снимок 1 | Снимок 2 |
|---|---:|---:|
| HTTPS статус / задержка | 200 / 425 мс | 200 / 551 мс |
| local `connected` | true | true |
| local `lastPongAgeMs` | 1767 мс | 1331 мс |
| server `lastPingAgeMs` | 125 мс | 1688 мс |
| server `pingCount` | 25 | 26 |
| server `stateMessagesReceived` | 445 | 491 |
| server `lastStateAgeMs` | 40 мс | 118 мс |
| server `rejectedStates` | 0 | 0 |

В итоговой локальной диагностике: `socketReadyState: 1`, `heartbeatRecoveryCount: 0`, `lastBufferedAmount: 0`, `droppedQueuedStates: 0`, `lastSendError: ""`, `rttMs: 303` мс, `lastClose: null`.

**Вывод:** в момент тестирования двусторонний WebSocket-обмен работал. Сервер получал Ping и State, а клиент получал Pong/ack.

### Компьютер B — проблемный
Client ID заканчивается на `7530bb8d` (server `idSuffix: 7530bb8d`).

В последнем запуске проверки:

- Первый независимый HTTPS `/status` запрос: `AbortError` примерно через 5134 мс.
- Второй HTTPS запрос: HTTP 200, но с задержкой 1898 мс.
- Сервер нашёл клиент: `clientFound: true`.
- Серверные метрики найденной сессии: `lastSeenAgeMs: 19341`, `lastMessageAgeMs: 19341`, `lastPingAgeMs: null`, `pingCount: 0`.
- Сервер видел только 9 State (`stateMessagesReceived: 9`, `acceptedStates: 9`, `rejectedStates: 0`), последний `seq: 1606`; последнее сообщение было примерно 19.3 секунды назад.
- Локально: `lastPingAgeMs: 412` мс, `lastPongAgeMs: 20006` мс, `lastSocketMessageAgeMs: 19531` мс.
- Локально на момент итоговой диагностики: `connected: false`, `socketReadyState: null`, `heartbeatRecoveryCount: 6`, `httpHealthReachable: false`, `httpHealthError: "timeout"`, `httpHealthLatencyMs: 3529` мс.
- WebSocket закрылся с `code: 1006`, `wasClean: false`; назначено переподключение.

**Вывод:** браузер пытался отправлять heartbeat, но Worker не регистрировал новые Ping/State. При этом HTTP иногда восстанавливался и находил старую Durable Object-сессию. Это указывает на сбой/обрыв транспортного обмена на маршруте между этим браузером и Worker, но ещё не определяет точную причину и направление сбоя. `WebSocket.send()` без исключения не гарантирует доставку.

## Дополнительные наблюдения
- На стабильном компьютере Worker принимал примерно 15–16 State/сек в момент короткого сравнения; обычная клиентская частота — до 25 State/сек.
- В серверном Worker лимит — 45 сообщений/сек. Текущая нагрузка Ping + State существенно ниже этого лимита.
- В проблемной сессии `rejectedStates: 0` и пустой `lastStateRejectReason`: сервер не показывает, что отвергал State из-за валидации.
- `lastBufferedAmount: 0` и `droppedQueuedStates: 0`: локальная очередь исходящих данных не выглядела переполненной.
- Ошибка `overview:TERRAIN_NOT_RESOLVED` / «Режим skier не запущен» — отдельная проблема разрешения Terrain, не доказательство неисправности Multiplayer.
- В предыдущих логах были и другие clientId/переподключения; для следующего теста ориентироваться прежде всего на актуальные последние ID выше.

## Рабочая гипотеза
Наиболее вероятно, что проблема связана с нестабильностью сетевого маршрута/транспорта к Cloudflare на компьютере B. С учётом новой информации нужно в первую очередь проверить влияние VPN и различие сетевых маршрутов между израильским VPN и прямым подключением из Санкт-Петербурга.

Это пока **гипотеза, а не установленная причина**. По имеющимся данным нельзя утверждать, что виноват VPN, провайдер, Cloudflare или конкретное направление передачи.

## План продолжения
1. Сначала сопоставить физические компьютеры с clientId: какой suffix (`77122404` или `7530bb8d`) — компьютер с израильским VPN, а какой — компьютер в СПб без VPN.
2. На проблемном компьютере выполнить A/B-тест на том же устройстве и в том же браузере: VPN выключен → наблюдение; VPN включён с израильским выходом → наблюдение. Менять только VPN, не обновлять код и не менять одновременно браузер/сеть/Worker.
3. Для каждого режима дать соединению поработать несколько минут и сохранить:
   - `connected`, `socketReadyState`
   - `lastPingAgeMs`, `lastPongAgeMs`, `lastSocketMessageAgeMs`
   - `heartbeatRecoveryCount`, `lastClose`
   - `httpHealthReachable`, `httpHealthLatencyMs`, `httpHealthError`
   - `httpHealthServerSelf`: `lastPingAgeMs`, `pingCount`, `lastStateAgeMs`, `stateMessagesReceived`, `lastStateSeq`
4. Если смена VPN меняет результат воспроизводимо, отдельно проверить другой VPN endpoint/регион или мобильный интернет. Не делать сразу несколько изменений.
5. Только после сетевого A/B-теста решать, нужны ли изменения в heartbeat/reconnect-коде или Worker.

## Повторный тест HTTPS ↔ серверная телеметрия
Запустить в DevTools Console на проверяемом компьютере. Скрипт делает два независимых `/status` запроса с интервалом 3 секунды, не закрывая WebSocket:

```javascript
(async () => {
  const getDiagnostics = () =>
    window.__GRADE_OPTIMIZER_MODE_API.diagnostics().multiplayer;

  const initial = getDiagnostics();
  const url = new URL(initial.endpoint);
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  url.pathname = url.pathname.replace(/\\/ws\\/?$/i, '') + '/status';
  url.search = '';
  url.searchParams.set('clientId', initial.clientId);

  async function sample() {
    const local = getDiagnostics();
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(url.toString(), {
        cache: 'no-store', signal: controller.signal
      });
      const server = await response.json();
      return {
        reachable: response.ok,
        status: response.status,
        latencyMs: Math.round(performance.now() - started),
        local: {
          connected: local.connected,
          lastPingAgeMs: local.lastPingAgeMs,
          lastPongAgeMs: local.lastPongAgeMs,
          lastSocketMessageAgeMs: local.lastSocketMessageAgeMs,
          lastStateAckAgeMs: local.lastStateAckAgeMs
        },
        server: {
          clientFound: server.clientFound,
          self: server.self
        }
      };
    } catch (error) {
      return {
        reachable: false,
        error: error.name + ': ' + error.message,
        latencyMs: Math.round(performance.now() - started)
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const first = await sample();
  await new Promise(resolve => setTimeout(resolve, 3000));
  const second = await sample();

  console.log(JSON.stringify({
    clientId: initial.clientId,
    first,
    second,
    finalLocal: getDiagnostics()
  }, null, 2));
})();
```

**Важно:** у `httpHealthServerSelf` в обычной диагностике может быть старый снимок. Для сравнения использовать свежие ответы этого скрипта и смотреть `lastSeenAgeMs` / `lastPingAgeMs` вместе с локальным временем последнего Pong.

## Ограничения / что не делать пока
- Не менять таймауты heartbeat только для маскировки симптома.
- Не менять частоту State и лимиты сервера без доказательств перегрузки.
- Не деплоить Worker и не менять `multiplayer.v16.js` до проверки VPN A/B.
- Не считать один успешный HTTPS запрос доказательством стабильности WebSocket.
- Не делать вывод о причине, пока не установлено соответствие clientId ↔ физический компьютер ↔ VPN.
