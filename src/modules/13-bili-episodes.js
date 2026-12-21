function biliVideoUrl(id, page) {
  return `https://www.bilibili.com/video/${id}${page > 1 ? `?p=${page}` : ""}`;
}

/** 旧 av 链接的 id 形如 av170001：B站接口要用 aid=，不能塞进 bvid= */
function biliIdQuery(id) {
  const s = String(id || "");
  return /^av\d+$/i.test(s) ? `aid=${s.slice(2)}` : `bvid=${s}`;
}

function biliEpisodes(data, id) {
  const parts = (data.pages || []).map((part) => ({
    url: biliVideoUrl(id, part.page),
    label: `P${part.page} · ${part.part || data.title || id}`,
  }));
  const episodes = (data.ugc_season?.sections || []).flatMap((section) => section.episodes || [])
    .filter((episode) => /^BV[0-9A-Za-z]{6,}$/.test(episode.bvid));
  if (!episodes.length) return parts;

  const choices = new Map();
  for (const episode of episodes) {
    const url = biliVideoUrl(episode.bvid, episode.page?.page);
    if (episode.bvid === id && parts.length > 1) {
      for (const part of parts) choices.set(part.url, part);
    } else {
      choices.set(url, { url, label: episode.title || episode.arc?.title || episode.bvid });
    }
  }
  const first = biliVideoUrl(id, 1);
  if (!choices.has(first)) {
    for (const part of parts) choices.set(part.url, part);
  }
  return [...choices.values()];
}

function fillBiliEpisodeSelect(select, episodes, link) {
  select.empty();
  for (const episode of episodes) {
    select.createEl("option", { text: episode.label, attr: { value: episode.url } });
  }
  select.value = biliVideoUrl(link.id, link.page);
}
