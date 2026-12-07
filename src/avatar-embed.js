// Version « tout-en-un » de l'avatar de démo : le modèle est intégré au JavaScript
// (utile pour les hébergeurs qui ne servent pas les fichiers .glb).
import dataUrl from './assets/avatar-defaut.glb?inline';

const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
const bin = atob(b64);
const bytes = new Uint8Array(bin.length);
for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
export default bytes.buffer;
