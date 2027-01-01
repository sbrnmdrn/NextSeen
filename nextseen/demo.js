// Faux catalogue pour essayer l'appli sans clé. Titres, noms et affiches inventés.
window.DemoTMDB = (() => {
  const pad = n => String(n).padStart(2, '0');
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  // id, titre, année, genres, pays, épisodes par saison, terminée, jours depuis le dernier épisode sorti (négatif = diffusion en cours), synopsis
  const TV = [
    [1, 'Les Heures salées', 2021, [18, 9648], 'FR', [8, 8, 8, 10], 0, 200, "Dans un port breton, une gardienne de phare reçoit chaque nuit un message radio daté de l'année suivante."],
    [2, 'Minuit passé', 2019, [80, 18], 'US', [10, 10, 12, 12, 10], 1, 400, "Une standardiste des urgences reconnaît la voix d'un disparu et remonte sa piste, un appel après l'autre."],
    [3, 'Maison Verne', 2024, [35, 18], 'FR', [6, 8], 0, -6, "Trois sœurs héritent d'un hôtel en faillite et d'une clientèle fidèle qui refuse de partir."],
    [4, 'Orbite basse', 2022, [10765], 'GB', [8, 8, 8], 0, -1, "L'équipage d'une station de recyclage découvre que l'un des débris émet encore."],
    [5, 'Le Clan du héron', 2020, [16, 10759], 'JP', [24, 24, 12], 0, 90, "Une apprentie calligraphe découvre que ses tracés ouvrent des passages entre les villages."],
    [6, 'Séoul, étage 9', 2025, [18, 35], 'KR', [16], 1, 300, "Les voisins d'un même palier ne se parlent que par petits mots glissés dans l'ascenseur."],
    [7, 'Contrechamp', 2023, [9648, 80], 'BE', [6, 6], 0, 500, "Une monteuse de documentaires remarque la même silhouette dans vingt ans d'archives."],
    [8, 'Radio Atlas', 2026, [18, 10751], 'MA', [8], 0, -3, "En 1978, trois adolescents montent une radio pirate dans un village de montagne."],
    [9, "Nuit polaire", 2018, [80, 9648], "NO", [8, 8, 8], 1, 900, "Une policière mute dans une ville où le soleil ne se lève pas avant deux mois."],
    [10, "Les Arpenteurs", 2023, [10759, 10765], "US", [10, 10], 0, 250, "Trois géomètres cartographient un désert qui change de forme chaque nuit."],
    [11, "Lundi, encore", 2020, [35], "GB", [6, 6, 6], 1, 800, "Un employé modèle revit ses lundis, et seulement ses lundis."],
    [12, "Kaze no Michi", 2017, [16, 10759], "JP", [25, 25], 1, 1500, "Un coursier livre des lettres que le vent a refusé de porter."],
    [13, "Signal faible", 2025, [10765, 9648], "FR", [8], 0, 60, "Une radioamatrice capte sa propre voix, avec six heures d'avance."],
    [14, "Dernière sortie", 2022, [18, 80], "ES", [9, 9], 0, 120, "Un motel, une autoroute déviée et sept clients qui ne se sont jamais croisés."]
  ];
  const MV = [
    [101, 'Le Dernier Bain', 2023, [18, 10749], 'FR', 104, 'Un maître-nageur garde ouverte une piscine que la ville a déjà vendue.'],
    [102, 'Ligne rouge', 2021, [53, 80], 'US', 118, 'Une conductrice de métro a quarante minutes pour comprendre qui a pris place dans sa rame.'],
    [103, 'Petit Soleil', 2019, [16, 14], 'JP', 96, "Une fillette élève en secret une étoile tombée dans le potager."],
    [104, 'Les Tours blanches', 2025, [878, 12], 'GB', 141, "La dernière équipe d'entretien d'une ville verticale apprend que les étages du bas existent encore."],
    [105, 'Casa, 5 h du matin', 2024, [18, 35], 'MA', 99, "Un taxi, une mariée en fuite et un gâteau de quatre étages à livrer avant l'aube."],
    [106, 'Grand Nord petit', 2022, [35, 12], 'SE', 92, 'Deux frères rivaux doivent partager un traîneau, et un seul gant de rechange.'],
    [107, 'Après la pluie, Mars', 2027, [878, 18], 'US', 128, 'Il pleut sur Mars pour la première fois. La colonie a trois jours pour décider si elle reste.'],
    [108, "Ultramarine", 2018, [18], "FR", 112, "Une apnéiste prépare sa dernière plongée sans prévenir personne."],
    [109, "Cent pas de nuit", 2020, [53], "KR", 121, "Un livreur comprend que toutes ses adresses forment un visage."],
    [110, "Le Verger", 2016, [14, 10751], "GB", 101, "Au fond du jardin, un arbre donne un fruit différent à chacun."],
    [111, "Point fixe", 2022, [878, 53], "US", 133, "Une pilote doit garder les yeux sur une étoile qui n'existe plus."],
    [112, "Sables mouvants", 2019, [12, 28], "MA", 126, "Une guide et un faussaire cherchent la même oasis pour des raisons opposées."],
    [113, "Vis-à-vis", 2024, [10749, 35], "IT", 95, "Deux voisins tombent amoureux par fenêtres interposées, chacun de la mauvaise personne."],
    [114, "Refuge 9", 2021, [27, 53], "DE", 98, "Ils étaient huit en montant. Le registre en compte neuf."]
  ];
  const EP = ['Le signal', 'Marée basse', 'Ce que dit la carte', 'La chambre 12', 'Faux départ', 'Un nom de trop', 'Les invités', 'Contre-courant', 'La lettre', 'Sans témoin', "L'angle mort", 'Retour à quai'];
  const CAST = ['Inès Calder', 'Malik Oranne', 'Judith Peyrac', 'Tomas Revel', 'Saya Minori', 'Élio Marchetti'];
  const find = id => TV.find(s => s[0] === id) || MV.find(s => s[0] === id);

  // Affiches d'exemple, rendues en 3D : p avec titre, n sans titre, b en large quand elle existe.
  const WIDE = [1, 2, 3, 4, 5, 6, 7, 8, 101, 102, 103, 104, 105, 107];
  const art = p => { const [, id, k] = p.split(':'), f = `${id}-${k === 'p' ? 'p' : k !== 'n' && WIDE.includes(+id) ? 'b' : 'n'}`; return window.POSTERS?.[f] || `posters/${f}.webp`; };

  // Dates : la dernière saison est calée sur aujourd'hui, un épisode par semaine.
  function airing(s) {
    const S = s[5], n = S.length, live = s[7] < 0, out = [];
    S.forEach((c, i) => { for (let j = 0; j < c; j++) out.push([i + 1, j + 1, i < n - 1 ? day(-(n - 1 - i) * 380 - 200 - (c - j) * 7) : live ? day(-s[7] - 21 + j * 7) : day(-s[7] - (c - 1 - j) * 7)]); });
    return out;
  }
  const epObj = (s, [a, b, d]) => ({ season_number: a, episode_number: b, still_path: `demo:${s[0]}:s:${a * 30 + b}`, name: EP[(a * 5 + b * 3 + s[0]) % 12], air_date: d, runtime: s[3].includes(16) ? 24 : 52, overview: `Résumé d'exemple : l'enquête avance d'un pas, puis recule de deux. Quelqu'un ment depuis le premier épisode, et la saison ${a} commence à le montrer.` });
  const lite = s => s[0] < 100
    ? { id: s[0], media_type: 'tv', name: s[1], original_name: s[1], poster_path: `demo:${s[0]}:p`, first_air_date: s[2] + '-03-04', genre_ids: s[3], vote_average: 6 + s[0] * 37 % 30 / 10, original_language: s[4] === 'JP' ? 'ja' : 'fr', overview: s[8], c: s[4] }
    : { id: s[0], media_type: 'movie', title: s[1], original_title: s[1], poster_path: `demo:${s[0]}:p`, release_date: s[0] === 107 ? day(12) : s[2] + '-05-10', vote_average: 6 + s[0] * 37 % 30 / 10, genre_ids: s[3], original_language: 'fr', overview: s[6], c: s[4] };
  const people = CAST.map((n, i) => ({ id: 900 + i, name: n, media_type: 'person', profile_path: null }));
  const page = (l, p) => ({ page: 1, total_pages: 1, results: +p.page > 1 ? [] : l });
  const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  async function get(path, q) {
    const all = [...TV.slice(0, 4), ...MV.slice(0, 3), ...TV.slice(4), ...MV.slice(3)].map(lite); let m;
    if (/^\/search\/(tv|movie)$/.test(path)) return page(all.filter(r => r.media_type === path.slice(8) && strip(r.name || r.title).includes(strip(q.query))), q);
    if (path.startsWith('/find/')) return { tv_results: path.endsWith('/777') ? all.filter(r => r.id === 2) : [], movie_results: [], tv_episode_results: [] };
    if (path === '/search/multi') { const k = strip(q.query); return page([...all.filter(r => strip(r.name || r.title).includes(k)), ...people.filter(p => strip(p.name).includes(k))], q); }
    if ((m = path.match(/^\/trending\/(\w+)/))) return page(all.filter(r => m[1] === 'all' || r.media_type === m[1]), q);
    if ((m = path.match(/^\/discover\/(\w+)/))) return page(all.filter(r => r.media_type === m[1] && (!q.with_genres || q.with_genres.split(',').every(g => r.genre_ids.includes(+g))) && (!q['primary_release_date.gte'] || r.release_date >= q['primary_release_date.gte']) && (!q.with_origin_country || r.c === q.with_origin_country) && (!(q.first_air_date_year || q.primary_release_year) || (r.first_air_date || r.release_date).startsWith(q.first_air_date_year || q.primary_release_year))), q);
    if ((m = path.match(/^\/tv\/(\d+)\/season\/(\d+)/))) { const s = find(+m[1]); return { episodes: airing(s).filter(a => a[0] === +m[2]).map(a => epObj(s, a)) }; }
    if ((m = path.match(/^\/person\/(\d+)/))) { const i = m[1] - 900; return { id: +m[1], name: CAST[i], combined_credits: { cast: all.filter((_, n) => n % 3 === i % 3) } }; }
    if ((m = path.match(/^\/(tv|movie)\/(\d+)$/))) {
      const s = find(+m[2]), t = day(0), cast = CAST.map((n, i) => ({ id: 900 + i, name: n, character: ['Anna', 'Idriss', 'La mère', 'Vidal', 'Yuki', 'Le juge'][i] }));
      const d = { ...lite(s), backdrop_path: `demo:${s[0]}:b`, images: { posters: [{ file_path: `demo:${s[0]}:n` }] }, genres: s[3].map(id => ({ id })), origin_country: [s[4]], recommendations: { results: all.filter(r => r.id !== s[0] && r.genre_ids.some(g => s[3].includes(g))) }, 'watch/providers': { results: { FR: { flatrate: [{ provider_id: 1, provider_name: 'Plateforme exemple' }] } } }, videos: { results: [] }, credits: { cast, crew: [{ job: 'Director', name: 'Nora Vasseur' }] }, aggregate_credits: { cast } };
      if (m[1] === 'movie') return { ...d, runtime: s[5] };
      const a = airing(s), past = a.filter(x => x[2] <= t), next = a.find(x => x[2] > t);
      return { ...d, status: s[6] ? 'Ended' : 'Returning Series', created_by: [{ name: 'Nora Vasseur' }], seasons: s[5].map((c, i) => ({ season_number: i + 1, episode_count: c })), last_episode_to_air: epObj(s, past[past.length - 1]), next_episode_to_air: next ? epObj(s, next) : null, episode_run_time: [] };
    }
    throw new Error('Pas dans la démo.');
  }

  async function seed(metaOf) {
    const T = Math.floor(Date.now() / 1000), D = 86400, lib = { v: 1, items: {}, skips: {}, daily: null, lists: { l1: { name: 'Doudous', u: 1 }, l2: { name: 'À revoir', u: 1 } } };
    // id, statut, dernier épisode vu, jours depuis, favori, note, avis, listes
    const S = [[1, 'watch', [3, 5], 214, 1, 5, "La saison 3 traîne un peu, mais l'ambiance reste folle.", ['l1']], [2, 'watch', [5, 10], 40, 1, 5, '', ['l1', 'l2']], [3, 'watch', [2, 1], 2, 0, 4, '', []], [4, 'watch', [3, 1], 5, 0, 0, '', []], [5, 'watch', [2, 9], 1, 1, 4, '', ['l2']], [6, 'watch', [1, 16], 120, 0, 3, '', []], [7, 'pause', [1, 4], 160, 0, 0, '', []], [8, 'plan', null, 0, 0, 0, '', []]];
    for (const [id, st, last, ago, fav, rate, note, lists] of S) {
      const x = { t: 'tv', id, st, fav: !!fav, rate: rate * 2, mood: rate > 3 ? ["😍 J'adore", '😱 Stressée'] : [], char: rate > 4 ? 'Anna' : '', note, lists, added: T - 700 * D, seen: 0, u: 1, cut: 0, eps: {}, meta: metaOf('tv', await get('/tv/' + id, {})) };
      if (last) { const l = airing(find(id)).filter(a => a[0] < last[0] || (a[0] === last[0] && a[1] <= last[1])); l.forEach(([a, b], i) => { const w = T - (ago + (l.length - 1 - i) * 2) * D; x.eps[a + '.' + b] = [w, w]; }); }
      lib.items['tv:' + id] = x;
    }
    for (const [id, ago, rate, fav] of [[101, 20, 4, 0], [102, 90, 3, 0], [103, 260, 5, 1], [105, 9, 4, 0], [104, 0, 0, 0], [107, 0, 0, 0]])
      lib.items['movie:' + id] = { t: 'movie', id, st: 'plan', fav: !!fav, rate: rate * 2, note: '', lists: [], added: T - (ago || 3) * D, seen: ago ? T - ago * D : 0, u: 1, cut: 0, eps: {}, meta: metaOf('movie', await get('/movie/' + id, {})) };
    return lib;
  }
  return { get, art, seed };
})();
