// Measurements for the phase 0 gate: is this fast enough on a real device?

const percentile = (values: number[], p: number) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!
}

class Perf {
  readyMs = 0
  platform = ''
  private images: number[] = []
  private ink: number[] = []
  private commits: number[] = []
  private frames: number[] = []
  private blank = 0
  private scrolled = false

  pageShown(ms: number) { this.images.push(ms) }
  /** From the finger moving to the frame that shows it being handed over. */
  inkDrawn(ms: number) { if (ms >= 0 && ms < 1000) this.ink.push(ms) }
  strokeSaved(ms: number) { this.commits.push(ms) }

  /** Scroll through the document and record how smooth it was. */
  async scroll(el: HTMLElement, seconds = 6): Promise<void> {
    this.frames = []
    this.images = []
    this.blank = 0
    const speed = el.clientHeight * 2.5 // screens per second, a brisk flick
    const start = performance.now()
    let last = start
    el.scrollTop = 0
    await new Promise<void>(resolve => {
      const step = (now: number) => {
        this.frames.push(now - last)
        last = now
        const t = (now - start) / 1000
        el.scrollTop = t * speed
        const view = el.getBoundingClientRect()
        const middle = document.elementFromPoint(view.left + view.width / 2, view.top + view.height / 2)
        if (middle?.closest('[data-loaded="false"]')) this.blank++
        if (t < seconds) requestAnimationFrame(step)
        else resolve()
      }
      requestAnimationFrame(step)
    })
    this.frames.shift()
    this.scrolled = true
  }

  report(): string {
    const f = (n: number) => n.toFixed(1)
    const lines = [
      `מערכת: ${this.platform} · ${screen.width}×${screen.height} @${window.devicePixelRatio}`,
      `עלייה: ${this.readyMs}ms`,
    ]
    if (this.scrolled) {
      const typical = percentile(this.frames, 0.5)
      const janky = this.frames.filter(d => d > typical * 1.8).length
      lines.push(
        `גלילה: ${f(1000 / (typical || 1))} פריימים בשנייה, אחוזון 95: ${f(percentile(this.frames, 0.95))}ms`,
        `קפיצות: ${janky} מתוך ${this.frames.length}`,
        `דף ריק במרכז המסך: ${f((100 * this.blank) / (this.frames.length || 1))}% מהזמן`,
      )
    }
    if (this.images.length)
      lines.push(`הצגת דף: חציון ${f(percentile(this.images, 0.5))}ms, אחוזון 95: ${f(percentile(this.images, 0.95))}ms`)
    lines.push(this.ink.length
      ? `ציור: חציון ${f(percentile(this.ink, 0.5))}ms, אחוזון 95: ${f(percentile(this.ink, 0.95))}ms (${this.ink.length} דגימות)`
      : 'ציור: עוד לא נמדד. יש לצייר כמה קווים')
    if (this.commits.length) lines.push(`שמירת קו בדף: חציון ${f(percentile(this.commits, 0.5))}ms`)
    return lines.join('\n')
  }
}

export const perf = new Perf()
