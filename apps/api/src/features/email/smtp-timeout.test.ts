import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { sendViaSmtp, type SmtpConnector, type SmtpSocket } from './smtp-client.ts';

const PAST_THE_LIMIT_MS = 20_000;

const message = {
  host: 'smtp.example.com',
  port: 465,
  user: 'user',
  password: 'pass',
  from: 'dq@example.com',
  to: 'to@example.com',
  subject: 'Hi',
  text: 'body',
};

const never = () => new Promise<never>(() => {});

/** Answers the replies in order, then stays silent. */
function silentAfter(replies: string[]) {
  const left = [...replies];
  const state = { closed: 0 };
  const socket: SmtpSocket = {
    readLine: async () => left.shift() ?? never(),
    write: async () => {},
    close: async () => {
      state.closed += 1;
    },
  };
  return { socket, state };
}

/** Starts a send, lets it reach the silent step, and moves the clock past the limit. */
async function sendPastTheLimit(t: TestContext, connect: SmtpConnector, port = message.port) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const outcome = sendViaSmtp({ ...message, port }, connect).then(
    () => 'sent',
    (error: Error) => error.message,
  );
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(PAST_THE_LIMIT_MS);
  return outcome;
}

test('a server that never greets fails the send and closes the socket', { timeout: 5_000 }, async (t) => {
  const { socket, state } = silentAfter([]);
  assert.match(await sendPastTheLimit(t, async () => socket), /took longer/);
  assert.equal(state.closed, 1);
});

test('the limit covers the connection, and a socket that opens late is closed', { timeout: 5_000 }, async (t) => {
  const { socket, state } = silentAfter([]);
  let open = (_socket: SmtpSocket) => {};
  const connecting = new Promise<SmtpSocket>((resolve) => (open = resolve));
  assert.match(await sendPastTheLimit(t, () => connecting), /took longer/);
  open(socket);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.closed, 1);
});

test('the limit covers the upgraded socket, which is the one closed', { timeout: 5_000 }, async (t) => {
  const upgraded = silentAfter([]);
  const plain = silentAfter(['220 ready', '250 hello', '220 go ahead']);
  plain.socket.startTls = async () => upgraded.socket;
  assert.match(await sendPastTheLimit(t, async () => plain.socket, 587), /took longer/);
  assert.equal(upgraded.state.closed, 1);
});

test('a close that never ends does not hold the send', { timeout: 5_000 }, async (t) => {
  const { socket } = silentAfter([]);
  assert.match(await sendPastTheLimit(t, async () => ({ ...socket, close: never })), /took longer/);
});

test('a server silent on QUIT has already accepted the mail', { timeout: 5_000 }, async (t) => {
  const accepted = ['220 ready', '250 hello', '235 ok', '250 ok', '250 ok', '354 go ahead', '250 queued'];
  const { socket, state } = silentAfter(accepted);
  assert.equal(await sendPastTheLimit(t, async () => socket), 'sent');
  assert.equal(state.closed, 1);
});
