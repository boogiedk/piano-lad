function listen(target, type, listener) {
  if (!target) return () => {};
  if (typeof target.addEventListener === 'function' && typeof target.removeEventListener === 'function') {
    target.addEventListener(type, listener);
    return () => target.removeEventListener(type, listener);
  }

  const property = 'on' + type;
  const previous = target[property];
  const handler = event => {
    previous?.call(target, event);
    listener(event);
  };
  target[property] = handler;
  return () => {
    if (target[property] === handler) target[property] = previous ?? null;
  };
}

function bluetoothBridge() {
  const bridge = globalThis.window?.midiweb;
  return bridge?.bluetoothMIDIAvailable === true && typeof bridge.openBluetoothMIDI === 'function'
    ? bridge
    : null;
}

function portPriority(port) {
  const label = [port.name, port.manufacturer].join(' ');
  if (/\b(?:midiweb\s+in|virtual|iac|midi\s+through|loopmidi)\b/i.test(label)) return 0;
  return /\bfp[\s_\p{Pd}]?10\b/iu.test(label) ? 2 : 1;
}

function describePort(port) {
  return { id: port.id, name: port.name?.trim() || 'MIDI-вход' };
}

function packetTime(event) {
  let time = event.timeStamp ?? event.receivedTime;
  if (time > 1e12) time -= performance.timeOrigin;
  return Number.isFinite(time) && time >= 0 ? time : performance.now();
}

function readPacket(data, receive) {
  // Web MIDI normally delivers one message. A bridge may bundle messages into one packet.
  let status = 0;
  let first = -1;
  for (const byte of data) {
    if (!Number.isInteger(byte) || byte < 0 || byte > 0xff) {
      status = 0;
      first = -1;
    } else if (byte >= 0xf8) {
      continue; // Real-time messages can appear between data bytes.
    } else if (byte >= 0x80) {
      status = byte < 0xf0 ? byte : 0;
      first = -1;
    } else if (status && (status & 0xe0) !== 0xc0) {
      if (first < 0) first = byte;
      else {
        receive(status, first, byte);
        first = -1;
      }
    }
  }
}

async function closeInput(input) {
  try {
    await input.close?.();
  } catch {
    // A disconnected port can reject close(). Its listener is already removed.
  }
}

export function createMidi({ onInput = () => {}, onStatus = () => {} } = {}) {
  const document = globalThis.document;
  const window = globalThis.window;
  const held = new Map();
  const pedals = new Uint8Array(16);
  let access;
  let accessRequest;
  let active;
  let preferredId = '';
  let availablePorts = [];
  let stopWatchingAccess;
  let pageHidden = false;
  let destroyed = false;
  let status = { state: 'idle', ports: [], id: '', name: '', bluetooth: Boolean(bluetoothBridge()), error: '' };

  function getStatus() {
    return {
      ...status,
      ports: status.ports.map(port => ({ ...port })),
      bluetooth: !destroyed && Boolean(bluetoothBridge()),
    };
  }

  function publish(state, error = '') {
    const port = active ? describePort(active.input) : { id: '', name: '' };
    const next = {
      state,
      ports: availablePorts.map(describePort),
      ...port,
      bluetooth: !destroyed && Boolean(bluetoothBridge()),
      error,
    };
    if (JSON.stringify(status) === JSON.stringify(next)) return;
    status = next;
    onStatus(getStatus());
  }

  function emit(type, note, velocity, time) {
    onInput({ type, note, velocity, time });
  }

  function releaseNote(note, channel, velocity, time) {
    const previous = held.get(note) ?? 0;
    if (!(previous & channel)) return;
    const remaining = previous & ~channel;
    if (remaining) held.set(note, remaining);
    else {
      held.delete(note);
      emit('up', note, velocity, time);
    }
  }

  function setPedal(channel, velocity, time) {
    const previous = Math.max(...pedals);
    pedals[channel] = velocity;
    const current = Math.max(...pedals);
    if (previous !== current || velocity === current) emit('pedal', 64, current, time);
  }

  function panic() {
    const time = performance.now();
    const notes = [...held.keys()];
    const hadPedal = pedals.some(Boolean);
    held.clear();
    pedals.fill(0);
    for (const note of notes) emit('up', note, 0, time);
    if (hadPedal) emit('pedal', 64, 0, time);
  }

  function handleMessage(statusByte, note, velocity, time) {
    const type = statusByte & 0xf0;
    const channel = statusByte & 0x0f;
    const channelMask = 1 << channel;
    if (type === 0x90 && velocity > 0) {
      const previous = held.get(note) ?? 0;
      held.set(note, previous | channelMask);
      if (!previous) emit('down', note, velocity, time);
    } else if (type === 0x80 || type === 0x90) {
      releaseNote(note, channelMask, velocity, time);
    } else if (type === 0xb0 && note === 64) {
      setPedal(channel, velocity, time);
    } else if (type === 0xb0 && (note === 120 || note === 123)) {
      for (const key of held.keys()) releaseNote(key, channelMask, 0, time);
    } else if (type === 0xb0 && note === 121 && pedals[channel]) {
      setPedal(channel, 0, time);
    }
  }

  function detachInput() {
    const previous = active;
    active = undefined;
    if (!previous) return;
    previous.stopListening?.();
    if (previous.ready) void closeInput(previous.input);
    panic();
  }

  function showInputState() {
    if (!active) publish('waiting');
    else if (active.error) publish('error', active.error);
    else publish(active.ready ? 'connected' : 'connecting');
  }

  async function openInput(binding) {
    const { input } = binding;
    try {
      await input.open?.();
      if (active !== binding) {
        if (active?.input !== input) void closeInput(input);
        return;
      }

      binding.stopListening = listen(input, 'midimessage', event => {
        if (active !== binding || pageHidden || document?.hidden || input.state === 'disconnected') return;
        const time = packetTime(event);
        readPacket(event.data ?? [], (byte, note, velocity) => {
          if (active === binding) handleMessage(byte, note, velocity, time);
        });
      });
      binding.ready = true;
    } catch {
      binding.error = 'Не удалось открыть MIDI-вход. Проверьте подключение и повторите попытку.';
    }
    if (active === binding) showInputState();
  }

  function refreshInputs(retry = false) {
    if (!access || destroyed) return;
    availablePorts = [...access.inputs.values()].filter(input => input.state !== 'disconnected');
    availablePorts.sort((left, right) => portPriority(right) - portPriority(left));
    const fallback = availablePorts[0];
    const current = availablePorts.includes(active?.input) ? active.input : undefined;
    const preferred = availablePorts.find(input => input.id === preferredId);
    const keepCurrent = current && portPriority(current) === portPriority(fallback);
    const input = preferred ?? (keepCurrent ? current : fallback);

    if (active?.input !== input || (retry && active?.error)) {
      detachInput();
      if (input && !destroyed) {
        const binding = { input, ready: false, error: '' };
        active = binding;
        binding.opening = openInput(binding);
      }
    }
    showInputState();
  }

  function connect() {
    if (destroyed) return Promise.resolve(getStatus());
    if (access) {
      refreshInputs(true);
      return Promise.resolve(active?.opening).then(getStatus);
    }
    if (accessRequest) return accessRequest;

    const navigator = globalThis.navigator;
    if (typeof navigator?.requestMIDIAccess !== 'function') {
      publish('unsupported', 'В этом браузере нет Web MIDI. На iPhone и iPad откройте тренажёр в MIDIWeb Browser.');
      return Promise.resolve(getStatus());
    }

    let permission;
    try {
      permission = navigator.requestMIDIAccess({ sysex: false });
    } catch (error) {
      permission = Promise.reject(error);
    }

    const request = async () => {
      try {
        const granted = await permission;
        if (destroyed) return getStatus();
        if (typeof granted?.inputs?.values !== 'function') throw new TypeError('Invalid MIDI access');
        access = granted;
        stopWatchingAccess = listen(access, 'statechange', () => refreshInputs());
        refreshInputs();
        await active?.opening;
      } catch (error) {
        if (destroyed) return getStatus();
        stopWatchingAccess?.();
        stopWatchingAccess = undefined;
        access = undefined;
        availablePorts = [];
        detachInput();
        if (['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(error?.name)) {
          publish('denied', 'Доступ к MIDI запрещён. Разрешите MIDI для этого сайта и подключитесь снова.');
        } else if (error?.name === 'NotSupportedError') {
          publish('unsupported', 'Web MIDI недоступен. На iPhone и iPad откройте тренажёр в MIDIWeb Browser.');
        } else {
          publish('error', 'Не удалось получить доступ к MIDI. Повторите попытку подключения.');
        }
      }
      return getStatus();
    };
    accessRequest = request().finally(() => { accessRequest = undefined; });
    publish('connecting');
    return accessRequest;
  }

  function bluetooth() {
    try {
      return !destroyed && bluetoothBridge()?.openBluetoothMIDI() === true;
    } catch {
      return false;
    }
  }

  function select(id) {
    if (destroyed || (id && !availablePorts.some(port => port.id === id))) return;
    preferredId = id || '';
    refreshInputs(true);
  }

  const stopWatchingPage = [
    listen(document, 'visibilitychange', () => {
      if (document.hidden) panic();
      else refreshInputs();
    }),
    listen(window, 'blur', panic),
    listen(window, 'pagehide', () => {
      pageHidden = true;
      panic();
    }),
    listen(window, 'pageshow', () => {
      pageHidden = false;
      refreshInputs();
    }),
  ];

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const stop of stopWatchingPage) stop();
    stopWatchingAccess?.();
    stopWatchingAccess = undefined;
    access = undefined;
    detachInput();
    availablePorts = [];
    publish('idle');
  }

  return { connect, bluetooth, select, panic, destroy, getStatus };
}
