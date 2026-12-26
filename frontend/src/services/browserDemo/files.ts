/** Browser file/print helpers used only by the browser demo adapter. */

export const BROWSER_PRINT_EXPORT_PATH = 'Browser print dialog — choose "Save as PDF"'

export function sanitizeDownloadName(name: string, fallback: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, '-')
  return cleaned || fallback
}

export function downloadFile(fileName: string, content: string, mimeType: string): string {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  return fileName
}

export function downloadJsonFile(fileName: string, payload: unknown): string {
  return downloadFile(fileName, JSON.stringify(payload, null, 2), 'application/json')
}

export function pickJsonFile(): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.style.display = 'none'
    let settled = false

    const cleanup = () => {
      window.removeEventListener('focus', handleFocus)
      input.remove()
    }
    const finish = (result: { name: string; text: string } | null) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }
    const readFile = async (file: File) => {
      try {
        const text = await file.text()
        if (!settled) {
          settled = true
          cleanup()
          resolve({ name: file.name, text })
        }
      } catch {
        if (!settled) {
          settled = true
          cleanup()
          reject(new Error('Unable to read the selected backup file.'))
        }
      }
    }
    const handleFocus = () => {
      window.setTimeout(() => {
        if (!settled && !input.files?.length) finish(null)
      }, 500)
    }

    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (file) void readFile(file)
      else finish(null)
    })
    input.addEventListener('cancel', () => finish(null))
    window.addEventListener('focus', handleFocus)
    document.body.appendChild(input)
    input.click()
  })
}

/**
 * Opens a print-route document in a new browser tab. The print route calls
 * window.print() once rendered so the user can print or choose "Save as PDF".
 */
export function openBrowserPrintWindow(params: Record<string, string>): boolean {
  const url = new URL(window.location.href)
  url.search = ''
  url.hash = ''
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const opened = window.open(url.toString(), '_blank')
  if (!opened) {
    throw new Error('Your browser blocked the print window. Allow pop-ups for this site and try again.')
  }
  try {
    opened.focus()
  } catch {
    // Focus may be denied by the browser; the window still opens.
  }
  return true
}
