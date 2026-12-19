const KEY_STORAGE = 'breatheoss-polls-key';
const DEVICE_STORAGE = 'breatheoss-polls-device';
const RETRY_MS = [500, 1000, 2000, 4000];

function storageGet(name) {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function storageSet(name, value) {
  try {
    if (value === null) {
      localStorage.removeItem(name);
    } else {
      localStorage.setItem(name, value);
    }
  } catch {}
}

export function deviceId() {
  let id = storageGet(DEVICE_STORAGE);
  if (id === null) {
    id = crypto.randomUUID();
    storageSet(DEVICE_STORAGE, id);
  }
  return id;
}

export function connect({ key = null, onState, onStatus }) {
  const url = new URL('/ws', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (key !== null) {
    url.searchParams.set('key', key);
  }
  let socket = null;
  let attempt = 0;

  function open() {
    socket = new WebSocket(url);
    socket.addEventListener('open', () => {
      attempt = 0;
      onStatus(true);
      if (key === null) {
        socket.send(JSON.stringify({ type: 'hello', device: deviceId() }));
      }
    });
    socket.addEventListener('message', (event) => {
      onState(JSON.parse(event.data));
    });
    socket.addEventListener('close', () => {
      onStatus(false);
      setTimeout(open, RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
      attempt += 1;
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && socket.readyState === WebSocket.CLOSED) {
      attempt = 0;
      open();
    }
  });

  open();

  return {
    send(message) {
      if (socket.readyState !== WebSocket.OPEN) {
        return false;
      }
      socket.send(JSON.stringify(message));
      return true;
    },
  };
}

export async function staffKey(form) {
  const input = form.querySelector('input');
  const error = form.querySelector('.error');
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('key');
  if (fromHash !== null) {
    history.replaceState(null, '', location.pathname);
  }

  async function valid(key) {
    const res = await fetch(`/api/check?key=${encodeURIComponent(key)}`);
    return res.ok;
  }

  for (const key of [fromHash, storageGet(KEY_STORAGE)]) {
    if (key !== null && (await valid(key))) {
      storageSet(KEY_STORAGE, key);
      return key;
    }
  }

  form.hidden = false;
  input.focus();
  return new Promise((resolve) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const key = input.value.trim();
      if (await valid(key)) {
        storageSet(KEY_STORAGE, key);
        form.hidden = true;
        resolve(key);
      } else {
        error.hidden = false;
      }
    });
  });
}

export function forgetKey() {
  storageSet(KEY_STORAGE, null);
}

const LETTERS = 'ABCDEFGH';

export function letter(i) {
  return LETTERS[i];
}

export function renderBars(container, state) {
  const counts = state.counts ?? [];
  const votes = counts.reduce((sum, n) => sum + n, 0);
  const max = Math.max(1, ...counts);
  const revealed = state.phase === 'revealed';
  container.classList.toggle('revealed', revealed);

  if (container.children.length !== state.options.length || container.dataset.poll !== String(state.index)) {
    container.dataset.poll = String(state.index);
    container.replaceChildren(
      ...state.options.map((text, i) => {
        const row = document.createElement('div');
        row.className = 'bar';
        row.innerHTML =
          '<div class="bar-fill"></div><span class="bar-tag"></span><span class="bar-label"></span><span class="bar-value"></span>';
        row.querySelector('.bar-tag').textContent = letter(i);
        row.querySelector('.bar-label').textContent = text;
        return row;
      })
    );
  }

  [...container.children].forEach((row, i) => {
    const n = counts[i] ?? 0;
    const pct = votes === 0 ? 0 : Math.round((n / votes) * 100);
    row.classList.toggle('answer', revealed && state.answer === i);
    row.querySelector('.bar-fill').style.transform = `scaleX(${n / max})`;
    row.querySelector('.bar-value').textContent = `${pct}%`;
    row.title = `${n} ${n === 1 ? 'vote' : 'votes'}`;
  });
  return votes;
}
