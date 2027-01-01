import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { createServer } from 'node:http';
import { connect, JSONCodec } from 'nats';
import { commandSubject, type GameRequest, type GameReply, type RoomBase } from './protocol.js';

export function workerOptions(type: string, env: NodeJS.ProcessEnv) {
  const subject = commandSubject(type);
  const port = Number(env.HEALTH_PORT || 3010);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid HEALTH_PORT.');
  if (env.NODE_ENV === 'production' && !env.NATS_TOKEN?.trim())
    throw new Error('NATS_TOKEN is required in production.');
  const servers = (env.NATS_SERVERS || 'nats://127.0.0.1:4222').split(',').map(s => s.trim()).filter(Boolean);
  if (!servers.length) throw new Error('Invalid NATS_SERVERS.');
  return { port, subject, servers, queue: 'perabel-' + type + '-workers' };
}

export async function runWorker<Room extends RoomBase>(
  type: NoInfer<Room['gameType']>,
  execute: (request: GameRequest<Room>) => Room,
) {
  if (existsSync('.env')) loadEnvFile('.env');
  const { port, subject, servers, queue } = workerOptions(type, process.env);
  const connection = await connect({
    servers,
    token: process.env.NATS_TOKEN || undefined, name: 'perabel-' + type,
    waitOnFirstConnect: true, maxReconnectAttempts: -1, reconnectTimeWait: 1000, timeout: 3000,
  });
  const codec = JSONCodec<GameRequest<Room> | GameReply<Room>>();
  // Separate subject: probes must never run gameplay commands.
  const probe = connection.subscribe(subject.replace(/\.command$/, '.health'), {
    queue, callback(error, message) {
      if (!error && !stopping && connected)
        message.respond(Buffer.from(JSON.stringify({ type, protocol: 1 })));
    },
  });
  const subscription = connection.subscribe(subject, { queue });
  let connected = true, stopping = false;
  const health = createServer((_request, response) => {
    const ready = connected && !stopping && !connection.isClosed() && !subscription.isClosed() && !probe.isClosed();
    response.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ service: type + '-server', ready }));
  });
  async function stop() {
    if (stopping) return;
    stopping = true;
    health.close();
    await connection.drain();
  }
  const signal = () => { void stop().catch(error => { console.error(error); process.exitCode = 1; }); };
  process.once('SIGTERM', signal);
  process.once('SIGINT', signal);
  try {
    await connection.flush();
    await new Promise<void>((resolve, reject) => {
      health.once('error', reject);
      health.listen(port, '0.0.0.0', () => { health.off('error', reject); resolve(); });
    });
    void (async () => {
      for await (const status of connection.status()) {
        if (status.type === 'disconnect') connected = false;
        if (status.type === 'reconnect') connected = true;
      }
    })();
    console.log('Game worker ready: ' + type);
    for await (const message of subscription) {
      if (!message.reply) continue;
      let reply: GameReply<Room>;
      try {
        reply = { success: true, room: execute(codec.decode(message.data) as GameRequest<Room>) };
      } catch (error) {
        reply = { success: false, message: error instanceof Error ? error.message : 'Game command failed.' };
      }
      message.respond(codec.encode(reply));
    }
    const error = await connection.closed();
    if (error) throw error;
  } finally {
    process.off('SIGTERM', signal);
    process.off('SIGINT', signal);
    health.close();
    await connection.close();
  }
}
