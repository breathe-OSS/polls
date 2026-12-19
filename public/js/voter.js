import { connect, letter, renderBars } from './live.js';

const $ = (id) => document.getElementById(id);
const idle = $('idle');
const poll = $('poll');
const options = $('options');
const results = $('results');
const note = $('note');
const status = $('status');

let state = null;
let pending = null;

const IDLE_TEXT = {
  connecting: ['Connecting', 'Hang on a second.'],
  waiting: ['You’re in', 'The next question shows up here as soon as we open it. Keep this page open.'],
};

const NOTES = {
  open: (voted) => (voted ? 'Vote in. Keep your eyes on the big screen.' : 'Tap an answer. You get one vote.'),
  closed: () => 'Voting’s closed. Here’s how the room voted.',
  revealed: (voted, right) => {
    if (!voted) {
      return 'Here’s the answer.';
    }
    return right ? 'You got it.' : 'Not this time. The right answer is highlighted.';
  },
};

const live = connect({
  onStatus(up) {
    status.classList.toggle('live', up);
    status.title = up ? 'Connected' : 'Reconnecting';
  },
  onState(next) {
    if (next.index !== state?.index || next.myVote !== null) {
      pending = null;
    }
    state = next;
    render();
  },
});

function showIdle([title, text]) {
  idle.hidden = false;
  poll.hidden = true;
  $('idle-title').textContent = title;
  $('idle-text').textContent = text;
}

function renderOptions(chosen) {
  if (options.dataset.poll !== String(state.index)) {
    options.dataset.poll = String(state.index);
    options.replaceChildren(
      ...state.options.map((text, i) => {
        const button = document.createElement('button');
        button.className = 'option';
        button.innerHTML = '<span class="letter"></span><span></span>';
        button.firstChild.textContent = letter(i);
        button.lastChild.textContent = text;
        button.addEventListener('click', () => vote(i));
        return button;
      })
    );
  }
  options.classList.toggle('locked', chosen !== null);
  [...options.children].forEach((button, i) => {
    button.classList.toggle('chosen', chosen === i);
    button.disabled = chosen !== null;
  });
}

function render() {
  if (state.phase === 'waiting' || state.index === null) {
    showIdle(IDLE_TEXT.waiting);
    return;
  }
  idle.hidden = true;
  poll.hidden = false;
  $('eyebrow').textContent = `Question ${state.index + 1} of ${state.total}`;
  $('question').textContent = state.question;

  const chosen = state.myVote ?? pending;
  const voting = state.phase === 'open';
  options.hidden = !voting;
  results.hidden = voting;
  if (voting) {
    renderOptions(chosen);
  } else {
    renderBars(results, state);
    [...results.children].forEach((row, i) => {
      row.querySelector('.bar-tag').textContent = chosen === i ? 'You' : letter(i);
    });
  }
  note.textContent = NOTES[state.phase](chosen !== null, chosen === state.answer);
}

function vote(choice) {
  if (state.phase !== 'open' || state.myVote !== null || pending !== null) {
    return;
  }
  if (live.send({ type: 'vote', poll: state.index, choice })) {
    pending = choice;
    render();
  }
}

showIdle(IDLE_TEXT.connecting);
