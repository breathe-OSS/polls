import { randomUUID } from 'node:crypto';

const BASE = process.argv[2] ?? 'ws://localhost:8787';
const KEY = process.env.ADMIN_KEY;
const VOTERS = Number(process.argv[3] ?? 500);

if (!KEY) {
  console.error('Set ADMIN_KEY to run the load test');
  process.exit(1);
}

function open(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve(ws), { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
}

function nextState(ws, test) {
  return new Promise((resolve) => {
    const listener = (event) => {
      const state = JSON.parse(event.data);
      if (test(state)) {
        ws.removeEventListener('message', listener);
        resolve(state);
      }
    };
    ws.addEventListener('message', listener);
  });
}

const staff = await open(`${BASE}/ws?key=${encodeURIComponent(KEY)}`);
staff.send(JSON.stringify({ type: 'resetAll' }));
await nextState(staff, (s) => s.phase === 'waiting' && s.polls.every((p) => p.votes === 0));

const voters = await Promise.all(Array.from({ length: VOTERS }, () => open(`${BASE}/ws`)));
const devices = voters.map(() => randomUUID());
voters.forEach((ws, i) => ws.send(JSON.stringify({ type: 'hello', device: devices[i] })));
await nextState(staff, (s) => s.voters === VOTERS);
console.log(`${VOTERS} voters connected`);

staff.send(JSON.stringify({ type: 'open', poll: 0 }));
await Promise.all(voters.map((ws) => nextState(ws, (s) => s.phase === 'open' && s.index === 0)));

const start = performance.now();
const done = nextState(staff, (s) => s.polls[0].votes === VOTERS);
voters.forEach((ws, i) => {
  ws.send(JSON.stringify({ type: 'vote', poll: 0, choice: i % 4 }));
  ws.send(JSON.stringify({ type: 'vote', poll: 0, choice: (i + 1) % 4 }));
});
const final = await done;
console.log(`${VOTERS} votes counted in ${Math.round(performance.now() - start)} ms, counts ${final.counts.join('/')}`);

const again = await open(`${BASE}/ws`);
again.send(JSON.stringify({ type: 'hello', device: devices[1] }));
const rejoined = await nextState(again, (s) => s.myVote !== null);
console.log(`reconnected device keeps its vote: ${rejoined.myVote === 1}`);

staff.send(JSON.stringify({ type: 'close' }));
const closed = await nextState(voters[0], (s) => s.phase === 'closed');
console.log(`voters see results after close: ${Array.isArray(closed.counts)}`);

const sneaky = await open(`${BASE}/ws`);
sneaky.send(JSON.stringify({ type: 'resetAll' }));
await new Promise((r) => setTimeout(r, 500));
staff.send(JSON.stringify({ type: 'reveal' }));
const revealed = await nextState(staff, (s) => s.phase === 'revealed');
console.log(`voter cannot reset: ${revealed.polls[0].votes === VOTERS}, answer ${revealed.answer}`);

const bad = await fetch(BASE.replace('ws', 'http') + '/api/check?key=wrong');
console.log(`wrong key rejected: ${bad.status === 403}`);

staff.send(JSON.stringify({ type: 'resetAll' }));
await nextState(staff, (s) => s.polls[0].votes === 0);
[...voters, staff, again, sneaky].forEach((ws) => ws.close());
