/**
 * 设计 token 的 JS 侧读取桥接。
 *
 * CSS 里的 token 定义在 style.css 的 :root；hanzi-writer 这类库需要传入字符串颜色，
 * 拿不到 CSS 变量，所以从这里读同一份 token，避免 CSS 和 JS 各写一份硬编码漂移。
 * fallback 用原值，保证没有 document 的环境（如单元测试）也能工作。
 */
function token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/** hanzi-writer 的四个颜色，与 style.css 的 --ink / --outline / --trace-* 同源 */
export function strokeColors(): {
  strokeColor: string
  outlineColor: string
  highlightColor: string
  drawingColor: string
} {
  return {
    strokeColor: token('--ink', '#1f2328'),
    outlineColor: token('--outline', '#d8d1c3'),
    highlightColor: token('--trace-highlight', '#f0b429'),
    drawingColor: token('--trace-draw', '#2f6feb'),
  }
}
