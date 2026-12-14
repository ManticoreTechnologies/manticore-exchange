import { useEffect, useRef } from 'preact/hooks'
export function Globe() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current!,
      c = el.getContext('2d')
    if (!c) return
    const scale = Math.min(2, devicePixelRatio || 1)
    el.width = 780 * scale
    el.height = 320 * scale
    c.scale(scale, scale)
    c.translate(412, 160)
    const tau = 2 * Math.PI
    let seed = 4357
    const rng = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (let i = 0; i < 460; i++) {
      const x = rng() * 780 - 412,
        y = rng() * 320 - 174
      c.fillStyle = ['#f4b23f', '#d47839', '#f6c55c', '#bbbfdc', '#ffdab2'][i % 5]
      c.globalAlpha = rng() * 0.6 + 0.15
      const d = i % 17 === 0 ? 2.4 : rng() * 1.4
      c.fillRect(x, y, d, d)
    }
    c.globalAlpha = 1
    const R = 130
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 222)
    ;['#151115', '#271508', '#763809', '#4a25119c', '#34160300'].forEach((col, i) =>
      g.addColorStop([0, 0.52, 0.585, 0.59, 1][i], col),
    )
    c.fillStyle = g
    c.fillRect(-222, -222, 444, 444)
    const tilt = -0.33,
      rot = 0.31
    function proj(i: number, j: number) {
      const a = (tau * (i + (j % 2) * 0.5)) / 64 + 0.15,
        b = Math.PI * (j / 34 - 0.5)
      const x = R * Math.cos(a) * Math.cos(b),
        y = R * Math.sin(b),
        z = R * Math.sin(a) * Math.cos(b)
      const yy = y * Math.cos(tilt) + z * Math.sin(tilt)
      return {
        x: x * Math.cos(rot) - yy * Math.sin(rot),
        y: yy * Math.cos(rot) + x * Math.sin(rot),
        z: z * Math.cos(tilt) - y * Math.sin(tilt),
      }
    }
    for (const front of [false, true]) {
      for (let j = 0; j < 34; j++)
        for (let i = 0; i < 64; i++) {
          const a = proj(i, j),
            b = proj(i + 1, j),
            d = proj(i, j + 1),
            e = proj(i + (j % 2 ? 1 : -1), j + 1)
          if (a.z > 0 !== front) continue
          c.lineWidth = 0.63
          c.strokeStyle = front ? '#ff8618' : '#e75b1b'
          c.globalAlpha = front ? 0.36 + rng() * 0.29 + 0.26 * (1 - a.z / R) : 0.115
          c.beginPath()
          c.moveTo(b.x, b.y)
          c.lineTo(a.x, a.y)
          c.lineTo(d.x, d.y)
          c.moveTo(a.x, a.y)
          c.lineTo(e.x, e.y)
          c.stroke()
          if (front && rng() > 0.7) {
            c.globalAlpha = rng() * 0.55 + 0.3
            c.fillStyle = '#ffbb45'
            c.fillRect(a.x - 0.7, a.y - 0.7, 1.5, 1.5)
          }
        }
    }
    c.globalAlpha = 1
    for (const [rx, ry, angle, point] of [
      [304, 56, -0.29, 2.9],
      [251, 87, 0.44, 0.23],
      [206, 95, -0.78, 4.85],
    ]) {
      c.save()
      c.rotate(angle)
      c.strokeStyle = '#ed922c'
      c.globalAlpha = 0.68
      c.lineWidth = 0.8
      c.beginPath()
      c.ellipse(0, 0, rx, ry, 0, 0, Math.PI)
      c.stroke()
      c.setLineDash([2.5, 5])
      c.globalAlpha = 0.5
      c.beginPath()
      c.ellipse(0, 0, rx, ry, 0, Math.PI, tau)
      c.stroke()
      c.globalAlpha = 1
      for (const k of [point, point + Math.PI + 0.15]) {
        c.save()
        c.translate(rx * Math.cos(k), ry * Math.sin(k))
        c.shadowColor = '#ff9011'
        c.shadowBlur = 14
        c.fillStyle = '#ffac36'
        c.beginPath()
        c.arc(0, 0, k === point ? 4.2 : 2.6, 0, tau)
        c.fill()
        c.fillStyle = '#ffdf9a'
        c.beginPath()
        c.arc(-0.5, -0.55, 1.65, 0, tau)
        c.fill()
        c.restore()
      }
      c.restore()
    }
  }, [])
  return <canvas class="globe" ref={canvas} aria-hidden="true" />
}
