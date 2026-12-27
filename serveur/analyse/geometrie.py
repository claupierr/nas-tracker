"""Géométries des traces : quatre niveaux de détail, encodés en polyligne (format Google, 1e-5 degré).

Le niveau est choisi par la carte selon le zoom : peu de points en vue large, tous les points en vue
rapprochée. Tolérance de simplification ≈ un pixel au zoom le plus fort du niveau (latitude 45°).
Aucun trait entre deux points distants de plus de `ECART_MAX_M` (perte de signal, transport) : la trace
est coupée en morceaux, encodés séparément et joints par une espace (absente de l'alphabet des polylignes).
"""

import math

TOLERANCES_M = (100.0, 12.0, 3.0)  # niveaux 0, 1, 2 ; le niveau 3 garde tous les points
ECART_MAX_M = 500.0
SEPARATEUR = " "
NIVEAUX = len(TOLERANCES_M) + 1
_RAYON_M = 6_371_000.0


def encoder(points: list[tuple[float, float]]) -> str:
    """Points (latitude, longitude) → polyligne encodée."""
    return encoder_entiers([(round(lat * 1e5), round(lng * 1e5)) for lat, lng in points])


def decoder(polyligne: str) -> list[tuple[float, float]]:
    """Polyligne encodée (un morceau) → points (latitude, longitude)."""
    points, index, lat, lng = [], 0, 0, 0
    while index < len(polyligne):
        ecarts = []
        for _ in range(2):
            decalage = resultat = 0
            while True:
                octet = ord(polyligne[index]) - 63
                index += 1
                resultat |= (octet & 0x1F) << decalage
                decalage += 5
                if octet < 0x20:
                    break
            ecarts.append(~(resultat >> 1) if resultat & 1 else resultat >> 1)
        lat, lng = lat + ecarts[0], lng + ecarts[1]
        points.append((lat / 1e5, lng / 1e5))
    return points


def encoder_entiers(points: list[tuple[int, int]]) -> str:
    """Points en 1e-5 degré entiers (latitude, longitude) → polyligne encodée."""
    morceaux: list[str] = []
    precedent_lat = precedent_lng = 0
    for ilat, ilng in points:
        for ecart in (ilat - precedent_lat, ilng - precedent_lng):
            valeur = ~(ecart << 1) if ecart < 0 else ecart << 1
            while valeur >= 0x20:
                morceaux.append(chr((0x20 | (valeur & 0x1F)) + 63))
                valeur >>= 5
            morceaux.append(chr(valeur + 63))
        precedent_lat, precedent_lng = ilat, ilng
    return "".join(morceaux)


def simplifier(points: list[tuple[float, float]], tolerance_m: float) -> list[tuple[float, float]]:
    """Douglas-Peucker sur une projection locale en mètres ; distance au segment (traces en boucle comprises)."""
    n = len(points)
    if n < 3:
        return list(points)
    lat0 = math.radians(points[n // 2][0])
    kx = _RAYON_M * math.cos(lat0) * math.pi / 180
    ky = _RAYON_M * math.pi / 180
    xs = [p[1] * kx for p in points]
    ys = [p[0] * ky for p in points]
    seuil = tolerance_m * tolerance_m
    garder = bytearray(n)
    garder[0] = garder[-1] = 1
    pile = [(0, n - 1)]
    while pile:
        debut, fin = pile.pop()
        if fin - debut < 2:
            continue
        ax, ay = xs[debut], ys[debut]
        dx, dy = xs[fin] - ax, ys[fin] - ay
        longueur2 = dx * dx + dy * dy
        pire, indice = -1.0, -1
        for i in range(debut + 1, fin):
            px, py = xs[i] - ax, ys[i] - ay
            if longueur2:
                t = (px * dx + py * dy) / longueur2
                t = 0.0 if t < 0 else 1.0 if t > 1 else t
                px -= t * dx
                py -= t * dy
            distance2 = px * px + py * py
            if distance2 > pire:
                pire, indice = distance2, i
        if pire > seuil:
            garder[indice] = 1
            pile.append((debut, indice))
            pile.append((indice, fin))
    return [p for p, g in zip(points, garder) if g]


def distance_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Distance approchée (projection équirectangulaire), suffisante entre deux points proches."""
    kx = math.cos(math.radians((a[0] + b[0]) / 2))
    dx = math.radians(b[1] - a[1]) * kx
    dy = math.radians(b[0] - a[0])
    return _RAYON_M * math.hypot(dx, dy)


def morceaux(points) -> list[list[tuple[float, float]]]:
    """Points bruts → morceaux continus (points invalides retirés, coupure au-delà de ECART_MAX_M)."""
    resultat: list[list[tuple[float, float]]] = []
    courant: list[tuple[float, float]] = []
    for point in points:
        if not point or len(point) != 2 or point[0] is None or point[1] is None:
            continue
        lat, lng = round(float(point[0]), 5), round(float(point[1]), 5)
        if not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == 0 and lng == 0):
            continue
        if courant and courant[-1] == (lat, lng):
            continue
        if courant and distance_m(courant[-1], (lat, lng)) > ECART_MAX_M:
            resultat.append(courant)
            courant = []
        courant.append((lat, lng))
    resultat.append(courant)
    return [m for m in resultat if len(m) >= 2]


def construire(points) -> tuple[tuple[float, float, float, float], list[str]] | None:
    """Points bruts → (emprise ouest, sud, est, nord ; polylignes des niveaux 0 à 3), None sans trace utilisable."""
    parties = morceaux(points)
    if not parties:
        return None
    niveaux: list[list[str]] = [[] for _ in range(NIVEAUX)]
    for partie in parties:
        versions = [partie]
        for tolerance in reversed(TOLERANCES_M):  # du plus fin au plus grossier, chacun à partir du précédent
            versions.insert(0, simplifier(versions[0], tolerance))
        for niveau, version in enumerate(versions):
            niveaux[niveau].append(encoder(version))
    lats = [p[0] for partie in parties for p in partie]
    lngs = [p[1] for partie in parties for p in partie]
    emprise = (min(lngs), min(lats), max(lngs), max(lats))
    return emprise, [SEPARATEUR.join(niveau) for niveau in niveaux]
