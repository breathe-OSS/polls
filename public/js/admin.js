import { connect, forgetKey, renderBars, staffKey } from './live.js';

const $ = (id) => document.getElementById(id);
const list = $('list');

let state = null;

const key = await staffKey($('key-form'));
$('admin').hidden = false;

const live = connect({
  key,
  onStatus(up) {
    $('status').classList.toggle('live', up);
    $('status').title = up ? 'Connected' : 'Reconnecting';
  },
  onState(next) {
    state = next;
    render();
  },
});

const PHASE_TEXT = {
  waiting: 'Screen clear',
  open: 'Voting open',
  closed: 'Voting closed',
  revealed: 'Answer shown',
};

const ACTIONS = [
  { label: 'Open', type: 'open', className: 'btn-filled', enabled: (i) => !(state.index === i && state.phase === 'open') },
  { label: 'Close', type: 'close', className: 'btn-tonal', enabled: (i) => state.index === i && state.phase === 'open' },
  {
    label: 'Reveal answer',
    type: 'reveal',
    className: 'btn-tonal',
    enabled: (i) => state.index === i && state.phase !== 'revealed' && state.polls[i].hasAnswer,
  },
  {
    label: 'Reset votes',
    type: 'reset',
    className: 'btn-text',
    enabled: (i) => state.polls[i].votes > 0,
    confirm: (i) => `Delete all ${state.polls[i].votes} votes on question ${i + 1}?`,
  },
];

function buildRow(i) {
  const row = document.createElement('section');
  row.className = 'poll-row';
  row.innerHTML = '<h2></h2><span class="sub"></span><div class="bars" hidden></div><div class="actions"></div>';
  row.querySelector('h2').textContent = `${i + 1}. ${state.polls[i].question}`;
  row.querySelector('.actions').append(
    ...ACTIONS.map((action) => {
      const button = document.createElement('button');
      button.className = action.className;
      button.textContent = action.label;
      button.addEventListener('click', () => {
        if (action.confirm && !confirm(action.confirm(i))) {
          return;
        }
        live.send({ type: action.type, poll: i });
      });
      return button;
    })
  );
  return row;
}

function render() {
  if (list.children.length !== state.polls.length) {
    list.replaceChildren(...state.polls.map((_, i) => buildRow(i)));
  }
  $('phase').textContent =
    state.index === null ? PHASE_TEXT.waiting : `Question ${state.index + 1} · ${PHASE_TEXT[state.phase]}`;
  $('voters').textContent = `${state.voters} connected`;

  [...list.children].forEach((row, i) => {
    const current = state.index === i;
    const poll = state.polls[i];
    row.classList.toggle('current', current);
    row.querySelector('.sub').textContent = `${poll.votes} ${poll.votes === 1 ? 'vote' : 'votes'}${
      poll.hasAnswer ? '' : ' · no right answer'
    }`;
    const bars = row.querySelector('.bars');
    bars.hidden = !current;
    if (current) {
      renderBars(bars, { ...state, phase: 'revealed' });
    }
    [...row.querySelector('.actions').children].forEach((button, j) => {
      button.disabled = !ACTIONS[j].enabled(i);
    });
  });
}

$('clear').addEventListener('click', () => live.send({ type: 'clear' }));
$('reset-all').addEventListener('click', () => {
  if (confirm('Delete every vote on every question and clear the screen?')) {
    live.send({ type: 'resetAll' });
  }
});
$('logout').addEventListener('click', () => {
  forgetKey();
  location.reload();
});
