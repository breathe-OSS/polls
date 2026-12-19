import { connect, renderBars, staffKey } from './live.js';

const $ = (id) => document.getElementById(id);
const screen = $('screen');
const bars = $('bars');
const hint = $('hint');

let state = null;
let stepping = false;

const key = await staffKey($('key-form'));
screen.hidden = false;
hint.hidden = false;

const live = connect({
  key,
  onStatus() {},
  onState(next) {
    stepping = false;
    state = next;
    render();
  },
});

function render() {
  const idle = state.phase === 'waiting' || state.index === null;
  screen.classList.toggle('idle-screen', idle);
  bars.hidden = idle;
  $('stats').hidden = idle && state.voters === 0;
  $('voters').textContent = `${state.voters} connected`;
  if (idle) {
    $('eyebrow').textContent = '';
    $('question').textContent = 'Scan to vote';
    $('votes').textContent = String(state.voters);
    $('votes-label').textContent = state.voters === 1 ? 'person here' : 'people here';
    $('voters').textContent = '';
    return;
  }
  const phaseText = { open: 'Voting open', closed: 'Voting closed', revealed: 'Answer' }[state.phase];
  $('eyebrow').textContent = `Question ${state.index + 1} of ${state.total} · ${phaseText}`;
  $('question').textContent = state.question;
  const votes = renderBars(bars, state);
  $('votes').textContent = String(votes);
  $('votes-label').textContent = votes === 1 ? 'vote' : 'votes';
}

function nextPoll() {
  let next = state.index === null ? state.polls.findIndex((p) => p.votes === 0) : state.index + 1;
  if (next === -1) {
    next = 0;
  }
  if (next >= state.total) {
    return { type: 'clear' };
  }
  return { type: 'open', poll: next };
}

const STEP = {
  waiting: () => nextPoll(),
  open: () => ({ type: 'close' }),
  closed: () => (state.hasAnswer ? { type: 'reveal' } : nextPoll()),
  revealed: () => nextPoll(),
};

function step() {
  if (stepping) {
    return;
  }
  stepping = live.send(STEP[state.phase]());
  setTimeout(() => {
    stepping = false;
  }, 1000);
}

const KEYS = {
  ArrowRight: step,
  PageDown: step,
  ' ': step,
  w: () => live.send({ type: 'clear' }),
  f: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()),
  h: () => {
    hint.hidden = !hint.hidden;
  },
};

document.addEventListener('keydown', (event) => {
  const action = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (action && state !== null && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    action();
  }
});
