import { DurableObject } from 'cloudflare:workers';
import { POLLS } from './polls';

interface Env {
  ROOM: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  ADMIN_KEY?: string;
}

type Phase = 'waiting' | 'open' | 'closed' | 'revealed';
type Role = 'voter' | 'staff';

interface Attachment {
  role: Role;
  device: string | null;
}

interface Message {
  type?: unknown;
  poll?: unknown;
  choice?: unknown;
  device?: unknown;
}

const ROOM_NAME = 'devfest-jammu-2026';
const STAFF_PUSH_MS = 250;
const MAX_MESSAGE = 256;
const DEVICE_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

function isStaffKey(env: Env, key: string | null): boolean {
  if (!env.ADMIN_KEY || key === null) {
    return false;
  }
  const a = new TextEncoder().encode(key);
  const b = new TextEncoder().encode(env.ADMIN_KEY);
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

function pollIndex(value: unknown): number | null {
  if (Number.isInteger(value) && (value as number) >= 0 && (value as number) < POLLS.length) {
    return value as number;
  }
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = url.searchParams.get('key');

    if (url.pathname === '/api/check') {
      return new Response(null, { status: isStaffKey(env, key) ? 204 : 403 });
    }
    if (url.pathname !== '/ws') {
      return env.ASSETS.fetch(request);
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 });
    }
    if (key !== null && !isStaffKey(env, key)) {
      return new Response('Wrong key', { status: 403 });
    }
    const role: Role = key === null ? 'voter' : 'staff';
    const room = env.ROOM.get(env.ROOM.idFromName(ROOM_NAME));
    return room.fetch(new Request(`https://room/${role}`, { headers: { Upgrade: 'websocket' } }));
  },
} satisfies ExportedHandler<Env>;

export class Room extends DurableObject<Env> {
  phase: Phase = 'waiting';
  current: number | null = null;
  votes: Map<string, number>[] = POLLS.map(() => new Map());
  staffTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec(
      'CREATE TABLE IF NOT EXISTS votes (poll INTEGER, device TEXT, choice INTEGER, PRIMARY KEY (poll, device))'
    );
    sql.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');

    for (const row of sql.exec<{ poll: number; device: string; choice: number }>(
      'SELECT poll, device, choice FROM votes'
    )) {
      this.votes[row.poll]?.set(row.device, row.choice);
    }

    const saved = sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'state'").toArray();
    if (saved.length > 0) {
      const state = JSON.parse(saved[0].value);
      this.phase = state.phase;
      this.current = state.current;
    }
  }

  async fetch(request: Request): Promise<Response> {
    const role: Role = new URL(request.url).pathname === '/staff' ? 'staff' : 'voter';
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ role, device: null } satisfies Attachment);
    server.send(this.view(role, null));
    this.scheduleStaffPush();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) {
      return;
    }
    let msg: Message;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as Attachment;

    if (msg.type === 'hello') {
      if (typeof msg.device === 'string' && DEVICE_PATTERN.test(msg.device)) {
        att.device = msg.device;
        ws.serializeAttachment(att);
      }
      ws.send(this.view(att.role, att.device));
      return;
    }
    if (msg.type === 'vote') {
      this.vote(att, msg);
      ws.send(this.view(att.role, att.device));
      return;
    }
    if (att.role === 'staff' && typeof msg.type === 'string' && Object.hasOwn(this.actions, msg.type)) {
      this.actions[msg.type](msg);
    }
  }

  async webSocketClose() {
    this.scheduleStaffPush();
  }

  actions: Record<string, (msg: Message) => void> = {
    open: (msg) => {
      const poll = pollIndex(msg.poll);
      if (poll !== null) {
        this.setState(poll, 'open');
      }
    },
    close: () => {
      if (this.current !== null) {
        this.setState(this.current, 'closed');
      }
    },
    reveal: () => {
      if (this.current !== null && POLLS[this.current].answer !== null) {
        this.setState(this.current, 'revealed');
      }
    },
    clear: () => {
      this.setState(null, 'waiting');
    },
    reset: (msg) => {
      const poll = pollIndex(msg.poll);
      if (poll !== null) {
        this.ctx.storage.sql.exec('DELETE FROM votes WHERE poll = ?', poll);
        this.votes[poll].clear();
        this.broadcast();
      }
    },
    resetAll: () => {
      this.ctx.storage.sql.exec('DELETE FROM votes');
      this.votes.forEach((votes) => votes.clear());
      this.setState(null, 'waiting');
    },
  };

  vote(att: Attachment, msg: Message) {
    const poll = this.current;
    if (this.phase !== 'open' || poll === null || msg.poll !== poll || att.device === null) {
      return;
    }
    const choice = msg.choice;
    if (!Number.isInteger(choice) || (choice as number) < 0 || (choice as number) >= POLLS[poll].options.length) {
      return;
    }
    const votes = this.votes[poll];
    if (votes.has(att.device)) {
      return;
    }
    votes.set(att.device, choice as number);
    this.ctx.storage.sql.exec('INSERT OR IGNORE INTO votes VALUES (?, ?, ?)', poll, att.device, choice);
    this.scheduleStaffPush();
  }

  setState(current: number | null, phase: Phase) {
    this.current = current;
    this.phase = phase;
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO meta VALUES ('state', ?)",
      JSON.stringify({ current, phase })
    );
    this.broadcast();
  }

  counts(poll: number): number[] {
    const counts = POLLS[poll].options.map(() => 0);
    for (const choice of this.votes[poll].values()) {
      counts[choice] += 1;
    }
    return counts;
  }

  view(role: Role, device: string | null): string {
    const poll = this.current === null ? null : POLLS[this.current];
    const showResults = role === 'staff' || this.phase === 'closed' || this.phase === 'revealed';
    const state = {
      type: 'state',
      phase: this.phase,
      index: this.current,
      total: POLLS.length,
      question: poll?.question ?? null,
      options: poll?.options ?? null,
      hasAnswer: poll !== null && poll.answer !== null,
      answer: poll !== null && (role === 'staff' || this.phase === 'revealed') ? poll.answer : null,
      counts: this.current !== null && showResults ? this.counts(this.current) : null,
    };
    if (role === 'staff') {
      return JSON.stringify({
        ...state,
        voters: this.ctx.getWebSockets('voter').length,
        polls: POLLS.map((p, i) => ({ question: p.question, hasAnswer: p.answer !== null, votes: this.votes[i].size })),
      });
    }
    const mine = this.current === null || device === null ? undefined : this.votes[this.current].get(device);
    return JSON.stringify({ ...state, myVote: mine ?? null });
  }

  broadcast() {
    const voterViews = new Map<number | null, string>();
    for (const ws of this.ctx.getWebSockets('voter')) {
      const att = ws.deserializeAttachment() as Attachment;
      const mine = this.current === null || att.device === null ? null : (this.votes[this.current].get(att.device) ?? null);
      if (!voterViews.has(mine)) {
        voterViews.set(mine, this.view('voter', att.device));
      }
      ws.send(voterViews.get(mine)!);
    }
    this.pushStaff();
  }

  scheduleStaffPush() {
    if (this.staffTimer === null) {
      this.staffTimer = setTimeout(() => this.pushStaff(), STAFF_PUSH_MS);
    }
  }

  pushStaff() {
    if (this.staffTimer !== null) {
      clearTimeout(this.staffTimer);
      this.staffTimer = null;
    }
    const view = this.view('staff', null);
    for (const ws of this.ctx.getWebSockets('staff')) {
      ws.send(view);
    }
  }
}
