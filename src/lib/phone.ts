// US phone numbers, matching api/src/maple_api/phone.py: Maple accepts only US numbers for now.

const NANP = /^[2-9]\d{2}[2-9]\d{6}$/

/** The national digits typed so far (at most 10), without a leading country code 1. */
export function nationalDigits(input: string): string {
  let digits = input.replace(/\D/g, '')
  if (digits.startsWith('1')) digits = digits.slice(1)
  return digits.slice(0, 10)
}

/** Format as the user types: "4155" -> "(415) 5", "4155550134" -> "(415) 555-0134". */
export function formatUSPhone(input: string): string {
  const d = nationalDigits(input)
  if (d.length === 0) return ''
  if (d.length <= 3) return `(${d}`
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

/** E.164 (+14155550134), or null when the input isn't a complete, valid US number. */
export function toE164(input: string): string | null {
  const d = nationalDigits(input)
  return NANP.test(d) ? `+1${d}` : null
}

/** "+14155550134" -> "(415) 555-0134" */
export function displayPhone(e164: string): string {
  return formatUSPhone(e164.replace(/^\+1/, ''))
}
