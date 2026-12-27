const MAX_VOICES = 36
const LOOKAHEAD = 0.1
const CLOCK_INTERVAL = 20
const FAST_RELEASE = 0.015
const KEY_RELEASE = 0.22
const MIN_LEVEL = 0.0001

const isNote = note => Number.isInteger(note) && note >= 0 && note <= 127
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const frequency = note => 440 * 2 ** ((note - 69) / 12)

function wave(context, harmonics) {
  return context.createPeriodicWave(new Float32Array(harmonics.length), Float32Array.from(harmonics))
}

function limiterCurve() {
  return Float32Array.from({ length: 1025 }, (_, index) => {
    const sample = index / 512 - 1
    const level = Math.abs(sample)
    if (level <= 0.68) return sample
    return Math.sign(sample) * (0.68 + 0.24 * Math.tanh((level - 0.68) / 0.24))
  })
}

export function createAudio() {
  let context
  let master
  let bodyWave
  let brightWave
  let rebuildInterrupted
  let volumeLevel = 0.7
  let sustain = false
  let playback
  const voices = new Set()
  const held = new Map()
  const sustained = new Set()

  const available = () => context?.state === 'running'

  function openContext() {
    const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext
    if (!AudioContext) return false
    let next
    try {
      next = new AudioContext()
      const input = next.createGain()
      const compressor = next.createDynamicsCompressor()
      const limiter = next.createWaveShaper()
      input.gain.value = volumeLevel
      compressor.threshold.value = -14
      compressor.knee.value = 10
      compressor.ratio.value = 12
      compressor.attack.value = 0.003
      compressor.release.value = 0.16
      limiter.curve = limiterCurve()
      input.connect(compressor)
      compressor.connect(limiter)
      limiter.connect(next.destination)
      bodyWave = wave(next, [0, 1, 0.43, 0.24, 0.12, 0.07, 0.04, 0.02])
      brightWave = wave(next, [0, 1, 0.4, 0.15, 0.06])
      next.addEventListener('statechange', () => {
        if (context === next && !available()) stop()
      })
      context = next
      master = input
      rebuildInterrupted = undefined
      return true
    } catch {
      if (next && next.state !== 'closed') next.close().catch(() => {})
      return false
    }
  }

  async function unlock() {
    if (available()) return true
    if (!context || context.state === 'closed' ||
        (context.state === 'interrupted' && context === rebuildInterrupted)) {
      if (context) {
        stop()
        if (context.state !== 'closed') context.close().catch(() => {})
        context = undefined
      }
      if (!openContext()) return false
    }

    const target = context
    if (available()) return true
    let timeout
    try {
      // Call resume in the input handler's activation, before yielding to a promise.
      const resumed = target.resume()
      await Promise.race([resumed, new Promise(resolve => {
        timeout = setTimeout(resolve, 900)
      })])
    } catch {
      // A new gesture may be able to resume the context.
    } finally {
      clearTimeout(timeout)
    }

    if (target === context && target.state === 'interrupted') rebuildInterrupted = target
    return available()
  }

  function volume(value) {
    if (!Number.isFinite(value)) return
    volumeLevel = clamp(value, 0, 1)
    if (!context || context.state === 'closed') return
    const now = context.currentTime
    master.gain.cancelScheduledValues(now)
    master.gain.setTargetAtTime(volumeLevel, now, 0.015)
  }

  function detach(voice) {
    if (!voices.delete(voice)) return
    if (held.get(voice.note) === voice) held.delete(voice.note)
    sustained.delete(voice)
    voice.gate.disconnect()
    for (const { source, output } of voice.sources) {
      source.disconnect()
      output.disconnect()
    }
  }

  function cut(voice, now) {
    for (const { source } of voice.sources) source.stop(now)
    detach(voice)
  }

  function release(voice, at, duration) {
    if (at >= voice.end || at + duration >= voice.releaseEnd) return

    const level = at <= voice.releaseAt ? 1 :
      (voice.releaseEnd - at) / (voice.releaseEnd - voice.releaseAt)
    const end = at + duration
    const gain = voice.gate.gain
    gain.cancelScheduledValues(at)
    gain.setValueAtTime(level, at)
    gain.linearRampToValueAtTime(0, end)
    voice.releaseAt = at
    voice.releaseEnd = end
    for (const item of voice.sources) item.source.stop(Math.min(end, item.end))
  }

  function silence(voice, now) {
    if (!available() || now <= voice.start) {
      if (context.state === 'closed') detach(voice)
      else cut(voice, now)
    } else {
      release(voice, now, FAST_RELEASE)
    }
  }

  function makeVoice(start, end, note, session) {
    if (voices.size >= MAX_VOICES) {
      const oldest = [...voices].find(voice => voice.releaseAt <= context.currentTime)
        ?? voices.values().next().value
      cut(oldest, context.currentTime)
    }

    const gate = context.createGain()
    gate.connect(master)
    const voice = { start, end, note, session, gate, sources: [], releaseAt: Infinity, releaseEnd: Infinity }
    voices.add(voice)
    return voice
  }

  function oscillator(voice, hz, envelope, periodicWave) {
    const source = context.createOscillator()
    const gain = context.createGain()
    if (periodicWave) source.setPeriodicWave(periodicWave)
    source.frequency.value = hz
    const [[at, initial], [attack, peak], ...decay] = envelope
    gain.gain.setValueAtTime(initial, at)
    gain.gain.linearRampToValueAtTime(peak, attack)
    for (const [time, level] of decay) gain.gain.exponentialRampToValueAtTime(level, time)
    source.connect(gain)
    gain.connect(voice.gate)
    if (voice.sources.length === 0) source.onended = () => detach(voice)
    const end = envelope.at(-1)[0]
    voice.sources.push({ source, output: gain, end })
    source.start(voice.start)
    source.stop(end)
    return source
  }

  function piano(note, velocity, start, session) {
    const hz = frequency(note)
    const strength = (velocity / 127) ** 1.35
    const register = clamp((note - 24) / 84, 0, 1)
    const peak = (0.016 + 0.25 * strength) * (1 - 0.31 * register)
    const attack = 0.005 + 0.006 * (1 - strength)
    const bodyDecay = 7.6 - 5.6 * register
    const voice = makeVoice(start, start + bodyDecay, note, session)
    oscillator(voice, hz, [
      [start, 0], [start + attack, peak], [start + 0.25, peak * 0.44],
      [start + bodyDecay * 0.6, peak * 0.035],
      [start + bodyDecay, MIN_LEVEL]
    ], bodyWave)

    const overtone = hz * 2.003
    if (overtone < context.sampleRate / 2) {
      const color = peak * (0.13 + 0.31 * strength)
      oscillator(voice, overtone, [
        [start, 0], [start + attack * 0.65, color], [start + 0.075, color * 0.24],
        [start + 0.55, MIN_LEVEL]
      ], brightWave)
    }
    return voice
  }

  function down(note, velocity = 80) {
    if (!available() || !isNote(note) || !Number.isFinite(velocity)) return
    if (velocity <= 0) {
      up(note)
      return
    }
    const start = context.currentTime
    const previous = held.get(note)
    if (previous) release(previous, start, FAST_RELEASE)
    held.set(note, piano(note, clamp(velocity, 1, 127), start))
  }

  function up(note) {
    const voice = held.get(note)
    if (!voice) return
    held.delete(note)
    if (sustain) sustained.add(voice)
    else release(voice, context.currentTime, KEY_RELEASE)
  }

  function pedal(on) {
    sustain = Boolean(on) && available()
    if (sustain || !context) return
    for (const voice of sustained) release(voice, context.currentTime, KEY_RELEASE)
    sustained.clear()
  }

  function cancelPlayback() {
    if (!playback) return
    const session = playback
    playback = undefined
    clearTimeout(session.timer)
    for (const voice of voices) {
      if (voice.session === session) silence(voice, context.currentTime)
    }
  }

  function stop() {
    if (playback) clearTimeout(playback.timer)
    playback = undefined
    held.clear()
    sustained.clear()
    sustain = false
    if (!context) return
    const now = context.currentTime
    for (const voice of voices) silence(voice, now)
  }

  function click(accent = false, delaySeconds = 0) {
    if (!available() || !Number.isFinite(delaySeconds)) return false
    const start = context.currentTime + Math.max(0, delaySeconds)
    const end = start + 0.045
    if (end <= start) return false
    const voice = makeVoice(start, end)
    const pitch = accent ? 1650 : 1120
    const source = oscillator(voice, pitch, [
      [start, 0], [start + 0.002, accent ? 0.22 : 0.14], [end, MIN_LEVEL]
    ])
    source.frequency.setValueAtTime(pitch, start)
    source.frequency.exponentialRampToValueAtTime(accent ? 1080 : 820, end)
    return true
  }

  function tick(session) {
    if (playback !== session) return
    if (!available()) {
      stop()
      return
    }
    const now = context.currentTime
    const { steps } = session
    while (session.scheduled < steps.length && steps[session.scheduled].start <= now + LOOKAHEAD) {
      const step = steps[session.scheduled++]
      const start = Math.max(step.start, now)
      for (const note of step.notes) {
        const end = note === step.bass ? step.bassEnd : step.gateEnd
        if (end <= now) continue
        const voice = piano(note, note === step.softNote ? step.bassVolume : step.velocity, start, session)
        release(voice, end, KEY_RELEASE)
      }
    }

    session.timer = setTimeout(() => tick(session), CLOCK_INTERVAL)
    while (session.visual < steps.length && steps[session.visual].start <= now) {
      const index = session.visual++
      session.onStep?.(index)
      if (playback !== session) return
    }

    if (now >= session.end) {
      playback = undefined
      clearTimeout(session.timer)
      session.onEnd?.()
    }
  }

  function play(events, bpm, { onStep, onEnd } = {}) {
    if (!available() || !Array.isArray(events) || !events.length ||
        !Number.isFinite(bpm) || bpm <= 0) return false
    const secondsPerBeat = 60 / bpm
    let end = context.currentTime + 0.035
    const steps = []
    for (const event of events) {
      if (!event || !Array.isArray(event.notes) || ![0.5, 1, 1.5, 2, 3, 4].includes(event.beats)) return false
      const start = end
      end += event.beats * secondsPerBeat
      if (!Number.isFinite(end) || end <= start) return false
      const notes = [...new Set(event.notes.filter(isNote))]
      const lowest = Math.min(...notes)
      const bass = lowest < 60 && event.bassHold === 4 ? lowest : undefined
      const bassEnd = bass === undefined ? end : Math.max(end, start + 4 * secondsPerBeat)
      if (!Number.isFinite(bassEnd)) return false
      steps.push({ start, end, notes, bass, bassEnd, softNote:event.softBass?lowest:bass,gateEnd:start+(end-start)*(event.gate??1), velocity:event.velocity??80, bassVolume:event.bassVolume??80 })
    }

    cancelPlayback()
    const lastSound = steps.reduce((latest, step) => Math.max(latest, step.bassEnd), end)
    playback = { steps, end: lastSound, onStep, onEnd, scheduled: 0, visual: 0 }
    tick(playback)
    return true
  }

  return { unlock, available, volume, down, up, pedal, stop, click, play }
}
