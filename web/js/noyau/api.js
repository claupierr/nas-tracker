// Échanges avec le serveur : JSON, message d'erreur du serveur repris tel quel.
async function traiter(reponse) {
  if (reponse.ok) return reponse.status === 204 ? null : reponse.json();
  let message = `Erreur ${reponse.status}`;
  try {
    const corps = await reponse.json();
    if (typeof corps.detail === 'string') message = corps.detail;
  } catch { /* corps non JSON : le code HTTP suffit */ }
  throw new Error(message);
}

export async function lire(url) {
  return traiter(await fetch(url, { headers: { Accept: 'application/json' } }));
}

export async function envoyer(methode, url, corps, options = {}) {
  return traiter(await fetch(url, {
    method: methode,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    ...options,
  }));
}
