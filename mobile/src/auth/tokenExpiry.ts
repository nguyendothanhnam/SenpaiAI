// Read only the untrusted expiry hint for scheduling, never for authorization.
// Hermes does not need browser globals or an additional decoding dependency.
export function expiresSoon(token: string, now = Date.now()) {
  try {
    const payload = token.split('.')[1]
    if (!payload || payload.length > 16384) return false
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    let bits = 0, buffer = 0, json = ''
    for (const char of payload.replace(/=+$/, '')) {
      const value = alphabet.indexOf(char)
      if (value < 0) return false
      buffer = (buffer << 6) | value
      bits += 6
      if (bits >= 8) {
        bits -= 8
        json += String.fromCharCode((buffer >> bits) & 255)
        buffer &= (1 << bits) - 1
      }
    }
    const exp = JSON.parse(json).exp
    return typeof exp === 'number' && Number.isFinite(exp) && exp * 1000 - now < 60000
  } catch { return false }
}
