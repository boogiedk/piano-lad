const INPUT_GRACE = 40

export class Rhythm {
  constructor(events, start, quarter, level, meter, firstBar, checkRelease) {
    this.start = start
    this.quarter = quarter
    this.slots = []
    this.held = new Map()
    let beats = 0
    let at = start
    for (const event of events) {
      const duration = event.beats * quarter
      const previous = this.slots.at(-1)
      const shortest = Math.min(duration, previous?.duration ?? duration)
      const margin = Math.min(shortest * .42, quarter * [.28,.22,.16][level], 275)
      const releaseMargin = Math.max(95, Math.min(420, duration * [.28,.25,.22][level]))
      const open = previous ? at - Math.min(previous.duration / 2, duration / 2) : at - margin
      if (previous) previous.close = open
      this.slots.push({ event, at, duration, open, margin, releaseMargin, strikes: [],
        bar: event.bar ?? firstBar + Math.floor(beats / meter) })
      at += duration
      beats += event.beats
    }
    this.end = at
    this.slots.at(-1).close = at
    this.checkRelease = checkRelease
    this.cursor = 0
    this.reviewed = 0
  }

  shift(ms, stoppedAt) {
    if (ms <= 0) return
    this.start += ms
    this.end += ms
    for (const slot of this.slots) {
      slot.at += ms
      slot.open += ms
      slot.close += ms
      for (const strike of slot.strikes) {
        strike.at += ms
        if (strike.up != null) strike.up += ms
      }
    }
    // The controller releases keys when it pauses. Use that interruption as
    // the release time without charging the player for time spent paused.
    for (const [note, strike] of this.held) {
      if (strike.up == null) strike.up = Math.max(strike.at, stoppedAt + ms)
      this.held.delete(note)
    }
  }

  press(note, time) {
    const index = this.slots.findIndex(slot => time >= slot.open && time < slot.close)
    if (index < this.reviewed || index < 0) return null
    const slot = this.slots[index]
    const strike = { note, at: time, up: null }
    slot.strikes.push(strike)
    if (this.checkRelease && !this.held.has(note)) this.held.set(note, strike)
    return { slot, first: slot.strikes.filter(x => x.note === note).length === 1 }
  }

  release(note, time) {
    const strike = this.held.get(note)
    if (!strike || time < strike.at) return false
    strike.up = time
    this.held.delete(note)
    return true
  }

  move(time) {
    while (this.cursor < this.slots.length - 1 && time >= this.slots[this.cursor + 1].at - .001) this.cursor++
    return this.cursor
  }

  drain(time) {
    const results = []
    while (this.reviewed < this.slots.length) {
      const index = this.reviewed
      const slot = this.slots[index]
      const tail = index === this.slots.length - 1 ? 0 : INPUT_GRACE
      if (time < slot.close + tail - .001) break
      const strike = this.checkRelease && slot.strikes.find(hit => slot.event.notes.includes(hit.note))
      if (strike && strike.up == null && time < strike.at + slot.duration + slot.releaseMargin + INPUT_GRACE) break
      results.push({ ...this.evaluate(slot, strike), pos: index, bar: slot.bar })
      this.reviewed++
    }
    return results
  }

  evaluate(slot, strike) {
    const {event, strikes, at, margin, duration, releaseMargin} = slot
    if (!event.notes.length) {
      const quiet = !strikes.length
      return { pitch: null, timing: quiet, release: null, reasons: quiet ? [] : ['rest'] }
    }
    if (!strikes.length) return { pitch: false, timing: false, release: null, reasons: ['missed'] }
    const played = new Set(strikes.map(hit => hit.note))
    const right = played.size === event.notes.length && event.notes.every(note => played.has(note))
    const duplicate = strikes.length > played.size
    const timelyNotes = new Set(strikes.filter(hit => Math.abs(hit.at - at) <= margin + .001).map(hit => hit.note))
    const onTime = timelyNotes.size >= event.notes.length
    const reasons = []
    if (!right) reasons.push('pitch')
    if (duplicate) reasons.push('extra')
    if (!onTime) {
      const late = strikes.some(hit => hit.at > at + margin)
      const early = strikes.some(hit => hit.at < at - margin)
      if (early) reasons.push('early')
      if (late) reasons.push('late')
      if (!late && !early && right) reasons.push('missed')
    }
    let release = null
    if (strike) {
      const offset = (strike.up ?? Infinity) - strike.at - duration
      release = Math.abs(offset) <= releaseMargin + .001
      if (!release) reasons.push(offset < 0 ? 'short' : 'long')
    }
    return { pitch: right && !duplicate, timing: onTime, release, reasons }
  }
}
