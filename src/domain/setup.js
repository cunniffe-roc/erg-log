// The private setup link: his logbook carried in the part of the address after "#". Browsers never send
// that part to the server, so the public site holds no results and never sees them.
//
// Opened in Safari it only offers "Add to Home Screen"; the icon keeps the whole address, and the
// installed app loads the results from it the first time it opens, when it has nothing of its own.

const PREFIX = '#setup=';
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The logbook text inside a setup link's hash, or null when there isn't a readable one. */
export function readSetup(hash) {
  if (typeof hash !== 'string' || !hash.startsWith(PREFIX)) return null;
  const code = hash.slice(PREFIX.length).replace(/=+$/, '');
  let out = '';
  let bits = 0;
  let acc = 0;
  for (const ch of code) {
    const v = ABC.indexOf(ch);
    if (v < 0) return null;
    acc = ((acc << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((acc >> bits) & 0xff);
    }
  }
  return out || null; // tools/make-logbook.sh writes plain ASCII (other letters as \u escapes)
}

/** Has this phone anything of its own? A setup link never touches a log that has been started. */
export function isUntouched(p) {
  return !p.workouts.length && !p.opening && !(p.deletedIds || []).length;
}
