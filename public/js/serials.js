/* Serial numbers a maker leaves unset ("To be filled by O.E.M.", "Default string", "System Serial Number"): many machines
   share them, so they never say two records are one device. Shared by the page (the address note) and the server
   (matching what Lansweeper sends), which treats such a serial as none. */
const PLACEHOLDER = /^(to be filled( by o\.?e\.?m\.?)?|default string|system serial( number)?|chassis serial( number)?|base board serial( number)?|not specified|not applicable|not available|none|null|unknown|n\/?a|o\.?e\.?m\.?|0+|f+|x+|1234567(89)?|123456789(0)?|serial|serial number|invalid|empty|-+)$/i;
export const isPlaceholderSerial = v => {
  const t = String(v ?? '').trim().replace(/[\s.:;,_-]+$/, '');
  return !t || PLACEHOLDER.test(t);
};
/* The name Intune gives a device it does not know the name of yet: the user, the platform, the day and time it was
   enrolled ("leuthardts_Windows_11/26/2026_11:22 AM"). It names no device: Intune puts the computer's own name in its place
   once the device reports. */
export const isIntuneTempName = v => /^.+_[A-Za-z]+_\d{1,4}[./-]\d{1,2}[./-]\d{1,4}_\d{1,2}[:.]\d{2}(:\d{2})?\s?([AP]M)?$/i.test(String(v || '').trim());
