"use strict";

// The chosen directory contains JS wrappers. Treat all of them strictly as data.
const bridge = window.webkit?.messageHandlers?.fieldplay;
const pad = n => String(n).padStart(2, "0");
const metadataFile = "first_frames/metadata.js";
const timelineFile = "time_frames/timeline.js";
const mediaPath = /^(?:videos\/[^/]+\.mp4|review\/all_fields(?:_paired|_sequential)?\.mp4|review\/dic_inventory\.png|data\/dic_inventory\.csv)$/i;
const framePath = /^(?:first_frames\/F\d{2}|time_frames\/T\d{2}(?:_F\d{2})?)\.js$/;
const allowed = path => path === metadataFile || path === timelineFile || framePath.test(path) || mediaPath.test(path);
const invalidFolder = "playback.html과 first_frames, time_frames가 함께 있는 상위 폴더를 선택하세요.";

function selectedFolder(files) {
  const table = new Map();
  let name;
  for (const file of files) {
    const [root, ...parts] = file.webkitRelativePath.split("/");
    const path = parts.join("/");
    if (allowed(path)) {
      if (name && name !== root) throw Error(invalidFolder);
      name = root;
      table.set(path, file);
    }
  }
  return {
    name, paths: [...table.keys()],
    text(path) {
      const file = table.get(path);
      if (!file || file.size > 48 * 1024 * 1024) throw Error(path + " 파일 크기를 확인하세요.");
      return file.text();
    },
    media(path) { return table.get(path); }
  };
}

function macFolder({name, paths, id}) {
  return {
    name, paths,
    text: path => bridge.postMessage({action: "read", path, id}),
    media: path => bridge.postMessage({action: "media", path, id})
  };
}

function assignment(text, name) {
  const head = "const " + name + "=";
  text = text.trim();
  if (!text.startsWith(head)) throw Error("지원하지 않는 메타데이터 형식입니다.");
  return JSON.parse(text.slice(head.length).replace(/;$/, ""));
}

function validRanges(ranges) {
  return Array.isArray(ranges) && ranges.length === 3 &&
    ranges.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isInteger) &&
      p[0] >= 0 && p[0] < p[1] && p[1] <= 255);
}

function validate(dataset, timeline) {
  const {width, height, fields, lut, ranges} = dataset;
  const {times, preview} = timeline;
  const dim = v => Number.isInteger(v) && v > 0 && v <= 8192;
  if (!dim(width) || !dim(height) || width * height > 8e6 ||
      !Array.isArray(preview) || preview.length !== 2 || !preview.every(dim) ||
      !Array.isArray(fields) || !fields.length || fields.length > 99 ||
      fields.length * preview[0] * preview[1] > 8e6 ||
      !fields.every((f,i) => f.id === i+1 && typeof f.dic === "boolean") ||
      !validRanges(ranges) || !Array.isArray(lut) || lut.length !== 256 ||
      !lut.every(p => Array.isArray(p) && p.length === 3 &&
        p.every(x => Number.isInteger(x) && x >= 0 && x <= 255))) {
    throw Error("시야, 채널 또는 해상도 정보가 올바르지 않습니다.");
  }
  const counts = a => Array.isArray(a) && a.length === 256 &&
    a.every(x => Number.isSafeInteger(x) && x >= 0) &&
    a.reduce((s,x) => s+x, 0) === width * height * fields.length;
  if (!Array.isArray(times) || !times.length || times.length > 99 ||
      !times.every(t => Array.isArray(t.ms) && t.ms.length === fields.length &&
        t.ms.every(x => Number.isFinite(x) && x >= 0) &&
        Array.isArray(t.hist) && t.hist.length === 3 && t.hist.every(counts))) {
    throw Error("촬영 시간 또는 히스토그램의 픽셀 수를 확인하세요.");
  }
}

function frameInfo(t, i) {
  if (i >= 0 && !t) return ["first_frames/F" + pad(i+1) + ".js", 'loadFirstFrame(' + (i+1) + ',"'];
  const key = "T" + pad(t+1) + (i < 0 ? "" : "_F" + pad(i+1));
  return ["time_frames/" + key + ".js", 'loadTimeFrame("' + key + '","'];
}

async function unpack(text, prefix, size) {
  text = text.trim();
  if (!text.startsWith(prefix) || !text.endsWith('");')) throw Error("채널 파일 형식 오류");
  const base64 = text.slice(prefix.length, -3);
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64) :
    Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const data = new Uint8Array(size);
  let offset = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    if (offset + value.length > size) {
      await reader.cancel();
      throw Error("채널 크기 초과");
    }
    data.set(value, offset);
    offset += value.length;
  }
  if (offset !== size) throw Error("채널 크기 오류");
  return data;
}

async function fromFolder(folder) {
  if (!window.DecompressionStream) throw Error("최신 Safari 또는 Chrome에서 열어 주세요.");
  const files = new Set(folder.paths);
  if (!files.has(metadataFile) || !files.has(timelineFile)) throw Error(invalidFolder);
  const dataset = assignment(await folder.text(metadataFile), "dataset");
  const timeline = assignment(await folder.text(timelineFile), "timeline");
  validate(dataset, timeline);
  const {fields, width, height} = dataset;
  const [w,h] = timeline.preview;
  const gridSize = fields.reduce((n,f) => n + 3 + Number(f.dic),0) * w * h;
  for (let t = 0; t < timeline.times.length; t++) {
    for (let i = -1; i < fields.length; i++) {
      const [path] = frameInfo(t,i);
      if (!files.has(path)) throw Error(path + " 파일이 없습니다.");
    }
  }
  return {
    dataset, timeline, name: folder.name, media: folder.paths.filter(path => mediaPath.test(path)).sort(),
    openMedia: folder.media,
    async load(t, i) {
      const [path, prefix] = frameInfo(t,i);
      const size = i < 0 ? gridSize : (3 + Number(fields[i].dic)) * width * height;
      try { return await unpack(await folder.text(path), prefix, size); }
      catch { throw Error(path + " 채널을 읽을 수 없습니다."); }
    }
  };
}
