function biliCourse(data, part) {
  if (!part || (data.pages || []).length < 2 || !data.title) return null;
  const title = String(data.title).trim();
  const teacher = /^(.*?)\s*[｜|]\s*([^｜|]+?老师)\s*$/.exec(title);
  const page = Number(part.page);
  const name = String(part.part || "").trim();
  const number = String(page).padStart(Math.max(2, String(data.pages.length).length), "0");
  return {
    originalTitle: title,
    description: String(data.desc || ""),
    aid: data.aid_str || data.aid,
    uploaderId: data.owner?.mid,
    uploader: data.owner?.name || "",
    name: teacher?.[1].trim() || title,
    teacher: teacher?.[2].trim() || "",
    page,
    number,
    label: [`P${page}`, name].filter(Boolean).join(" "),
    basename: [`P${number}`, name].filter(Boolean).join(" "),
  };
}

function validCourseFolderName(name) {
  return typeof name === "string" && name.length <= 80 && name === name.trim()
    && !/^[._]|[. ]$|[\\/:*?"<>|#^\[\]\x00-\x1f]/.test(name)
    && !/^(?:OCR|拆书|CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name)
    && Boolean(name);
}

const COURSE_EDITION = /第\s*([0-9一二三四五六七八九十百]+)\s*版|(\d+\.\d+)\s*版/;
const COURSE_PERSON = /^[\p{L}][\p{L} .·-]{0,31}$/u;

function normalizeCourseEdition(value) {
  if (typeof value !== "string") return "";
  const match = COURSE_EDITION.exec(value.trim());
  if (!match || match[0] !== value.trim()) return "";
  if (match[2]) return match[2] + "版";
  const digits = "零一二三四五六七八九";
  const number = match[1];
  if (/^\d+$/.test(number)) return "第" + Number(number) + "版";
  if (!/^[一二三四五六七八九]?(?:百[一二三四五六七八九]?)?(?:十[一二三四五六七八九]?)?$/.test(number)) return "";
  let total = 0;
  let digit = 0;
  for (const character of number) {
    if (character === "十" || character === "百") {
      total += (digit || 1) * (character === "十" ? 10 : 100);
      digit = 0;
    } else digit = digits.indexOf(character);
  }
  return "第" + (total + digit) + "版";
}

function courseNamingFields(course) {
  const title = course.originalTitle || course.name;
  const description = [course.description, ...(course.uploaderComments || [])].filter(Boolean).join("\n");
  const namedBook = /《([^》]+)》/.exec(title);
  const textbook = /(?:以|选用|采用|使用|按(?:照)?)\s*([\p{Script=Han}]{2,5})(?:老师|教授)?的\s*《?([^《》\n，。]{2,24}?(?:习题集|教材|教程))》?\s*(第[0-9一二三四五六七八九十百]+版)/u.exec(description);
  const embeddedEdition = namedBook?.[1].match(/(?:第\s*[0-9一二三四五六七八九十百]+|\d+(?:\.\d+)?)\s*版$/)?.[0];
  const namedTopic = (embeddedEdition ? namedBook[1].slice(0, -embeddedEdition.length) : namedBook?.[1])?.trim();
  const authorPrefix = title.match(/(?:^|[|｜])\s*([\p{Script=Han}]{2,5})\s*《/u)?.[1];
  const bookAuthor = title.match(/》\s*([\p{Script=Han}]{2,5})\s*[（(]\s*第/u)?.[1]
    || (authorPrefix && !/(?:讲透|讲解|解读|精讲|领学|带读)$/.test(authorPrefix) ? authorPrefix : "");
  const citedBook = [...description.matchAll(/(?:按照|依据|基于|选用|采用|使用)\s*([\p{Script=Han}]{2,5})(?:的)?《([^》]+)》/gu)]
    .find((match) => match[2] === (namedTopic || course.name));
  const author = (bookAuthor || citedBook?.[1] || textbook?.[1] || "").replace(/(?:老师|教授|的)$/, "");
  const mainTeacher = description.match(/([\p{Script=Han}]{1,4}老师)\s*[（(]主讲(?:人)?[）)]/u)?.[1]
    || description.match(/由\s*([\p{Script=Han}]{2,8}?)\s*(?:负责)?主讲/u)?.[1]
    || description.match(/主讲(?:人|老师)?\s*[：:]\s*([\p{Script=Han}]{2,8})(?=\s|[，。；、]|$)/u)?.[1];
  const teacher = (String(course.teacher || "").trim()
    || title.match(/【([\p{Script=Han}]{2,4})(?=运筹学|线性代数)/u)?.[1]
    || title.match(/([\p{Script=Han}]{2,4})(?:老师|教授)(?=[\s，、｜|）)]|$)/u)?.[1]
    || title.match(/^([\p{Script=Han}]{2,4})(?=讲透|讲解)/u)?.[1]
    || title.match(/(?:^|[|｜])([\p{Script=Han}]{1,3}哥)(?=管理学全程班)/u)?.[1]
    || mainTeacher || "")
    .replace(/^.*大学(?=[\p{Script=Han}]{1,3}老师$)/u, "")
    .replace(/^(..+)老师$|教授$/u, "$1");
  const direction = title.includes("应试向基础") ? "应试基础"
    : title.includes("入门到精通") ? "入门到精通" : title.includes("期末速通") ? "期末速通" : "";
  const segments = title.split(/[｜|]/).map((segment) => segment.trim());
  const meaningful = segments.find((segment) => segment
    && !/^(?:20\d{2}\s*)?(?:考研|期末考试|专升本考试|重点干货|教材带划|出题角度|已完结|持续更新中)[！!。.…]*$/.test(segment));
  const plain = (meaningful || title)
    .replace(/^.{1,12}(?:最易懂|最清楚|最简洁)[：:]\s*/i, "")
    .replace(/[（(][^）)]*(?:最简洁|最清楚|已完结|持续更新|速通)[^）)]*[）)]/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/(?:全集)?从入门到精通|持续更新中[.。…]*|教学视频|精品课程/g, "")
    .replace(/课程\s*$/, "")
    .trim();
  const hasBookEdition = embeddedEdition || /》\s*[（(]?\s*第[0-9一二三四五六七八九十百]+版/.test(title);
  const assignedBook = /(?:教材\s*[：:]|选用|采用|使用)\s*《([^》]+)》\s*(?:[（(]\s*)?(第[0-9一二三四五六七八九十百]+版)?/.exec(description);
  const book = textbook?.[2] || citedBook?.[2] || ((author || hasBookEdition) ? namedTopic : "") || assignedBook?.[1];
  const topic = book || namedTopic || /【([^】]+)】/.exec(title)?.[1] || plain;
  const titleEdition = embeddedEdition && /^\d+\s*版$/.test(embeddedEdition)
    ? "第" + embeddedEdition : embeddedEdition || COURSE_EDITION.exec(title)?.[0];
  const descriptionEdition = description.split(/[\n。；]/).find((line) =>
    topic && line.includes(topic) && /本[课视频]|教材|原书|选用|采用|使用|按照/.test(line)
    && !/另有|另见|另外|其他版本/.test(line) && COURSE_EDITION.test(line));
  const edition = normalizeCourseEdition(titleEdition || textbook?.[3] || assignedBook?.[2] || COURSE_EDITION.exec(descriptionEdition || "")?.[0]);
  const uploader = String(course.uploader || "").trim().split(/[_｜|]/)[0].trim().replace(/^(..+)老师$/u, "$1");
  return { topic, book: Boolean(book), author, edition, teacher, direction, uploader };
}

function formatCourseFolderName({ topic, book, author, edition, teacher, direction, uploader }) {
  const subject = book ? "《" + topic + "》" : topic;
  const details = [author, edition || direction].filter(Boolean).join("，");
  const presenter = teacher || uploader;
  const short = slug(subject + (details ? "（" + details + "）" : "") + (presenter ? " · " + presenter : ""));
  return validCourseFolderName(short) ? short : "课程";
}

function defaultCourseFolderName(course) {
  return formatCourseFolderName(courseNamingFields(course));
}

function transcriptVtt(rows) {
  const stamp = (seconds) => {
    const ms = Math.round(seconds * 1000);
    return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
      .map((n) => String(n).padStart(2, "0")).join(":") + "." + String(ms % 1000).padStart(3, "0");
  };
  const cues = rows.filter(([t, text]) => Number.isFinite(t) && t >= 0 && String(text).trim());
  return "WEBVTT\n\n" + cues.map(([start, text, end], i) => {
    const next = cues[i + 1]?.[0];
    const finish = end > start ? end : next > start ? next : start + 3;
    const safeText = String(text).trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/\r?\n\s*\r?\n/g, "\n");
    return `${stamp(start)} --> ${stamp(finish)}\n${safeText}\n`;
  }).join("\n");
}

function biliVideoUrl(id, page) {
  return `https://www.bilibili.com/video/${id}${page > 1 ? `?p=${page}` : ""}`;
}
